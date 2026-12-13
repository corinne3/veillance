"""Room configuration, bed-zone geometry, and radar payload normalization."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_CONFIG_PATH = PROJECT_ROOT / "config" / "room_config.json"


@dataclass
class BedZone:
    x_min: float = -0.65
    x_max: float = 0.65
    y_min: float = 1.20
    y_max: float = 2.60
    mattress_height_m: float = 0.55

    def contains(self, x: float, y: float, margin: float = 0.0) -> bool:
        return (
            (self.x_min - margin) <= x <= (self.x_max + margin)
            and (self.y_min - margin) <= y <= (self.y_max + margin)
        )

    def signed_distance(self, x: float, y: float) -> float:
        """
        Signed Euclidean distance from (x, y) to the bed rectangle boundary.
          < 0 : inside the bed (more negative = deeper inside)
          = 0 : directly on the bed edge
          > 0 : outside the bed
        """
        dx_out = max(self.x_min - x, 0.0, x - self.x_max)
        dy_out = max(self.y_min - y, 0.0, y - self.y_max)
        if dx_out > 0.0 or dy_out > 0.0:
            return float((dx_out ** 2 + dy_out ** 2) ** 0.5)
        dist_to_edge = min(x - self.x_min, self.x_max - x, y - self.y_min, self.y_max - y)
        return -float(dist_to_edge)

    def to_dict(self) -> Dict[str, float]:
        return {
            "x_min": self.x_min,
            "x_max": self.x_max,
            "y_min": self.y_min,
            "y_max": self.y_max,
            "mattress_height_m": self.mattress_height_m,
        }


@dataclass
class PatientProfile:
    bed_id: str = "LIT-17"
    patient_ref: str = "P017"
    risk_score: int = 85
    risk_level: int = 3
    night_window: str = "22:00-06:00"
    lang: str = "fr"
    civility: Optional[str] = None
    flags: Dict[str, Any] = field(
        default_factory=lambda: {
            "cognitive_impairment": False,
            "hearing_impaired": False,
            "visual_impairment": False,
            "ortho_hypotension": True,
            "sedative_active": False,
            "diuretic_active": False,
            "insulin_risk": False,
            "mobility_aid": "deambulateur",
        }
    )

    def to_dict(self) -> Dict[str, Any]:
        return {
            "bed_id": self.bed_id,
            "patient_ref": self.patient_ref,
            "risk_score": int(self.risk_score),
            "risk_level": int(self.risk_level),
            "night_window": self.night_window,
            "lang": self.lang,
            "civility": self.civility,
            "flags": dict(self.flags),
        }


@dataclass
class RoomConfig:
    device_id: str = "radar_ch204"
    sensor_height_m: float = 1.25
    sensor_pitch_deg: float = 10.0
    fov_h_deg: float = 68.0
    camera_index: int = 1
    rotate_deg: int = 0
    target_hz: float = 8.0
    bed_zone: BedZone = field(default_factory=BedZone)
    default_profile: PatientProfile = field(default_factory=PatientProfile)

    @classmethod
    def load(cls, path: Optional[Path] = None) -> "RoomConfig":
        cfg_path = Path(path) if path is not None else DEFAULT_CONFIG_PATH
        if not cfg_path.exists():
            return cls()
        raw = json.loads(cfg_path.read_text(encoding="utf-8"))
        bz_raw = raw.get("bed_zone", {})
        prof_raw = raw.get("default_profile", {})
        return cls(
            device_id=raw.get("device_id", "radar_ch204"),
            sensor_height_m=float(raw.get("sensor_height_m", 1.25)),
            sensor_pitch_deg=float(raw.get("sensor_pitch_deg", 10.0)),
            fov_h_deg=float(raw.get("fov_h_deg", 68.0)),
            camera_index=int(raw.get("camera_index", 1)),
            rotate_deg=int(raw.get("rotate_deg", 0)),
            target_hz=float(raw.get("target_hz", 8.0)),
            bed_zone=BedZone(
                x_min=float(bz_raw.get("x_min", -0.65)),
                x_max=float(bz_raw.get("x_max", 0.65)),
                y_min=float(bz_raw.get("y_min", 1.20)),
                y_max=float(bz_raw.get("y_max", 2.60)),
                mattress_height_m=float(bz_raw.get("mattress_height_m", 0.55)),
            ),
            default_profile=PatientProfile(
                bed_id=str(prof_raw.get("bed_id", "LIT-17")),
                patient_ref=str(prof_raw.get("patient_ref", "P017")),
                risk_score=int(prof_raw.get("risk_score", 87)),
                risk_level=int(prof_raw.get("risk_level", 3)),
                night_window=str(prof_raw.get("night_window", "22:00-06:00")),
                lang=str(prof_raw.get("lang", "fr")),
                civility=prof_raw.get("civility", None),
                flags=dict(prof_raw.get("flags", PatientProfile().flags)),
            ),
        )


def normalize_radar_frame(frame: Dict[str, Any], bed_zone: Optional[BedZone] = None) -> Dict[str, Any]:
    """
    Normalize both Section 5A frames (`point_cloud`, `targets`, `v`) and legacy
    frames (`points`, `velocity`) into the canonical Section 5A schema.
    """
    bz = bed_zone or BedZone()
    raw_points = frame.get("point_cloud")
    if raw_points is None:
        raw_points = frame.get("points", [])

    point_cloud: List[Dict[str, float]] = []
    for p in raw_points:
        v = p.get("v", p.get("velocity", 0.0))
        point_cloud.append(
            {
                "x": float(p.get("x", 0.0)),
                "y": float(p.get("y", 0.0)),
                "z": float(p.get("z", 0.0)),
                "v": float(v),
                "snr": float(p.get("snr", 15.0)),
            }
        )

    targets = frame.get("targets")
    if targets is None:
        targets = []
        if point_cloud:
            xs = [p["x"] for p in point_cloud]
            ys = [p["y"] for p in point_cloud]
            zs = [p["z"] for p in point_cloud]
            cx = sum(xs) / len(xs)
            cy = sum(ys) / len(ys)
            cz = sum(zs) / len(zs)
            targets.append(
                {
                    "track_id": 1,
                    "centroid": {"x": round(cx, 3), "y": round(cy, 3), "z": round(cz, 3)},
                    "velocity": {"vx": 0.0, "vy": 0.0, "vz": 0.0},
                    "bbox_max_z": round(max(zs), 3),
                    "in_bed_zone": bz.contains(cx, cy),
                    "num_points": len(point_cloud),
                }
            )

    return {
        "device_id": str(frame.get("device_id", "radar_ch204")),
        "timestamp_ms": int(frame.get("timestamp_ms", 0)),
        "frame_id": int(frame.get("frame_id", 0)),
        "heartbeat_ok": bool(frame.get("heartbeat_ok", True)),
        "imu_tilt_deg": float(frame.get("imu_tilt_deg", 0.0)),
        "ambient_lux": float(frame.get("ambient_lux", 3.2)),
        "targets": targets,
        "point_cloud": point_cloud,
    }


def select_primary_target(targets: List[Dict[str, Any]], bed_zone: BedZone) -> Tuple[Optional[Dict[str, Any]], int]:
    """
    Pick the patient target (preferring track_id=1 or the target closest to the bed)
    and return (primary_target, total_target_count).
    """
    if not targets:
        return None, 0
    # Prefer target closest to (or inside) the bed zone so a walking caregiver does not hijack track selection
    best = min(
        targets,
        key=lambda t: (
            bed_zone.signed_distance(
                float(t["centroid"]["x"]),
                float(t["centroid"]["y"]),
            ),
            int(t.get("track_id", 99)),
        ),
    )
    return best, len(targets)
