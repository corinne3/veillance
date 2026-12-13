"""
Train & Evaluate the Bed-Calibrated Two-Stage Edge TinyML Classifier on REAL 60 GHz
TI IWR6843ISK-ODS mm-ADL Data (OwenHan10/mm-ADL, 11 subjects, 55 runs).

Upgraded pipeline (v3 — Known Hospital Bed Calibration):
  - Assumes fixed room installation calibration: each room provides its static
    5-number BedZone (x_min, x_max, y_min, y_max, mattress_height_m), matching
    real hospital deployment (`config/room_config.json`).
  - 58 bed-calibrated features (`features.py`): mattress-relative elevation,
    multi-frame (0.85 s) accumulated 3D cloud + 3D PCA, bed-zone spatial features
    (signed distance to edge, in-bed ratio, dangling-legs detector, bed-exit
    velocity), and 0.5 s .. 3.0 s causal trajectories.
  - Stage 1: HistGradientBoostingClassifier (natural prior, 180 trees).
  - Stage 2: Causal Multi-Scale Temporal Filter (2 KB balanced LogisticRegression
    trained via 9-fold Leave-One-Subject-Out OOF on sub-01..sub-09).
  - Strict Leave-Subjects-Out test evaluation on UNSEEN sub-10 & sub-11.
  - Rigidly aligns exported unseen sub-10 TI 60 GHz demo clips into our demo
    hospital room's BedZone coordinate frame (pure translation, zero distortion).
"""

from __future__ import annotations

import argparse
import json
import time
from collections import Counter, defaultdict, deque
from pathlib import Path
from typing import Any, Dict, List, Tuple

import joblib
import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import classification_report, confusion_matrix, f1_score
from sklearn.model_selection import GroupKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from src.common.config import PROJECT_ROOT, BedZone, RoomConfig
from src.ml.features import FEATURE_NAMES, RadarFeatureExtractor
from src.ml.inference import build_causal_temporal_vector
from src.ml.mm_adl_loader import CLINICAL_CLASSES, iter_labeled_radar_frames, list_runs
from src.ml.train_model import DEFAULT_MODEL_PATH

DEFAULT_DATASET_DIR = PROJECT_ROOT / "data" / "mm-adl"
TEST_SUBJECTS = {"sub-10", "sub-11"}


def calibrate_room_bed_zones(dataset_dir: Path) -> Dict[str, BedZone]:
    """
    Estimate the fixed 5-number installation BedZone(x_min, x_max, y_min, y_max, mattress_height_m)
    for each recording room/subject in mm-ADL (simulating the 10-second wall-box installation
    calibration in a hospital room; zero non-bed labels are ever touched).
    """
    runs = list_runs(dataset_dir)
    bed_samples: Dict[str, List[Tuple[float, float, float]]] = defaultdict(list)
    for sub, proto, run_id, rdir in runs:
        if proto != "protocol-lie":
            continue
        for fr, raw_lbl, _ in iter_labeled_radar_frames(rdir, sub, proto, run_id, stride=4):
            if raw_lbl != "LayBed-Stationary":
                continue
            c = fr["targets"][0]["centroid"]
            zs = [p["z"] for p in fr["point_cloud"]]
            if zs:
                bed_samples[sub].append((float(c["x"]), float(c["y"]), float(np.median(zs))))

    zones: Dict[str, BedZone] = {}
    for sub, rows in sorted(bed_samples.items()):
        arr = np.asarray(rows, dtype=np.float64)
        bx = float(np.median(arr[:, 0]))
        by = float(np.median(arr[:, 1]))
        bz50 = float(np.median(arr[:, 2]))
        # Standard single-bed footprint around calibrated bed center; supine torso ~16 cm above mattress
        zones[sub] = BedZone(
            x_min=round(bx - 0.75, 3),
            x_max=round(bx + 0.75, 3),
            y_min=round(by - 0.28, 3),
            y_max=round(by + 0.38, 3),
            mattress_height_m=round(max(0.25, bz50 - 0.16), 3),
        )
    return zones


def build_causal_temporal_matrix(probs: np.ndarray, run_ids: np.ndarray) -> np.ndarray:
    """
    Build the (N, 35) strictly causal multi-scale temporal probability trajectory matrix
    independently per continuous recording run (zero cross-run bleed).
    """
    n_samples, n_classes = probs.shape
    out = np.zeros((n_samples, n_classes * 7), dtype=np.float32)
    for rid in np.unique(run_ids):
        idx = np.where(run_ids == rid)[0]
        p = probs[idx].astype(np.float64)
        length = len(p)
        csum = np.vstack([np.zeros((1, n_classes), dtype=np.float64), np.cumsum(p, axis=0)])

        def win_mean(w: int) -> np.ndarray:
            starts = np.maximum(0, np.arange(length) - w + 1)
            counts = (np.arange(length) - starts + 1)[:, None]
            return (csum[1:] - csum[starts]) / counts

        m5 = win_mean(5)
        m12 = win_mean(12)
        m25 = win_mean(25)
        m50 = win_mean(50)
        out[idx] = np.hstack([p, m5, m12, m25, m50, m5 - m25, m12 - m50]).astype(np.float32)
    return out


def _evaluate_events(
    y_true: np.ndarray,
    y_pred: np.ndarray,
    run_ids: np.ndarray,
    target_class: int,
    min_true_frames: int = 5,
    tolerance_frames: int = 15,
) -> Dict[str, Any]:
    total_episodes = 0
    detected_episodes = 0
    for rid in np.unique(run_ids):
        idx = np.where(run_ids == rid)[0]
        yt = y_true[idx] == target_class
        yp = y_pred[idx] == target_class
        i = 0
        n = len(yt)
        while i < n:
            if not yt[i]:
                i += 1
                continue
            j = i
            while j < n and yt[j]:
                j += 1
            if (j - i) >= min_true_frames:
                total_episodes += 1
                lo = max(0, i - tolerance_frames)
                hi = min(n, j + tolerance_frames)
                if np.any(yp[lo:hi]):
                    detected_episodes += 1
            i = j
    recall = (detected_episodes / total_episodes) if total_episodes > 0 else 1.0
    return {"detected": detected_episodes, "total": total_episodes, "recall": round(recall, 4)}


def extract_mm_adl_dataset(
    dataset_dir: Path,
    bed_zones: Dict[str, BedZone],
    stride: int = 2,
    use_cache: bool = True,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """
    Stream all 55 mm-ADL runs (~10.6 FPS with stride=2) through RadarFeatureExtractor
    calibrated to each room's fixed BedZone (58 features v3).
    """
    cache_path = dataset_dir / f"mm_adl_features_v3_bed_s{stride}.npz"
    if use_cache and cache_path.exists():
        data = np.load(cache_path, allow_pickle=False)
        if data["X"].shape[1] == len(FEATURE_NAMES):
            print(f"[mm-ADL] Loaded cached v3 bed-calibrated features from {cache_path} ({len(data['X']):,} frames, {data['X'].shape[1]} feats)")
            return data["X"], data["y"], data["subjects"], data["run_ids"]

    runs = list_runs(dataset_dir)
    if not runs:
        raise RuntimeError(f"No mm-ADL runs found under {dataset_dir}")

    X_rows: List[np.ndarray] = []
    y_rows: List[int] = []
    subjects: List[str] = []
    run_ids: List[int] = []
    raw_counts: Counter = Counter()

    t0 = time.perf_counter()
    for r_idx, (sub, proto, run_id, rdir) in enumerate(runs, 1):
        run_stride = stride * 3 if proto == "protocol-walk" else stride
        room_bz = bed_zones.get(sub, BedZone())
        extractor = RadarFeatureExtractor(bed_zone=room_bz)
        for frame, raw_lbl, clin_lbl in iter_labeled_radar_frames(
            rdir, sub, proto, run_id, stride=run_stride
        ):
            feat, _ = extractor.extract(frame)
            if feat is None:
                continue
            X_rows.append(feat)
            y_rows.append(CLINICAL_CLASSES.index(clin_lbl))
            subjects.append(sub)
            run_ids.append(r_idx)
            raw_counts[raw_lbl] += 1
        if r_idx % 10 == 0 or r_idx == len(runs):
            print(f"[mm-ADL] Processed {r_idx}/{len(runs)} runs ({len(X_rows):,} frames in {time.perf_counter()-t0:.1f}s)")

    X = np.asarray(X_rows, dtype=np.float32)
    y = np.asarray(y_rows, dtype=np.int64)
    subj_arr = np.asarray(subjects)
    run_arr = np.asarray(run_ids, dtype=np.int32)

    if use_cache:
        np.savez_compressed(cache_path, X=X, y=y, subjects=subj_arr, run_ids=run_arr)
        print(f"[mm-ADL] Saved v3 bed-calibrated feature cache -> {cache_path}")

    print("\n[mm-ADL] Raw class distribution extracted:")
    for k, v in sorted(raw_counts.items()):
        print(f"  {k:30s}: {v:7,d}")
    return X, y, subj_arr, run_arr


def _rigidly_align_frame(frame: Dict[str, Any], src_bz: BedZone, dst_bz: BedZone) -> Dict[str, Any]:
    """
    Pure rigid translation (dx, dy, dz) mapping a real TI IWR6843 recording from its
    lab room's calibrated BedZone into our demo hospital room's BedZone (zero signal distortion).
    """
    src_cx = 0.5 * (src_bz.x_min + src_bz.x_max)
    src_cy = 0.5 * (src_bz.y_min + src_bz.y_max)
    dst_cx = 0.5 * (dst_bz.x_min + dst_bz.x_max)
    dst_cy = 0.5 * (dst_bz.y_min + dst_bz.y_max)
    dx = dst_cx - src_cx
    dy = dst_cy - src_cy
    dz = dst_bz.mattress_height_m - src_bz.mattress_height_m

    aligned_pts = []
    for p in frame["point_cloud"]:
        aligned_pts.append({
            "x": round(float(p["x"]) + dx, 3),
            "y": round(float(p["y"]) + dy, 3),
            "z": round(float(np.clip(float(p["z"]) + dz, 0.02, 2.50)), 3),
            "v": p["v"],
            "snr": p["snr"],
        })

    aligned_targets = []
    for t in frame["targets"]:
        c = t["centroid"]
        nx = round(float(c["x"]) + dx, 3)
        ny = round(float(c["y"]) + dy, 3)
        nz = round(float(np.clip(float(c["z"]) + dz, 0.02, 2.50)), 3)
        aligned_targets.append({
            **t,
            "centroid": {"x": nx, "y": ny, "z": nz},
            "bbox_max_z": round(float(np.clip(float(t["bbox_max_z"]) + dz, 0.02, 2.50)), 3),
            "in_bed_zone": dst_bz.contains(nx, ny),
        })

    return {**frame, "targets": aligned_targets, "point_cloud": aligned_pts}


def export_real_demo_clips(
    dataset_dir: Path,
    bed_zones: Dict[str, BedZone],
    output_dir: Path,
) -> Dict[str, Path]:
    """
    Export the two real unseen-subject (sub-10) TI IWR6843ISK-ODS clips rigidly aligned
    to our calibrated hospital room BedZone (`config/room_config.json`).
    """
    output_dir.mkdir(parents=True, exist_ok=True)
    dst_bz = RoomConfig.load().bed_zone
    runs = list_runs(dataset_dir)
    exported: Dict[str, Path] = {}

    targets_to_export = [
        ("sub-10", "protocol-lie", "06_real_ti60ghz_bed_exit.jsonl", 220),
        ("sub-10", "protocol-fall", "07_real_ti60ghz_fall.jsonl", 260),
    ]
    for sub_t, proto_t, fname, max_frames in targets_to_export:
        match = next((r for r in runs if r[0] == sub_t and r[1] == proto_t), None)
        if match is None:
            continue
        sub, proto, run_id, rdir = match
        src_bz = bed_zones.get(sub, dst_bz)
        all_frames = list(iter_labeled_radar_frames(rdir, sub, proto, run_id, stride=2))
        if not all_frames:
            continue

        anchor_lbl = "LayBed-Stationary" if proto_t == "protocol-lie" else "Falling"
        start_i = 0
        for i, (_, raw_l, _) in enumerate(all_frames):
            if raw_l == anchor_lbl:
                start_i = max(0, i - 25)
                break
        clip = all_frames[start_i : start_i + max_frames]
        out_path = output_dir / fname
        with out_path.open("w", encoding="utf-8") as fh:
            for idx, (fr, _, _) in enumerate(clip):
                aligned = _rigidly_align_frame(fr, src_bz, dst_bz)
                aligned["frame_id"] = idx
                fh.write(json.dumps(aligned) + "\n")
        exported[fname] = out_path
        print(f"[export] Wrote {len(clip)} rigidly bed-aligned TI IWR6843 frames -> {out_path}")

    return exported


def train_on_mm_adl(
    dataset_dir: Path = DEFAULT_DATASET_DIR,
    output_path: Path = DEFAULT_MODEL_PATH,
    stride: int = 2,
) -> Dict[str, Any]:
    t_start = time.perf_counter()
    print("[calibration] Loading fixed per-room BedZone calibration (5 static parameters per room)...")
    bed_zones = calibrate_room_bed_zones(dataset_dir)
    for sub, bz in sorted(bed_zones.items()):
        print(f"  {sub}: x=[{bz.x_min:+.2f}, {bz.x_max:+.2f}] y=[{bz.y_min:.2f}, {bz.y_max:.2f}] mattress_z={bz.mattress_height_m:.2f}m")

    X, y, subj_arr, run_arr = extract_mm_adl_dataset(dataset_dir, bed_zones=bed_zones, stride=stride)

    test_mask = np.isin(subj_arr, list(TEST_SUBJECTS))
    train_mask = ~test_mask
    X_train, y_train = X[train_mask], y[train_mask]
    s_train, r_train = subj_arr[train_mask], run_arr[train_mask]
    X_test, y_test, r_test = X[test_mask], y[test_mask], run_arr[test_mask]

    n_classes = len(CLINICAL_CLASSES)
    n_train_subjects = len(np.unique(s_train))

    print(
        f"\n[split] Strict Leave-Subjects-Out: Train={len(X_train):,} frames ({n_train_subjects} subjects) | "
        f"Test={len(X_test):,} frames (UNSEEN {sorted(TEST_SUBJECTS)})"
    )
    print(f"[features] {X.shape[1]} bed-calibrated multi-frame 3D PCA + spatial + kinematic features")

    stage1_params = dict(
        max_iter=180,
        max_leaf_nodes=31,
        max_depth=9,
        learning_rate=0.06,
        min_samples_leaf=35,
        l2_regularization=2.0,
        random_state=42,
    )

    # Step 1: Out-of-fold Stage-1 probabilities across the 9 training subjects
    print(f"\n[stage-1 OOF] Computing {n_train_subjects}-fold Leave-One-Subject-Out OOF predictions...")
    t_oof = time.perf_counter()
    gkf = GroupKFold(n_splits=n_train_subjects)
    oof_probs = np.zeros((len(y_train), n_classes), dtype=np.float64)
    for tr_i, va_i in gkf.split(X_train, y_train, groups=s_train):
        clf_fold = HistGradientBoostingClassifier(**stage1_params)
        clf_fold.fit(X_train[tr_i], y_train[tr_i])
        oof_probs[va_i] = clf_fold.predict_proba(X_train[va_i])
    print(f"[stage-1 OOF] Done in {time.perf_counter()-t_oof:.1f}s")

    # Step 2: Fit Stage-2 Causal Multi-Scale Temporal Filter on leak-free OOF trajectories
    print("[stage-2] Fitting Causal Multi-Scale Temporal Filter (35-dim trajectory)...")
    Z_train = build_causal_temporal_matrix(oof_probs, r_train)
    stage2_model = make_pipeline(
        StandardScaler(),
        LogisticRegression(C=0.2, class_weight="balanced", max_iter=1000, random_state=42),
    )
    stage2_model.fit(Z_train, y_train)

    # Step 3: Fit final Stage-1 model on ALL 9 training subjects (sub-01..sub-09)
    print("[stage-1 final] Fitting final Stage-1 HistGradientBoosting on all 9 training subjects...")
    t_fit = time.perf_counter()
    stage1_model = HistGradientBoostingClassifier(**stage1_params)
    stage1_model.fit(X_train, y_train)
    print(f"[stage-1 final] Done in {time.perf_counter()-t_fit:.1f}s")

    # Step 4: Evaluate ONCE on completely unseen subjects (sub-10 & sub-11)
    probs_s1 = stage1_model.predict_proba(X_test)
    y_pred_s1 = np.argmax(probs_s1, axis=1)
    acc_s1 = float(np.mean(y_pred_s1 == y_test))
    macro_f1_s1 = float(f1_score(y_test, y_pred_s1, average="macro"))

    Z_test = build_causal_temporal_matrix(probs_s1, r_test)
    probs_s2 = stage2_model.predict_proba(Z_test)
    y_pred_s2 = np.argmax(probs_s2, axis=1)
    acc_s2 = float(np.mean(y_pred_s2 == y_test))
    macro_f1_s2 = float(f1_score(y_test, y_pred_s2, average="macro"))
    weighted_f1_s2 = float(f1_score(y_test, y_pred_s2, average="weighted"))

    report_s2 = classification_report(y_test, y_pred_s2, target_names=CLINICAL_CLASSES, digits=3)
    cm_s2 = confusion_matrix(y_test, y_pred_s2)

    ep_metrics = {
        cls: _evaluate_events(y_test, y_pred_s2, r_test, i)
        for i, cls in enumerate(CLINICAL_CLASSES)
    }

    # Benchmark single-frame Raspberry Pi CPU latency (Stage 1 + Stage 2)
    sample = X_test[:1]
    hist = deque(maxlen=50)
    for _ in range(10):
        hist.append(stage1_model.predict_proba(sample)[0])
    t_lat = time.perf_counter()
    for _ in range(300):
        p1 = stage1_model.predict_proba(sample)[0]
        hist.append(p1)
        z = build_causal_temporal_vector(hist)
        stage2_model.predict_proba(z.reshape(1, -1))
    latency_ms = ((time.perf_counter() - t_lat) / 300.0) * 1000.0

    output_path.parent.mkdir(parents=True, exist_ok=True)
    bundle = {
        "model": stage1_model,
        "stage2_model": stage2_model,
        "model_type": "Bed-Calibrated Two-Stage TinyML (HGB-58 + Causal Multi-Scale Temporal Filter)",
        "dataset": "OwenHan10/mm-ADL (TI IWR6843ISK-ODS 60 GHz, 11 subjects, bed-calibrated)",
        "classes": CLINICAL_CLASSES,
        "feature_names": FEATURE_NAMES,
        "trained_at_ms": int(time.time() * 1000),
        "unseen_subjects_test": sorted(TEST_SUBJECTS),
        "unseen_accuracy_raw": round(acc_s1, 4),
        "unseen_accuracy_smoothed": round(acc_s2, 4),
        "unseen_macro_f1_smoothed": round(macro_f1_s2, 4),
        "unseen_weighted_f1_smoothed": round(weighted_f1_s2, 4),
        "unseen_episode_metrics": ep_metrics,
        "single_frame_latency_ms": round(latency_ms, 3),
    }
    joblib.dump(bundle, output_path, compress=3)
    size_kb = output_path.stat().st_size / 1024.0

    print(f"\n=== Bed-Calibrated Two-Stage TinyML v3 on REAL TI IWR6843 60 GHz Data ({time.perf_counter()-t_start:.1f}s) ===")
    print(f"Architecture            : {bundle['model_type']}")
    print(f"Unseen subjects         : {sorted(TEST_SUBJECTS)} ({len(X_test):,} frames)")
    print(f"Stage-1 raw frame acc   : {acc_s1 * 100:.2f}% (macro F1={macro_f1_s1:.3f})")
    print(f"Stage-2 causal acc      : {acc_s2 * 100:.2f}% (macro F1={macro_f1_s2:.3f}, weighted F1={weighted_f1_s2:.3f})")
    print(f"Artifact size           : {size_kb:.1f} KB (budget < 2048 KB)")
    print(f"CPU inference           : {latency_ms:.3f} ms/frame")
    print(f"Saved model             : {output_path}\n")
    print("Leave-Subjects-Out Classification Report — Bed-Calibrated Two-Stage TinyML (UNSEEN sub-10 & sub-11):")
    print(report_s2)
    print("Confusion Matrix (rows=true, cols=pred):")
    print(cm_s2)
    print("\nEvent-Level Episode Detection (UNSEEN sub-10 & sub-11):")
    for cls, em in ep_metrics.items():
        print(f"  {cls:15s}: {em['detected']:2d}/{em['total']:2d} episodes ({em['recall']*100:.1f}%)")

    export_real_demo_clips(dataset_dir, bed_zones, PROJECT_ROOT / "scenarios")

    return {
        "model_type": bundle["model_type"],
        "unseen_accuracy_raw": acc_s1,
        "unseen_accuracy_smoothed": acc_s2,
        "unseen_macro_f1_smoothed": macro_f1_s2,
        "unseen_weighted_f1_smoothed": weighted_f1_s2,
        "size_kb": size_kb,
        "latency_ms": latency_ms,
        "episode_metrics": ep_metrics,
        "output_path": str(output_path),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Train Bed-Calibrated Two-Stage TinyML v3 on real TI IWR6843 mm-ADL data.")
    parser.add_argument("--dataset", type=Path, default=DEFAULT_DATASET_DIR, help="Path to extracted mm-ADL dir.")
    parser.add_argument("--output", type=Path, default=DEFAULT_MODEL_PATH, help="Output .joblib model path.")
    parser.add_argument("--stride", type=int, default=2, help="Frame stride (2 = ~10.6 FPS from ~21.3 FPS).")
    args = parser.parse_args()
    train_on_mm_adl(dataset_dir=args.dataset, output_path=args.output, stride=args.stride)


if __name__ == "__main__":
    main()
