"""
Fast loader and label-alignment module for the real 60 GHz TI IWR6843ISK-ODS mm-ADL dataset
(OwenHan10/mm-ADL, Zenodo DOI: 10.5281/zenodo.22405011).

Implements the official camera-to-radar Unix-timestamp interval alignment rule from
DATA_FORMAT.md, converts radar-centered Z to floor-referenced Z (+1.50 m tripod height),
and maps mm-ADL's 10 frame-level classes to our 5 clinical hospital posture states.
"""

from __future__ import annotations

import csv
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional, Tuple

import numpy as np

# mm-ADL radar was mounted on a 1.50m tripod with 0 deg pitch (per README.md)
MM_ADL_SENSOR_HEIGHT_M = 1.50

# Map mm-ADL's 10 raw camera-aligned classes -> 5 clinical hospital posture classes
MM_ADL_TO_CLINICAL: Dict[str, str] = {
    "LayBed-Stationary": "LYING",
    "Sit-Stationary": "SITTING_IN_BED",
    "Transition-Stand-to-Sit": "SITTING_IN_BED",
    "Transition-Sit-to-LayBed": "SITTING_IN_BED",
    "Transition-LayBed-to-Sit": "BED_EDGE",      # Active sit-up / pre-exit intent from bed
    "Transition-Sit-to-Stand": "BED_EDGE",       # Active rise from seated -> standing
    "Walking": "STANDING",
    "Falling": "FALL",
    "LayFloor-Stationary": "FALL",               # Post-fall motionless on floor
}

CLINICAL_CLASSES: List[str] = ["LYING", "SITTING_IN_BED", "BED_EDGE", "STANDING", "FALL"]


def find_recordings_root(dataset_dir: Path) -> Path:
    if (dataset_dir / "recordings").is_dir():
        return dataset_dir / "recordings"
    for sub in dataset_dir.iterdir():
        if sub.is_dir() and (sub / "recordings").is_dir():
            return sub / "recordings"
    raise FileNotFoundError(f"Could not find 'recordings/' under {dataset_dir}")


def list_runs(dataset_dir: Path) -> List[Tuple[str, str, str, Path]]:
    rec_root = find_recordings_root(dataset_dir)
    runs: List[Tuple[str, str, str, Path]] = []
    for sub_dir in sorted(rec_root.glob("sub-*")):
        if not sub_dir.is_dir():
            continue
        for proto_dir in sorted(sub_dir.glob("protocol-*")):
            if not proto_dir.is_dir():
                continue
            for run_dir in sorted(proto_dir.glob("run-*")):
                if (run_dir / "radar_data.csv").exists() and (run_dir / "frame_labels.csv").exists():
                    runs.append((sub_dir.name, proto_dir.name, run_dir.name, run_dir))
    return runs


def _load_label_intervals(run_dir: Path) -> List[Tuple[float, float, str]]:
    cam_ts: Dict[int, float] = {}
    with (run_dir / "timestamps.csv").open("r", encoding="utf-8-sig", newline="") as fh:
        reader = csv.reader(fh)
        header = next(reader, None)
        if not header:
            return []
        f_col = header.index("Frame")
        t_col = header.index("Timestamp")
        for row in reader:
            if len(row) <= max(f_col, t_col):
                continue
            try:
                cam_ts[int(float(row[f_col]))] = float(row[t_col])
            except ValueError:
                continue

    boundaries: List[Tuple[float, str]] = []
    with (run_dir / "frame_labels.csv").open("r", encoding="utf-8-sig", newline="") as fh:
        reader = csv.reader(fh)
        header = next(reader, None)
        if not header:
            return []
        f_col = header.index("Frame")
        l_col = header.index("Label")
        for row in reader:
            if len(row) <= max(f_col, l_col):
                continue
            try:
                f_idx = int(float(row[f_col]))
                lbl = row[l_col].strip()
            except ValueError:
                continue
            if f_idx in cam_ts:
                boundaries.append((cam_ts[f_idx], lbl))

    boundaries.sort(key=lambda x: x[0])
    intervals: List[Tuple[float, float, str]] = []
    for i, (t_start, lbl) in enumerate(boundaries):
        if lbl.upper() == "END":
            break
        t_end = boundaries[i + 1][0] if (i + 1) < len(boundaries) else float("inf")
        if lbl.upper() == "DELETE" or t_end <= t_start:
            continue
        intervals.append((t_start, t_end, lbl))
    return intervals


def iter_labeled_radar_frames(
    run_dir: Path,
    subject_id: str,
    protocol: str,
    run_id: str,
    sensor_height_m: float = MM_ADL_SENSOR_HEIGHT_M,
    tracked_only: bool = True,
    stride: int = 1,
) -> Iterator[Tuple[Dict[str, Any], str, str]]:
    """
    Fast streaming iterator over aligned Section-5A radar frames from one mm-ADL run.
    `stride=2` downsamples ~21.3 FPS -> ~10.6 FPS (matching our 8-10 Hz edge spec).
    """
    intervals = _load_label_intervals(run_dir)
    if not intervals:
        return

    iv_idx = 0
    n_iv = len(intervals)
    emitted_idx = 0

    def lookup_label(ts: float) -> Optional[str]:
        nonlocal iv_idx
        while iv_idx < n_iv and ts >= intervals[iv_idx][1]:
            iv_idx += 1
        if iv_idx < n_iv and intervals[iv_idx][0] <= ts < intervals[iv_idx][1]:
            return intervals[iv_idx][2]
        return None

    def flush_frame(
        f_num: int,
        ts_s: float,
        pts: List[Dict[str, float]],
        raw_lbl: Optional[str],
    ) -> Optional[Tuple[Dict[str, Any], str, str]]:
        nonlocal emitted_idx
        if not pts or raw_lbl is None:
            return None
        clin_lbl = MM_ADL_TO_CLINICAL.get(raw_lbl)
        if clin_lbl is None:
            return None
        emitted_idx += 1
        if stride > 1 and (emitted_idx % stride) != 0:
            return None
        xs = [p["x"] for p in pts]
        ys = [p["y"] for p in pts]
        zs = [p["z"] for p in pts]
        cx, cy, cz = float(np.mean(xs)), float(np.mean(ys)), float(np.mean(zs))
        frame_dict: Dict[str, Any] = {
            "device_id": f"ti_iwr6843_{subject_id}",
            "timestamp_ms": int(round(ts_s * 1000.0)),
            "frame_id": f_num,
            "heartbeat_ok": True,
            "imu_tilt_deg": 0.0,
            "targets": [
                {
                    "track_id": 1,
                    "centroid": {"x": round(cx, 3), "y": round(cy, 3), "z": round(cz, 3)},
                    "velocity": {"vx": 0.0, "vy": 0.0, "vz": 0.0},
                    "bbox_max_z": round(max(zs), 3),
                    "in_bed_zone": False,
                    "num_points": len(pts),
                }
            ],
            "point_cloud": pts,
            "meta": {
                "subject": subject_id,
                "protocol": protocol,
                "run": run_id,
                "raw_label": raw_lbl,
                "clinical_label": clin_lbl,
            },
        }
        return frame_dict, raw_lbl, clin_lbl

    cur_frame_num: Optional[int] = None
    cur_ts: float = 0.0
    cur_pts: List[Dict[str, float]] = []
    cur_lbl: Optional[str] = None

    with (run_dir / "radar_data.csv").open("r", encoding="utf-8-sig", newline="") as fh:
        reader = csv.reader(fh)
        header = next(reader, None)
        if not header:
            return
        idx_fn = header.index("Frame Number")
        idx_x = header.index("X")
        idx_y = header.index("Y")
        idx_z = header.index("Z")
        idx_v = header.index("velocity")
        idx_snr = header.index("snr")
        idx_ts = header.index("timestamp")
        idx_tid = header.index("target_id") if "target_id" in header else -1

        for row in reader:
            try:
                f_num = int(float(row[idx_fn]))
                ts = float(row[idx_ts])
            except (IndexError, ValueError):
                continue

            if cur_frame_num is not None and f_num != cur_frame_num:
                out = flush_frame(cur_frame_num, cur_ts, cur_pts, cur_lbl)
                if out is not None:
                    yield out
                cur_pts = []
                cur_lbl = None

            if cur_frame_num != f_num:
                cur_frame_num = f_num
                cur_ts = ts
                cur_lbl = lookup_label(ts)

            if cur_lbl is None or cur_lbl not in MM_ADL_TO_CLINICAL:
                continue

            if tracked_only and idx_tid >= 0:
                try:
                    tid = int(float(row[idx_tid]))
                except ValueError:
                    continue
                if not (0 <= tid <= 252):
                    continue

            try:
                x = float(row[idx_x])
                y = float(row[idx_y])
                z = float(row[idx_z]) + sensor_height_m
                v = float(row[idx_v])
                snr = float(row[idx_snr])
            except ValueError:
                continue

            cur_pts.append(
                {
                    "x": round(x, 3),
                    "y": round(y, 3),
                    "z": round(float(np.clip(z, 0.02, 2.50)), 3),
                    "v": round(v, 3),
                    "snr": round(snr, 2),
                }
            )

    if cur_frame_num is not None:
        out = flush_frame(cur_frame_num, cur_ts, cur_pts, cur_lbl)
        if out is not None:
            yield out
