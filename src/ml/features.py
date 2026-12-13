"""
Bed-Calibrated Multi-Frame 3D Radar Point-Cloud Feature Extraction (Module 1).

Consumes 60 GHz radar observables (x, y, z, v, snr) and the room's calibrated
BedZone (x_min, x_max, y_min, y_max, mattress_height_m), producing 58 features:
  - Single-frame mattress-relative elevation, Doppler, and SNR statistics (20)
  - Multi-frame (0.85 s) accumulated 3D geometry, mattress-relative height bands,
    and 3D PCA shape descriptors (linearity, planarity, primary-axis verticality) (14)
  - Calibrated bed-zone spatial features (signed distance to bed edge, in-bed ratio,
    edge proximity, dangling-legs detector, and 1.5s/3.0s bed-exit trajectory) (8)
  - Multi-scale causal kinematics over 0.5 s .. 3.0 s (16)
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from typing import Any, Deque, Dict, List, Optional, Tuple

import numpy as np

from src.common.config import BedZone, normalize_radar_frame, select_primary_target

FEATURE_NAMES: List[str] = [
    # Single-frame mattress-relative & Doppler observables (20)
    "num_points",
    "rel_centroid_z",
    "rel_bbox_max_z",
    "rel_z_p90",
    "rel_z_p75",
    "rel_z_p50",
    "rel_z_p25",
    "rel_z_p10",
    "z_spread",
    "z_std",
    "xy_spread",
    "aspect_ratio_z_xy",
    "rel_snr_weighted_z",
    "snr_mean",
    "snr_max",
    "v_radial_mean",
    "v_radial_p90",
    "v_radial_std",
    "vz",
    "v_horiz",
    # Accumulated 0.85s 3D point-cloud geometry + 3D PCA (14)
    "acc_num_points",
    "rel_acc_z_p90",
    "rel_acc_z_p50",
    "rel_acc_z_p10",
    "acc_z_spread",
    "acc_xy_spread",
    "acc_aspect_ratio",
    "rel_acc_frac_below_mattress",
    "rel_acc_frac_bed_band",
    "rel_acc_frac_standing_band",
    "pca_linearity",
    "pca_planarity",
    "pca_verticality",
    "pca_z_var_ratio",
    # Calibrated Bed-Zone spatial & exit-direction features (8)
    "in_bed_zone",
    "bed_edge_signed_dist",
    "abs_bed_edge_dist",
    "frac_pts_in_bed",
    "frac_pts_near_edge",
    "frac_pts_dangling_legs",
    "bed_dist_delta_15s",
    "bed_dist_delta_3s",
    # Multi-scale causal trajectory & kinematics over 0.5s .. 3.0s (16)
    "rel_z_p90_mean_1s",
    "rel_z_p50_mean_1s",
    "rel_z_p90_mean_3s",
    "z_p90_std_2s",
    "delta_z_05s",
    "delta_z_15s",
    "delta_z_3s",
    "delta_xy_1s",
    "delta_xy_3s",
    "min_vz_1s",
    "max_vz_1s",
    "rel_min_z_p90_2s",
    "rel_max_z_p90_2s",
    "max_speed_1s",
    "v_radial_p90_mean_1s",
    "npts_mean_1s",
]


@dataclass
class _HistoryEntry:
    t_sec: float
    cx: float
    cy: float
    rel_z_p90: float
    rel_z_p50: float
    bed_dist: float
    vz: float
    speed: float
    v_radial_p90: float
    npts: float


class RadarFeatureExtractor:
    """
    Stateful sliding-window feature extractor calibrated to the room's BedZone.
    Call `reset()` between independent recordings or replays.
    """

    def __init__(
        self,
        bed_zone: Optional[BedZone] = None,
        window_sec: float = 3.2,
        cloud_accum_sec: float = 0.85,
    ):
        self.bed_zone = bed_zone or BedZone()
        self.window_sec = window_sec
        self.cloud_accum_sec = cloud_accum_sec
        self._history: Deque[_HistoryEntry] = deque(maxlen=128)
        self._point_buffer: Deque[Tuple[float, np.ndarray]] = deque(maxlen=24)
        self._prev_centroid: Optional[Tuple[float, float, float, float]] = None

    def reset(self) -> None:
        self._history.clear()
        self._point_buffer.clear()
        self._prev_centroid = None

    def _associate_points(
        self,
        point_cloud: List[Dict[str, float]],
        primary_target: Dict[str, Any],
        num_targets: int,
    ) -> List[Dict[str, float]]:
        if not point_cloud:
            return []
        if num_targets <= 1:
            return point_cloud
        cx = float(primary_target["centroid"]["x"])
        cy = float(primary_target["centroid"]["y"])
        associated = [
            p for p in point_cloud
            if ((p["x"] - cx) ** 2 + (p["y"] - cy) ** 2) <= (0.90 ** 2)
        ]
        return associated if associated else point_cloud

    @staticmethod
    def _compute_pca_3d(xyz: np.ndarray) -> Tuple[float, float, float, float]:
        """Compute 3D PCA linearity, planarity, primary-axis verticality, and Z-variance ratio."""
        if xyz.shape[0] < 4:
            return 0.0, 0.0, 0.5, 0.33
        centered = xyz - np.mean(xyz, axis=0, keepdims=True)
        cov = (centered.T @ centered) / max(float(xyz.shape[0] - 1), 1.0)
        tot_var = float(cov[0, 0] + cov[1, 1] + cov[2, 2])
        if tot_var < 1e-6:
            return 0.0, 0.0, 0.5, 0.33
        z_var_ratio = float(cov[2, 2] / (tot_var + 1e-6))
        eigvals, eigvecs = np.linalg.eigh(cov)
        l1 = max(float(eigvals[2]), 0.0)
        l2 = max(float(eigvals[1]), 0.0)
        l3 = max(float(eigvals[0]), 0.0)
        v1 = eigvecs[:, 2]
        linearity = float((l1 - l2) / (l1 + 1e-4))
        planarity = float((l2 - l3) / (l1 + 1e-4))
        verticality = float(abs(v1[2]))
        return linearity, planarity, verticality, z_var_ratio

    def _vectorized_bed_signed_dist(self, xs: np.ndarray, ys: np.ndarray) -> np.ndarray:
        bz = self.bed_zone
        dx_out = np.maximum(np.maximum(bz.x_min - xs, 0.0), xs - bz.x_max)
        dy_out = np.maximum(np.maximum(bz.y_min - ys, 0.0), ys - bz.y_max)
        out_dist = np.hypot(dx_out, dy_out)
        in_dist = np.minimum(
            np.minimum(xs - bz.x_min, bz.x_max - xs),
            np.minimum(ys - bz.y_min, bz.y_max - ys),
        )
        return np.where((dx_out > 0.0) | (dy_out > 0.0), out_dist, -in_dist)

    def extract(
        self, raw_frame: Dict[str, Any]
    ) -> Tuple[Optional[np.ndarray], Dict[str, Any]]:
        """
        Extract a (58,) float32 bed-calibrated feature vector and diagnostic metadata.
        Returns (None, meta) when no target/points are present (EMPTY state).
        """
        frame = normalize_radar_frame(raw_frame, self.bed_zone)
        t_sec = frame["timestamp_ms"] / 1000.0
        targets = frame["targets"]
        point_cloud = frame["point_cloud"]
        primary_target, num_targets = select_primary_target(targets, self.bed_zone)

        if primary_target is None and not point_cloud:
            self._prev_centroid = None
            return None, {
                "num_targets": 0,
                "num_points": 0,
                "primary_target": None,
                "in_bed_zone": False,
                "imu_tilt_deg": frame["imu_tilt_deg"],
                "heartbeat_ok": frame["heartbeat_ok"],
                "ambient_lux": frame["ambient_lux"],
            }

        pts = self._associate_points(point_cloud, primary_target, num_targets) if primary_target else point_cloud
        if not pts:
            c = primary_target["centroid"]
            pts = [{"x": float(c["x"]), "y": float(c["y"]), "z": float(c["z"]), "v": 0.0, "snr": 20.0}]

        xs = np.array([p["x"] for p in pts], dtype=np.float32)
        ys = np.array([p["y"] for p in pts], dtype=np.float32)
        zs = np.array([p["z"] for p in pts], dtype=np.float32)
        vs = np.array([p["v"] for p in pts], dtype=np.float32)
        snrs = np.array([max(p["snr"], 1.0) for p in pts], dtype=np.float32)

        mz = float(self.bed_zone.mattress_height_m)

        if primary_target is not None:
            cx = float(primary_target["centroid"]["x"])
            cy = float(primary_target["centroid"]["y"])
            cz = float(primary_target["centroid"]["z"])
            bbox_max_z = float(primary_target.get("bbox_max_z", float(np.max(zs))))
            vel_dict = primary_target.get("velocity", {})
            vx = float(vel_dict.get("vx", 0.0))
            vy = float(vel_dict.get("vy", 0.0))
            vz = float(vel_dict.get("vz", 0.0))
        else:
            cx, cy, cz = float(np.mean(xs)), float(np.mean(ys)), float(np.mean(zs))
            bbox_max_z = float(np.max(zs))
            vx = vy = vz = 0.0

        # Derive smoothed finite-difference velocity when track velocity is zero/absent
        if vx == 0.0 and vy == 0.0 and vz == 0.0 and self._prev_centroid is not None:
            prev_t, px, py, pz = self._prev_centroid
            dt = t_sec - prev_t
            if 0.02 <= dt <= 1.0:
                vx = float(np.clip((cx - px) / dt, -4.0, 4.0))
                vy = float(np.clip((cy - py) / dt, -4.0, 4.0))
                vz = float(np.clip((cz - pz) / dt, -5.0, 5.0))
        self._prev_centroid = (t_sec, cx, cy, cz)

        z_p90, z_p75, z_p50, z_p25, z_p10 = [
            float(v) for v in np.percentile(zs, [90, 75, 50, 25, 10])
        ]
        rel_cz = cz - mz
        rel_bbox_max_z = bbox_max_z - mz
        rel_z_p90 = z_p90 - mz
        rel_z_p75 = z_p75 - mz
        rel_z_p50 = z_p50 - mz
        rel_z_p25 = z_p25 - mz
        rel_z_p10 = z_p10 - mz

        z_spread = z_p90 - z_p10
        z_std = float(np.std(zs))
        x_spread = float(np.percentile(xs, 90) - np.percentile(xs, 10)) if len(xs) > 1 else 0.0
        y_spread = float(np.percentile(ys, 90) - np.percentile(ys, 10)) if len(ys) > 1 else 0.0
        xy_spread = float(np.hypot(x_spread, y_spread))
        aspect_ratio_z_xy = float(z_spread / (xy_spread + 0.15))

        snr_weighted_z = float(np.sum(zs * snrs) / max(float(np.sum(snrs)), 1e-6))
        rel_snr_weighted_z = snr_weighted_z - mz
        snr_mean = float(np.mean(snrs))
        snr_max = float(np.max(snrs))

        v_radial_mean = float(np.mean(vs))
        v_radial_p90 = float(np.percentile(np.abs(vs), 90))
        v_radial_std = float(np.std(vs))
        v_horiz = float(np.hypot(vx, vy))
        speed_now = max(float(np.sqrt(vx * vx + vy * vy + vz * vz)), v_radial_p90)

        # Reset temporal buffers on backward seek or long recording gap
        if self._history and (t_sec < self._history[-1].t_sec or (t_sec - self._history[-1].t_sec) > 3.0):
            self._history.clear()
            self._point_buffer.clear()

        # Multi-frame 0.85s 3D point-cloud accumulation
        xyz_now = np.column_stack([xs, ys, zs])
        self._point_buffer.append((t_sec, xyz_now))
        while self._point_buffer and (t_sec - self._point_buffer[0][0]) > self.cloud_accum_sec:
            self._point_buffer.popleft()

        acc_xyz = (
            np.vstack([entry[1] for entry in self._point_buffer])
            if len(self._point_buffer) > 1
            else xyz_now
        )
        acc_xs = acc_xyz[:, 0]
        acc_ys = acc_xyz[:, 1]
        acc_zs = acc_xyz[:, 2]
        acc_rel_zs = acc_zs - mz
        acc_num_points = float(acc_xyz.shape[0])
        acc_z_p90, acc_z_p50, acc_z_p10 = [float(v) for v in np.percentile(acc_zs, [90, 50, 10])]
        rel_acc_z_p90 = acc_z_p90 - mz
        rel_acc_z_p50 = acc_z_p50 - mz
        rel_acc_z_p10 = acc_z_p10 - mz
        acc_z_spread = acc_z_p90 - acc_z_p10
        acc_x_sp = float(np.percentile(acc_xs, 90) - np.percentile(acc_xs, 10)) if acc_xyz.shape[0] > 1 else 0.0
        acc_y_sp = float(np.percentile(acc_ys, 90) - np.percentile(acc_ys, 10)) if acc_xyz.shape[0] > 1 else 0.0
        acc_xy_spread = float(np.hypot(acc_x_sp, acc_y_sp))
        acc_aspect_ratio = float(acc_z_spread / (acc_xy_spread + 0.15))
        rel_acc_frac_below_mattress = float(np.mean(acc_rel_zs < -0.08))
        rel_acc_frac_bed_band = float(np.mean((acc_rel_zs >= -0.08) & (acc_rel_zs <= 0.38)))
        rel_acc_frac_standing_band = float(np.mean(acc_rel_zs > 0.72))
        pca_lin, pca_plan, pca_vert, pca_z_var = self._compute_pca_3d(acc_xyz)

        # Calibrated Bed-Zone spatial features
        in_bed = self.bed_zone.contains(cx, cy)
        bed_dist = float(self.bed_zone.signed_distance(cx, cy))
        abs_bed_edge_dist = abs(bed_dist)
        pts_bed_d = self._vectorized_bed_signed_dist(acc_xs, acc_ys)
        frac_pts_in_bed = float(np.mean(pts_bed_d <= 0.0))
        frac_pts_near_edge = float(np.mean(np.abs(pts_bed_d) <= 0.25))
        frac_pts_dangling_legs = float(np.mean((pts_bed_d > 0.0) & (acc_rel_zs <= 0.08)))

        # Sliding kinematic history (up to 3.2s)
        self._history.append(
            _HistoryEntry(
                t_sec=t_sec,
                cx=cx,
                cy=cy,
                rel_z_p90=rel_z_p90,
                rel_z_p50=rel_z_p50,
                bed_dist=bed_dist,
                vz=vz,
                speed=speed_now,
                v_radial_p90=v_radial_p90,
                npts=float(len(pts)),
            )
        )
        while self._history and (t_sec - self._history[0].t_sec) > self.window_sec:
            self._history.popleft()

        recent_05s = [e for e in self._history if (t_sec - e.t_sec) <= 0.55] or [self._history[-1]]
        recent_1s = [e for e in self._history if (t_sec - e.t_sec) <= 1.05] or [self._history[-1]]
        recent_15s = [e for e in self._history if (t_sec - e.t_sec) <= 1.60] or [self._history[0]]
        recent_2s = [e for e in self._history if (t_sec - e.t_sec) <= 2.10] or [self._history[0]]
        recent_3s = list(self._history)

        bed_dist_delta_15s = bed_dist - recent_15s[0].bed_dist
        bed_dist_delta_3s = bed_dist - recent_3s[0].bed_dist

        rel_z_p90_mean_1s = float(np.mean([e.rel_z_p90 for e in recent_1s]))
        rel_z_p50_mean_1s = float(np.mean([e.rel_z_p50 for e in recent_1s]))
        rel_z_p90_mean_3s = float(np.mean([e.rel_z_p90 for e in recent_3s]))
        z_p90_std_2s = float(np.std([e.rel_z_p90 for e in recent_2s]))
        delta_z_05s = rel_z_p90 - recent_05s[0].rel_z_p90
        delta_z_15s = rel_z_p90 - recent_15s[0].rel_z_p90
        delta_z_3s = rel_z_p90 - recent_3s[0].rel_z_p90
        delta_xy_1s = float(np.hypot(cx - recent_1s[0].cx, cy - recent_1s[0].cy))
        delta_xy_3s = float(np.hypot(cx - recent_3s[0].cx, cy - recent_3s[0].cy))
        min_vz_1s = float(np.min([e.vz for e in recent_1s]))
        max_vz_1s = float(np.max([e.vz for e in recent_1s]))
        rel_min_z_p90_2s = float(np.min([e.rel_z_p90 for e in recent_2s]))
        rel_max_z_p90_2s = float(np.max([e.rel_z_p90 for e in recent_2s]))
        max_speed_1s = float(np.max([e.speed for e in recent_1s]))
        v_radial_p90_mean_1s = float(np.mean([e.v_radial_p90 for e in recent_1s]))
        npts_mean_1s = float(np.mean([e.npts for e in recent_1s]))

        feat = np.array(
            [
                float(len(pts)),
                rel_cz,
                rel_bbox_max_z,
                rel_z_p90,
                rel_z_p75,
                rel_z_p50,
                rel_z_p25,
                rel_z_p10,
                z_spread,
                z_std,
                xy_spread,
                aspect_ratio_z_xy,
                rel_snr_weighted_z,
                snr_mean,
                snr_max,
                v_radial_mean,
                v_radial_p90,
                v_radial_std,
                vz,
                v_horiz,
                acc_num_points,
                rel_acc_z_p90,
                rel_acc_z_p50,
                rel_acc_z_p10,
                acc_z_spread,
                acc_xy_spread,
                acc_aspect_ratio,
                rel_acc_frac_below_mattress,
                rel_acc_frac_bed_band,
                rel_acc_frac_standing_band,
                pca_lin,
                pca_plan,
                pca_vert,
                pca_z_var,
                1.0 if in_bed else 0.0,
                bed_dist,
                abs_bed_edge_dist,
                frac_pts_in_bed,
                frac_pts_near_edge,
                frac_pts_dangling_legs,
                bed_dist_delta_15s,
                bed_dist_delta_3s,
                rel_z_p90_mean_1s,
                rel_z_p50_mean_1s,
                rel_z_p90_mean_3s,
                z_p90_std_2s,
                delta_z_05s,
                delta_z_15s,
                delta_z_3s,
                delta_xy_1s,
                delta_xy_3s,
                min_vz_1s,
                max_vz_1s,
                rel_min_z_p90_2s,
                rel_max_z_p90_2s,
                max_speed_1s,
                v_radial_p90_mean_1s,
                npts_mean_1s,
            ],
            dtype=np.float32,
        )

        meta = {
            "num_targets": num_targets,
            "num_points": len(pts),
            "primary_target": primary_target,
            "in_bed_zone": bool(in_bed),
            "bed_edge_signed_dist": round(bed_dist, 3),
            "z_p90": round(z_p90, 3),
            "acc_z_p90": round(acc_z_p90, 3),
            "bbox_max_z": round(bbox_max_z, 3),
            "pca_verticality": round(pca_vert, 3),
            "vz": round(vz, 3),
            "delta_z_05s": round(delta_z_05s, 3),
            "max_vz_1s": round(max_vz_1s, 3),
            "v_radial_p90": round(v_radial_p90, 3),
            "imu_tilt_deg": frame["imu_tilt_deg"],
            "heartbeat_ok": frame["heartbeat_ok"],
            "ambient_lux": frame["ambient_lux"],
        }
        return feat, meta
