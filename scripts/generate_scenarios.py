"""
Generate the 5 deterministic safety-net demo scenarios (Section 6) in Section 5A JSONL format.

Scenarios:
  1. 01_restless_turning.jsonl  — Restless tossing & turning in bed -> 0 alerts
  2. 02_caregiver_visit.jsonl   — Caregiver enters room (2 targets) -> alert inhibited
  3. 03_nocturnal_pre_exit.jsonl — Nocturnal high-risk pre-exit (LYING -> SITTING -> BED_EDGE) -> LED + Vocal Brake + Pre-Alert
  4. 04_fall_no_response.jsonl  — Bed exit -> rapid FALL -> 15s silence -> Level 1 Critical Escalation
  5. 05_sensor_impact_tilt.jsonl — Stretcher bumps wall box (imu_tilt_deg = 14.5 deg) -> Maintenance Alert
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Dict, List

import numpy as np

from src.common.config import PROJECT_ROOT, RoomConfig
from src.ml.train_model import _add_caregiver_target, _make_body_points

SCENARIOS_DIR = PROJECT_ROOT / "scenarios"


def _write_jsonl(path: Path, frames: List[Dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8") as fh:
        for frame in frames:
            fh.write(json.dumps(frame) + "\n")


def generate_all_scenarios(output_dir: Path = SCENARIOS_DIR) -> Dict[str, Path]:
    cfg = RoomConfig.load()
    bz = cfg.bed_zone
    hz = 8.0
    dt_ms = int(round(1000.0 / hz))
    base_ts = 1_764_798_400_000
    bed_cx = 0.5 * (bz.x_min + bz.x_max)
    bed_cy = 0.5 * (bz.y_min + bz.y_max)
    out_x = bz.x_max + 0.55
    out_y = bed_cy - 0.10
    generated: Dict[str, Path] = {}

    # 1. Restless turning (10s @ 8 Hz = 80 frames) -> 0 alerts
    rng = np.random.default_rng(101)
    frames = []
    for k in range(80):
        turning = 24 <= k <= 52
        vx = float(0.45 * np.sin((k - 24) * 0.55)) if turning else 0.0
        cx = bed_cx + (0.10 * np.sin((k - 24) * 0.35) if turning else 0.0)
        pts, tgt = _make_body_points(
            rng, "LYING", bz, 1.72, bz.mattress_height_m, cx, bed_cy, vx, 0.05 if turning else 0.0, 0.0, 14
        )
        frames.append({
            "device_id": cfg.device_id,
            "timestamp_ms": base_ts + k * dt_ms,
            "frame_id": k,
            "heartbeat_ok": True,
            "imu_tilt_deg": round(float(rng.uniform(0.1, 0.4)), 2),
            "targets": [tgt],
            "point_cloud": pts,
        })
    p1 = output_dir / "01_restless_turning.jsonl"
    _write_jsonl(p1, frames)
    generated["01_restless_turning"] = p1

    # 2. Caregiver visit (10s @ 8 Hz = 80 frames) -> patient sits on bed edge while caregiver assists -> 0 alerts
    rng = np.random.default_rng(102)
    frames = []
    for k in range(80):
        posture = "LYING" if k < 20 else ("SITTING_IN_BED" if k < 40 else "BED_EDGE")
        pts, tgt = _make_body_points(
            rng, posture, bz, 1.68, bz.mattress_height_m, bed_cx, bed_cy, 0.0, 0.0, 0.0, 14, edge_side=1
        )
        targets = [tgt]
        # Caregiver enters at frame 12 (before patient sits at edge) and stays to assist
        if k >= 12:
            cg_pts, cg_tgt = _add_caregiver_target(rng, bz, k)
            pts = pts + cg_pts
            targets.append(cg_tgt)
        frames.append({
            "device_id": cfg.device_id,
            "timestamp_ms": base_ts + k * dt_ms,
            "frame_id": k,
            "heartbeat_ok": True,
            "imu_tilt_deg": round(float(rng.uniform(0.1, 0.4)), 2),
            "targets": targets,
            "point_cloud": pts,
        })
    p2 = output_dir / "02_caregiver_visit.jsonl"
    _write_jsonl(p2, frames)
    generated["02_caregiver_visit"] = p2

    # 3. Nocturnal at-risk pre-exit (12s @ 8 Hz = 96 frames) -> LED ON + Vocal Brake + pre_exit_alert
    rng = np.random.default_rng(103)
    frames = []
    for k in range(96):
        if k < 24:
            posture, vz = "LYING", 0.0
        elif k < 52:
            posture, vz = "SITTING_IN_BED", 0.15 if k < 32 else 0.0
        else:
            posture, vz = "BED_EDGE", 0.0
        pts, tgt = _make_body_points(
            rng, posture, bz, 1.70, bz.mattress_height_m, bed_cx, bed_cy, 0.08 if 48 <= k <= 58 else 0.0, 0.0, vz, 15, edge_side=1
        )
        frames.append({
            "device_id": cfg.device_id,
            "timestamp_ms": base_ts + k * dt_ms,
            "frame_id": k,
            "heartbeat_ok": True,
            "imu_tilt_deg": round(float(rng.uniform(0.1, 0.4)), 2),
            "targets": [tgt],
            "point_cloud": pts,
        })
    p3 = output_dir / "03_nocturnal_pre_exit.jsonl"
    _write_jsonl(p3, frames)
    generated["03_nocturnal_pre_exit"] = p3

    # 4. Fall with no vocal response (24s @ 8 Hz = 192 frames) -> fall_confirmed + 15s silence -> CRITICAL escalation
    rng = np.random.default_rng(104)
    frames = []
    for k in range(192):
        if k < 16:
            posture, cx, cy, vx, vz = "BED_EDGE", bed_cx, bed_cy, 0.05, 0.0
        elif k < 32:
            posture, cx, cy, vx, vz = "STANDING", out_x, out_y, 0.20, 0.05
        else:
            # Collapse from frame 32..38, then motionless on floor for > 16s
            vz = -2.1 if k < 38 else 0.0
            vx = 0.30 if k < 38 else 0.0
            posture, cx, cy = "FALL", out_x + 0.18, out_y
        pts, tgt = _make_body_points(
            rng, posture, bz, 1.74, bz.mattress_height_m, cx, cy, vx, 0.0, vz, 15, edge_side=1
        )
        frames.append({
            "device_id": cfg.device_id,
            "timestamp_ms": base_ts + k * dt_ms,
            "frame_id": k,
            "heartbeat_ok": True,
            "imu_tilt_deg": round(float(rng.uniform(0.1, 0.4)), 2),
            "targets": [tgt],
            "point_cloud": pts,
        })
    p4 = output_dir / "04_fall_no_response.jsonl"
    _write_jsonl(p4, frames)
    generated["04_fall_no_response"] = p4

    # 5. Box impact / accelerometer tilt (8s @ 8 Hz = 64 frames) -> sensor_maintenance_alert
    rng = np.random.default_rng(105)
    frames = []
    for k in range(64):
        pts, tgt = _make_body_points(
            rng, "LYING", bz, 1.70, bz.mattress_height_m, bed_cx, bed_cy, 0.0, 0.0, 0.0, 14
        )
        tilt = round(float(rng.uniform(0.1, 0.4)), 2) if k < 28 else round(14.5 + float(rng.normal(0.0, 0.3)), 2)
        frames.append({
            "device_id": cfg.device_id,
            "timestamp_ms": base_ts + k * dt_ms,
            "frame_id": k,
            "heartbeat_ok": True,
            "imu_tilt_deg": tilt,
            "ambient_lux": 3.0,
            "targets": [tgt],
            "point_cloud": pts,
        })
    p5 = output_dir / "05_sensor_impact_tilt.jsonl"
    _write_jsonl(p5, frames)
    generated["05_sensor_impact_tilt"] = p5

    # 8. Rapid sit-up in bed (FAST_SIT_UP, 9s @ 8 Hz = 72 frames) -> triggers VOICE_ORTHO_SLOW on P017
    rng = np.random.default_rng(108)
    frames = []
    for k in range(72):
        if k < 24:
            posture, vz = "LYING", 0.0
        elif k < 34:
            posture, vz = "SITTING_IN_BED", 0.95
        else:
            posture, vz = "SITTING_IN_BED", 0.05
        pts, tgt = _make_body_points(
            rng, posture, bz, 1.72, bz.mattress_height_m, bed_cx, bed_cy, 0.05, 0.0, vz, 15
        )
        frames.append({
            "device_id": cfg.device_id,
            "timestamp_ms": base_ts + k * dt_ms,
            "frame_id": k,
            "heartbeat_ok": True,
            "imu_tilt_deg": round(float(rng.uniform(0.1, 0.4)), 2),
            "ambient_lux": 2.4,
            "targets": [tgt],
            "point_cloud": pts,
        })
    p8 = output_dir / "08_fast_sit_up_ortho.jsonl"
    _write_jsonl(p8, frames)
    generated["08_fast_sit_up_ortho"] = p8

    # 9. Prolonged abnormal agitation in bed (10s @ 8 Hz = 80 frames, 6s sustained agitation)
    #    -> P012 (insulin): VOICE_CHECK_DISTRESS | P024 (deaf): VISUAL_ONLY_DEAF | P004 (autonomous): SILENT_NO_ACTION
    rng = np.random.default_rng(109)
    frames = []
    for k in range(80):
        agitated = 16 <= k <= 68
        vx = float(0.55 * np.sin((k - 16) * 0.9)) if agitated else 0.0
        vy = float(0.40 * np.cos((k - 16) * 0.7)) if agitated else 0.0
        cx = bed_cx + (0.12 * np.sin((k - 16) * 0.6) if agitated else 0.0)
        pts, tgt = _make_body_points(
            rng, "LYING", bz, 1.70, bz.mattress_height_m, cx, bed_cy, vx, vy, 0.0, 14
        )
        if agitated:
            for pt in pts:
                pt["v"] = round(float(rng.choice([-1.0, 1.0]) * rng.uniform(0.32, 0.62)), 3)
        frames.append({
            "device_id": cfg.device_id,
            "timestamp_ms": base_ts + k * dt_ms,
            "frame_id": k,
            "heartbeat_ok": True,
            "imu_tilt_deg": round(float(rng.uniform(0.1, 0.4)), 2),
            "ambient_lux": 2.1,
            "targets": [tgt],
            "point_cloud": pts,
        })
    p9 = output_dir / "09_prolonged_agitation.jsonl"
    _write_jsonl(p9, frames)
    generated["09_prolonged_agitation"] = p9

    return generated


if __name__ == "__main__":
    paths = generate_all_scenarios()
    for name, p in paths.items():
        print(f"Generated {name}: {p}")
