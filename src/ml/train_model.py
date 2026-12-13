"""
Train the Edge TinyML Radar Posture Classifier (Module 1, < 2 MB).

Generates physically grounded multi-second 60 GHz hospital-bed radar sequences
covering all 5 occupied posture states:
  - LYING           (sleeping & restless rolling/turning in bed)
  - SITTING_IN_BED  (half-up / sitting upright inside bed)
  - BED_EDGE        (sitting on bed edge with legs swinging out — pre-exit intent)
  - STANDING        (standing / walking outside bed)
  - FALL            (rapid drop onto floor outside bed + post-fall lying on floor)

Optionally merges real room calibration JSONL files recorded with `radar.py --record --label`.
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import joblib
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import classification_report, confusion_matrix
from sklearn.model_selection import GroupShuffleSplit

from src.common.config import PROJECT_ROOT, BedZone, RoomConfig
from src.ml.features import FEATURE_NAMES, RadarFeatureExtractor

CLASSES: List[str] = ["LYING", "SITTING_IN_BED", "BED_EDGE", "STANDING", "FALL"]
DEFAULT_MODEL_PATH = PROJECT_ROOT / "models" / "radar_posture_model.joblib"


def _make_body_points(
    rng: np.random.Generator,
    posture: str,
    bed_zone: BedZone,
    height_m: float,
    mattress_z: float,
    center_x: float,
    center_y: float,
    vx: float,
    vy: float,
    vz: float,
    n_points: int,
    sensor_pos: Tuple[float, float, float] = (0.0, 0.0, 1.25),
    edge_side: int = 1,
) -> Tuple[List[Dict[str, float]], Dict[str, Any]]:
    """
    Generate a realistic noisy 3D 60 GHz CFAR point cloud + target track for a given posture.
    """
    sx, sy, sz = sensor_pos
    pts_xyz: List[Tuple[float, float, float, float]] = []  # (x, y, z, base_snr)

    if posture == "LYING":
        # Body stretched horizontally on mattress inside bed
        # Randomize orientation slightly along bed y-axis or diagonal
        for _ in range(n_points):
            u = rng.uniform(-0.75, 0.75)  # along body length
            lat = rng.normal(0.0, 0.16)
            px = np.clip(center_x + lat, bed_zone.x_min + 0.05, bed_zone.x_max - 0.05)
            py = np.clip(center_y + u * 0.75, bed_zone.y_min + 0.05, bed_zone.y_max - 0.05)
            # Torso/head slightly higher than legs, plus duvet/pillow variation
            pz = mattress_z + rng.uniform(0.04, 0.27)
            snr = rng.uniform(16.0, 34.0) if abs(u) < 0.35 else rng.uniform(12.0, 24.0)
            pts_xyz.append((float(px), float(py), float(pz), float(snr)))

    elif posture == "SITTING_IN_BED":
        # Torso upright inside bed (head ~ mattress + 0.65..0.85m), legs on mattress inside bed
        torso_top = mattress_z + height_m * rng.uniform(0.38, 0.48)
        n_torso = max(4, int(n_points * 0.65))
        n_legs = max(2, n_points - n_torso)
        for _ in range(n_torso):
            px = np.clip(center_x + rng.normal(0.0, 0.14), bed_zone.x_min + 0.08, bed_zone.x_max - 0.08)
            py = np.clip(center_y + rng.normal(0.0, 0.14), bed_zone.y_min + 0.08, bed_zone.y_max - 0.08)
            pz = rng.uniform(mattress_z + 0.12, torso_top)
            pts_xyz.append((float(px), float(py), float(pz), float(rng.uniform(18.0, 35.0))))
        for _ in range(n_legs):
            px = np.clip(center_x + rng.normal(0.0, 0.15), bed_zone.x_min + 0.06, bed_zone.x_max - 0.06)
            py = np.clip(center_y - rng.uniform(0.15, 0.55), bed_zone.y_min + 0.05, bed_zone.y_max - 0.05)
            pz = mattress_z + rng.uniform(0.02, 0.22)
            pts_xyz.append((float(px), float(py), float(pz), float(rng.uniform(13.0, 23.0))))

    elif posture == "BED_EDGE":
        # Hips/torso right on bed edge (x_max or x_min or y_min), legs dangling outside bed toward floor
        torso_top = mattress_z + height_m * rng.uniform(0.38, 0.49)
        if edge_side >= 0:
            edge_x = bed_zone.x_max + rng.uniform(-0.14, 0.12)
            out_dir = 1.0
        else:
            edge_x = bed_zone.x_min + rng.uniform(-0.12, 0.14)
            out_dir = -1.0
        n_torso = max(4, int(n_points * 0.60))
        n_legs = max(2, n_points - n_torso)
        for _ in range(n_torso):
            px = edge_x + rng.normal(0.0, 0.11)
            py = center_y + rng.normal(0.0, 0.14)
            pz = rng.uniform(mattress_z + 0.05, torso_top)
            pts_xyz.append((float(px), float(py), float(pz), float(rng.uniform(18.0, 34.0))))
        for _ in range(n_legs):
            # Lower legs/feet outside the bed footprint at z = 0.08..0.55m
            px = edge_x + out_dir * rng.uniform(0.14, 0.45)
            py = center_y + rng.normal(0.0, 0.14)
            pz = rng.uniform(0.08, mattress_z + 0.02)
            pts_xyz.append((float(px), float(py), float(pz), float(rng.uniform(12.0, 22.0))))

    elif posture == "STANDING":
        # Upright person outside (or stepping away from) the bed, height ~ 1.48..1.92m
        for _ in range(n_points):
            frac = rng.uniform(0.08, 1.0)
            px = center_x + rng.normal(0.0, 0.14)
            py = center_y + rng.normal(0.0, 0.14)
            pz = frac * height_m + rng.normal(0.0, 0.03)
            snr = rng.uniform(19.0, 36.0) if 0.45 <= frac <= 0.85 else rng.uniform(13.0, 24.0)
            pts_xyz.append((float(px), float(py), float(np.clip(pz, 0.05, 2.20)), float(snr)))

    elif posture == "FALL":
        # Collapsed body on floor outside bed (z = 0.05..0.42m), or mid-fall dropping fast
        for _ in range(n_points):
            px = center_x + rng.normal(0.0, 0.26)
            py = center_y + rng.normal(0.0, 0.26)
            pz = rng.uniform(0.05, 0.42)
            snr = rng.uniform(15.0, 31.0)
            pts_xyz.append((float(px), float(py), float(pz), float(snr)))

    point_cloud: List[Dict[str, float]] = []
    for px, py, pz, snr in pts_xyz:
        # Compute radial Doppler velocity from 3D velocity + realistic micro-Doppler noise
        rx, ry, rz = px - sx, py - sy, pz - sz
        r = max(float(np.sqrt(rx * rx + ry * ry + rz * rz)), 0.1)
        v_rad = (vx * rx + vy * ry + vz * rz) / r + float(rng.normal(0.0, 0.05))
        point_cloud.append(
            {
                "x": round(px, 3),
                "y": round(py, 3),
                "z": round(max(0.04, pz), 3),
                "v": round(v_rad, 3),
                "snr": round(float(np.clip(snr + rng.normal(0.0, 1.5), 8.0, 48.0)), 2),
            }
        )

    xs = [p["x"] for p in point_cloud]
    ys = [p["y"] for p in point_cloud]
    zs = [p["z"] for p in point_cloud]
    cx, cy, cz = float(np.mean(xs)), float(np.mean(ys)), float(np.mean(zs))
    target = {
        "track_id": 1,
        "centroid": {"x": round(cx, 3), "y": round(cy, 3), "z": round(cz, 3)},
        "velocity": {"vx": round(vx, 3), "vy": round(vy, 3), "vz": round(vz, 3)},
        "bbox_max_z": round(max(zs), 3),
        "in_bed_zone": bed_zone.contains(cx, cy),
        "num_points": len(point_cloud),
    }
    return point_cloud, target


def _add_caregiver_target(
    rng: np.random.Generator,
    bed_zone: BedZone,
    t_idx: int,
) -> Tuple[List[Dict[str, float]], Dict[str, Any]]:
    """Synthesize a standing caregiver walking next to the bed (track_id=2)."""
    side = 1.0 if (t_idx % 2 == 0) else -1.0
    cx = (bed_zone.x_max + rng.uniform(0.55, 1.15)) if side > 0 else (bed_zone.x_min - rng.uniform(0.55, 1.15))
    cy = rng.uniform(bed_zone.y_min, bed_zone.y_max)
    pts, tgt = _make_body_points(
        rng=rng,
        posture="STANDING",
        bed_zone=bed_zone,
        height_m=float(rng.uniform(1.60, 1.85)),
        mattress_z=bed_zone.mattress_height_m,
        center_x=float(cx),
        center_y=float(cy),
        vx=float(rng.normal(0.0, 0.2)),
        vy=float(rng.normal(0.0, 0.2)),
        vz=0.0,
        n_points=int(rng.integers(10, 18)),
    )
    tgt["track_id"] = 2
    return pts, tgt


def generate_synthetic_dataset(
    bed_zone: BedZone,
    n_sequences: int = 240,
    seed: int = 42,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Generate realistic multi-second 8 Hz sequences covering static postures,
    restless rolling, pre-exit transitions, caregiver visits, and falls.
    Returns (X, y, groups) where `groups` is sequence_id for leak-free GroupShuffleSplit.
    """
    rng = np.random.default_rng(seed)
    X_rows: List[np.ndarray] = []
    y_rows: List[int] = []
    groups: List[int] = []

    scenario_types = [
        "sleep_and_roll",
        "sit_up_in_bed",
        "bed_exit_full",
        "fall_from_standing",
        "fall_from_bed_edge",
        "caregiver_in_room",
    ]

    for seq_id in range(n_sequences):
        extractor = RadarFeatureExtractor(bed_zone=bed_zone)
        stype = scenario_types[seq_id % len(scenario_types)]
        hz = float(rng.choice([8.0, 10.0]))
        dt_ms = int(round(1000.0 / hz))
        height_m = float(rng.uniform(1.52, 1.92))
        mattress_z = float(rng.uniform(0.48, 0.62))
        edge_side = int(rng.choice([-1, 1]))
        bed_cx = float(rng.uniform(bed_zone.x_min + 0.25, bed_zone.x_max - 0.25))
        bed_cy = float(rng.uniform(bed_zone.y_min + 0.35, bed_zone.y_max - 0.35))
        out_x = (bed_zone.x_max + float(rng.uniform(0.35, 0.95))) if edge_side > 0 else (bed_zone.x_min - float(rng.uniform(0.35, 0.95)))
        out_y = float(rng.uniform(bed_zone.y_min, bed_zone.y_max + 0.25))

        # Build frame schedule: list of (label, cx, cy, vx, vy, vz, include_caregiver)
        schedule: List[Tuple[str, float, float, float, float, float, bool]] = []

        if stype == "sleep_and_roll":
            # 2s calm sleep + 1.5s restless turning + 2s calm sleep
            for _ in range(int(2.0 * hz)):
                schedule.append(("LYING", bed_cx, bed_cy, 0.0, 0.0, 0.0, False))
            for k in range(int(1.5 * hz)):
                roll_vx = float(0.45 * np.sin(k * 0.8))
                schedule.append(("LYING", bed_cx + 0.08 * np.sin(k * 0.5), bed_cy, roll_vx, 0.08, 0.05, False))
            for _ in range(int(2.0 * hz)):
                schedule.append(("LYING", bed_cx, bed_cy, 0.0, 0.0, 0.0, False))

        elif stype == "sit_up_in_bed":
            for _ in range(int(1.5 * hz)):
                schedule.append(("LYING", bed_cx, bed_cy, 0.0, 0.0, 0.0, False))
            for _ in range(int(3.5 * hz)):
                schedule.append(("SITTING_IN_BED", bed_cx, bed_cy, 0.0, 0.0, float(rng.uniform(-0.05, 0.25)), False))
            for _ in range(int(1.5 * hz)):
                schedule.append(("LYING", bed_cx, bed_cy, 0.0, 0.0, -0.15, False))

        elif stype == "bed_exit_full":
            for _ in range(int(1.5 * hz)):
                schedule.append(("LYING", bed_cx, bed_cy, 0.0, 0.0, 0.0, False))
            for _ in range(int(1.5 * hz)):
                schedule.append(("SITTING_IN_BED", bed_cx, bed_cy, 0.08 * edge_side, 0.0, 0.15, False))
            for _ in range(int(2.5 * hz)):
                schedule.append(("BED_EDGE", bed_cx, bed_cy, 0.12 * edge_side, 0.0, 0.02, False))
            for k in range(int(2.5 * hz)):
                schedule.append(("STANDING", out_x + 0.05 * k * edge_side, out_y, 0.25 * edge_side, 0.10, 0.08 if k < 4 else 0.0, False))

        elif stype == "fall_from_standing":
            for _ in range(int(1.5 * hz)):
                schedule.append(("BED_EDGE", bed_cx, bed_cy, 0.05 * edge_side, 0.0, 0.0, False))
            for _ in range(int(1.8 * hz)):
                schedule.append(("STANDING", out_x, out_y, 0.18 * edge_side, 0.08, 0.0, False))
            # Rapid collapse + motionless on floor
            for k in range(int(3.2 * hz)):
                vz_fall = float(rng.uniform(-2.6, -1.1)) if k < int(0.7 * hz) else float(rng.normal(0.0, 0.03))
                vx_fall = float(rng.normal(0.35 * edge_side, 0.15)) if k < int(0.7 * hz) else 0.0
                schedule.append(("FALL", out_x + 0.15 * edge_side, out_y, vx_fall, 0.0, vz_fall, False))

        elif stype == "fall_from_bed_edge":
            for _ in range(int(1.5 * hz)):
                schedule.append(("LYING", bed_cx, bed_cy, 0.0, 0.0, 0.0, False))
            for _ in range(int(2.0 * hz)):
                schedule.append(("BED_EDGE", bed_cx, bed_cy, 0.10 * edge_side, 0.0, 0.0, False))
            for k in range(int(3.0 * hz)):
                vz_fall = float(rng.uniform(-2.2, -0.9)) if k < int(0.6 * hz) else 0.0
                schedule.append(("FALL", out_x, out_y, 0.25 * edge_side if k < 5 else 0.0, 0.0, vz_fall, False))

        elif stype == "caregiver_in_room":
            for _ in range(int(2.0 * hz)):
                schedule.append(("LYING", bed_cx, bed_cy, 0.0, 0.0, 0.0, True))
            for _ in range(int(2.0 * hz)):
                schedule.append(("SITTING_IN_BED", bed_cx, bed_cy, 0.0, 0.0, 0.05, True))
            for _ in range(int(2.0 * hz)):
                schedule.append(("BED_EDGE", bed_cx, bed_cy, 0.0, 0.0, 0.0, True))

        ts_ms = 1_764_798_400_000 + seq_id * 60_000
        for f_idx, (label, cx, cy, vx, vy, vz, with_caregiver) in enumerate(schedule):
            n_pts = int(rng.integers(8, 25))
            pts, tgt = _make_body_points(
                rng=rng,
                posture=label,
                bed_zone=bed_zone,
                height_m=height_m,
                mattress_z=mattress_z,
                center_x=cx,
                center_y=cy,
                vx=vx,
                vy=vy,
                vz=vz,
                n_points=n_pts,
                edge_side=edge_side,
            )
            targets = [tgt]
            if with_caregiver:
                cg_pts, cg_tgt = _add_caregiver_target(rng, bed_zone, f_idx)
                pts = pts + cg_pts
                targets.append(cg_tgt)

            frame = {
                "device_id": "radar_sim",
                "timestamp_ms": ts_ms + f_idx * dt_ms,
                "frame_id": f_idx,
                "heartbeat_ok": True,
                "imu_tilt_deg": float(rng.uniform(0.0, 0.6)),
                "targets": targets,
                "point_cloud": pts,
            }
            feat, _ = extractor.extract(frame)
            if feat is not None:
                X_rows.append(feat)
                y_rows.append(CLASSES.index(label))
                groups.append(seq_id)

    return (
        np.asarray(X_rows, dtype=np.float32),
        np.asarray(y_rows, dtype=np.int64),
        np.asarray(groups, dtype=np.int64),
    )


def load_labeled_jsonl(
    paths: List[Path],
    bed_zone: BedZone,
    start_group_id: int = 10_000,
    repeat_weight: int = 4,
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Load optional real room calibration JSONL recordings (each line containing a `"label"` field).
    Upweights real recordings so room-specific fine-tuning adapts quickly.
    """
    X_rows: List[np.ndarray] = []
    y_rows: List[int] = []
    groups: List[int] = []

    for idx, path in enumerate(paths):
        extractor = RadarFeatureExtractor(bed_zone=bed_zone)
        gid = start_group_id + idx
        with path.open("r", encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                rec = json.loads(line)
                label = str(rec.get("label", "")).upper()
                if label not in CLASSES:
                    continue
                feat, _ = extractor.extract(rec)
                if feat is None:
                    continue
                cls_id = CLASSES.index(label)
                for _ in range(repeat_weight):
                    X_rows.append(feat)
                    y_rows.append(cls_id)
                    groups.append(gid)

    if not X_rows:
        return (
            np.empty((0, len(FEATURE_NAMES)), dtype=np.float32),
            np.empty((0,), dtype=np.int64),
            np.empty((0,), dtype=np.int64),
        )
    return (
        np.asarray(X_rows, dtype=np.float32),
        np.asarray(y_rows, dtype=np.int64),
        np.asarray(groups, dtype=np.int64),
    )


def train_and_save(
    output_path: Path = DEFAULT_MODEL_PATH,
    config_path: Optional[Path] = None,
    extra_jsonl: Optional[List[Path]] = None,
    n_sequences: int = 240,
) -> Dict[str, Any]:
    cfg = RoomConfig.load(config_path)
    t0 = time.perf_counter()

    X, y, groups = generate_synthetic_dataset(cfg.bed_zone, n_sequences=n_sequences)
    if extra_jsonl:
        X_real, y_real, g_real = load_labeled_jsonl(extra_jsonl, cfg.bed_zone)
        if len(X_real) > 0:
            X = np.vstack([X, X_real])
            y = np.concatenate([y, y_real])
            groups = np.concatenate([groups, g_real])
            print(f"[train] Merged {len(X_real)} weighted real calibration frames from {len(extra_jsonl)} file(s).")

    splitter = GroupShuffleSplit(n_splits=1, test_size=0.20, random_state=42)
    train_idx, val_idx = next(splitter.split(X, y, groups))

    # Compact RandomForest tuned for Raspberry Pi TinyML (< 500 KB, < 1 ms/frame)
    clf = RandomForestClassifier(
        n_estimators=40,
        max_depth=10,
        min_samples_leaf=4,
        class_weight="balanced_subsample",
        random_state=42,
        n_jobs=-1,
    )
    clf.fit(X[train_idx], y[train_idx])

    y_pred = clf.predict(X[val_idx])
    report = classification_report(y[val_idx], y_pred, target_names=CLASSES, digits=3)
    cm = confusion_matrix(y[val_idx], y_pred)
    val_acc = float(np.mean(y_pred == y[val_idx]))

    # Benchmark single-frame CPU latency (single-threaded for Raspberry Pi edge)
    clf.n_jobs = 1
    sample = X[val_idx[:1]]
    t_lat = time.perf_counter()
    for _ in range(200):
        clf.predict_proba(sample)
    latency_ms = ((time.perf_counter() - t_lat) / 200.0) * 1000.0

    # Retrain on 100% of data for final edge bundle
    clf.n_jobs = -1
    clf.fit(X, y)
    clf.n_jobs = 1

    output_path.parent.mkdir(parents=True, exist_ok=True)
    bundle = {
        "model": clf,
        "classes": CLASSES,
        "feature_names": FEATURE_NAMES,
        "trained_at_ms": int(time.time() * 1000),
        "val_accuracy": round(val_acc, 4),
        "single_frame_latency_ms": round(latency_ms, 3),
    }
    joblib.dump(bundle, output_path, compress=3)
    size_kb = output_path.stat().st_size / 1024.0
    elapsed = time.perf_counter() - t0

    print(f"\n=== Edge TinyML Radar Model Trained in {elapsed:.2f}s ===")
    print(f"Dataset size      : {len(X)} frames across {len(np.unique(groups))} sequences")
    print(f"Validation acc    : {val_acc * 100:.2f}%")
    print(f"Artifact size     : {size_kb:.1f} KB (budget < 2048 KB)")
    print(f"CPU inference     : {latency_ms:.3f} ms/frame")
    print(f"Saved model       : {output_path}\n")
    print("Validation Classification Report:")
    print(report)
    print("Confusion Matrix (rows=true, cols=pred):")
    print(cm)

    return {
        "val_accuracy": val_acc,
        "size_kb": size_kb,
        "latency_ms": latency_ms,
        "output_path": str(output_path),
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Train the Edge TinyML 60 GHz Radar Posture Model.")
    parser.add_argument("--output", type=Path, default=DEFAULT_MODEL_PATH, help="Output .joblib model path.")
    parser.add_argument("--config", type=Path, default=None, help="Optional path to room_config.json.")
    parser.add_argument("--sequences", type=int, default=240, help="Number of synthetic multi-second sequences.")
    parser.add_argument("--extra-data", type=Path, nargs="*", default=[], help="Optional labeled calibration .jsonl files.")
    args = parser.parse_args()

    train_and_save(
        output_path=args.output,
        config_path=args.config,
        extra_jsonl=args.extra_data,
        n_sequences=args.sequences,
    )


if __name__ == "__main__":
    main()
