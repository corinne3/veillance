"""
Edge TinyML Inference Wrapper (Module 1).

Loads the < 2 MB scikit-learn bundle once and classifies each incoming 60 GHz
radar JSON frame in ~6 ms on Raspberry Pi CPU, using a Two-Stage Causal Edge architecture:
  - Stage 1: HistGradientBoosting over 50 room-agnostic multi-frame 3D PCA + kinematic features
  - Stage 2: Causal Multi-Scale Temporal Filter (2 KB learned temporal FIR over
             0.5 s / 1.1 s / 2.4 s / 4.7 s Stage-1 probability trajectories)
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Deque, Dict, List, Optional

import joblib
import numpy as np

from src.common.config import BedZone
from src.ml.features import RadarFeatureExtractor
from src.ml.train_model import CLASSES, DEFAULT_MODEL_PATH, train_and_save


def build_causal_temporal_vector(history: Deque[np.ndarray]) -> np.ndarray:
    """
    Build the 35-dim causal temporal trajectory feature vector from recent Stage-1
    probability vectors (up to 50 frames ~ 4.7 s @ 10.6 Hz):
      [p_now, mean_5, mean_12, mean_25, mean_50, mean_5 - mean_25, mean_12 - mean_50]
    Matches `build_causal_temporal_matrix` in `train_mm_adl.py` bit-for-bit.
    """
    arr = np.asarray(history, dtype=np.float64)
    p_now = arr[-1]
    m5 = np.mean(arr[-5:], axis=0)
    m12 = np.mean(arr[-12:], axis=0)
    m25 = np.mean(arr[-25:], axis=0)
    m50 = np.mean(arr, axis=0)
    return np.concatenate([p_now, m5, m12, m25, m50, m5 - m25, m12 - m50]).astype(np.float32)


def hmm_forward_step(
    belief: Optional[np.ndarray],
    emission_proba: np.ndarray,
    trans_mat: np.ndarray,
    prior: Optional[np.ndarray] = None,
    emission_power: float = 0.65,
    prior_exponent: float = 0.0,
) -> np.ndarray:
    """Optional causal online HMM forward step (kept for backwards compatibility)."""
    eps = 1e-6
    emit = np.clip(emission_proba.astype(np.float64), eps, 1.0)
    if prior is not None and prior_exponent > 0.0:
        emit = emit / np.power(np.clip(prior.astype(np.float64), eps, 1.0), prior_exponent)
    emit = np.power(emit, emission_power)
    new_belief = emit if belief is None else (belief @ trans_mat) * emit
    total = float(np.sum(new_belief))
    if not np.isfinite(total) or total <= 0.0:
        return np.full_like(emit, 1.0 / len(emit))
    return new_belief / total


@dataclass
class PerceptionResult:
    state: str
    confidence: float
    probabilities: Dict[str, float]
    num_targets: int
    num_points: int
    in_bed_zone: bool
    imu_tilt_deg: float
    heartbeat_ok: bool
    ambient_lux: float
    metrics: Dict[str, Any]

    def to_dict(self) -> Dict[str, Any]:
        return {
            "state": self.state,
            "confidence": round(self.confidence, 3),
            "probabilities": {k: round(v, 3) for k, v in self.probabilities.items()},
            "num_targets": self.num_targets,
            "num_points": self.num_points,
            "in_bed_zone": self.in_bed_zone,
            "imu_tilt_deg": round(self.imu_tilt_deg, 2),
            "heartbeat_ok": self.heartbeat_ok,
            "ambient_lux": round(self.ambient_lux, 1),
            "metrics": self.metrics,
        }


class RadarPostureClassifier:
    """Module 1: TinyML perception running continuously on 3D radar point clouds."""

    def __init__(
        self,
        model_path: Optional[Path] = None,
        bed_zone: Optional[BedZone] = None,
        auto_train: bool = True,
    ):
        self.model_path = Path(model_path) if model_path is not None else DEFAULT_MODEL_PATH
        self.bed_zone = bed_zone or BedZone()
        if not self.model_path.exists():
            if auto_train:
                train_and_save(output_path=self.model_path)
            else:
                raise FileNotFoundError(f"Radar model not found at {self.model_path}")

        bundle = joblib.load(self.model_path)
        self._model = bundle["model"]
        if hasattr(self._model, "n_jobs"):
            self._model.n_jobs = 1
        self._stage2_model = bundle.get("stage2_model")
        self.classes: List[str] = list(bundle.get("classes", CLASSES))
        self.model_size_kb: float = round(self.model_path.stat().st_size / 1024.0, 1)
        self.dataset_name: str = str(bundle.get("dataset", "synthetic"))
        self.extractor = RadarFeatureExtractor(bed_zone=self.bed_zone)

        # Stage-2 causal probability buffer (50 frames ~ 4.7s)
        self._s1_history: Deque[np.ndarray] = deque(maxlen=50)

        # Fallback decoders for older bundles
        trans = bundle.get("hmm_transition_matrix")
        self._hmm_trans: Optional[np.ndarray] = (
            np.asarray(trans, dtype=np.float64) if trans is not None else None
        )
        prior = bundle.get("hmm_class_prior")
        self._hmm_prior: Optional[np.ndarray] = (
            np.asarray(prior, dtype=np.float64) if prior is not None else None
        )
        self._hmm_emission_power: float = float(bundle.get("hmm_emission_power", 0.65))
        self._hmm_prior_exponent: float = float(bundle.get("hmm_prior_exponent", 0.0))
        self._hmm_belief: Optional[np.ndarray] = None
        self._proba_window: Deque[np.ndarray] = deque(maxlen=7)

    def reset(self) -> None:
        self.extractor.reset()
        self._s1_history.clear()
        self._hmm_belief = None
        self._proba_window.clear()

    def predict_frame(self, raw_frame: Dict[str, Any]) -> PerceptionResult:
        feat, meta = self.extractor.extract(raw_frame)
        if feat is None:
            self._s1_history.clear()
            self._hmm_belief = None
            self._proba_window.clear()
            probs = {c: 0.0 for c in self.classes}
            probs["EMPTY"] = 1.0
            return PerceptionResult(
                state="EMPTY",
                confidence=1.0,
                probabilities=probs,
                num_targets=0,
                num_points=0,
                in_bed_zone=False,
                imu_tilt_deg=float(meta.get("imu_tilt_deg", 0.0)),
                heartbeat_ok=bool(meta.get("heartbeat_ok", True)),
                ambient_lux=float(meta.get("ambient_lux", 3.2)),
                metrics={},
            )

        raw_proba = self._model.predict_proba(feat.reshape(1, -1))[0]
        if self._stage2_model is not None:
            self._s1_history.append(raw_proba)
            z_temp = build_causal_temporal_vector(self._s1_history)
            proba_vec = self._stage2_model.predict_proba(z_temp.reshape(1, -1))[0]
        elif self._hmm_trans is not None:
            self._hmm_belief = hmm_forward_step(
                belief=self._hmm_belief,
                emission_proba=raw_proba,
                trans_mat=self._hmm_trans,
                prior=self._hmm_prior,
                emission_power=self._hmm_emission_power,
                prior_exponent=self._hmm_prior_exponent,
            )
            proba_vec = self._hmm_belief
        else:
            self._proba_window.append(raw_proba)
            proba_vec = np.mean(self._proba_window, axis=0)

        best_idx = int(np.argmax(proba_vec))
        best_state = self.classes[best_idx]
        best_conf = float(proba_vec[best_idx])

        probs = {cls: float(p) for cls, p in zip(self.classes, proba_vec)}
        probs["EMPTY"] = 0.0

        return PerceptionResult(
            state=best_state,
            confidence=best_conf,
            probabilities=probs,
            num_targets=int(meta["num_targets"]),
            num_points=int(meta["num_points"]),
            in_bed_zone=bool(meta["in_bed_zone"]),
            imu_tilt_deg=float(meta["imu_tilt_deg"]),
            heartbeat_ok=bool(meta["heartbeat_ok"]),
            ambient_lux=float(meta.get("ambient_lux", 3.2)),
            metrics={
                "z_p90": meta.get("z_p90"),
                "acc_z_p90": meta.get("acc_z_p90"),
                "bbox_max_z": meta.get("bbox_max_z"),
                "pca_verticality": meta.get("pca_verticality"),
                "vz": meta.get("vz"),
                "delta_z_05s": meta.get("delta_z_05s"),
                "max_vz_1s": meta.get("max_vz_1s"),
                "v_radial_p90": meta.get("v_radial_p90"),
                "bed_edge_signed_dist": meta.get("bed_edge_signed_dist"),
            },
        )
