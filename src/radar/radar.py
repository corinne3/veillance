"""
Camera-to-60 GHz Radar Emulator & Edge CLI Runner.

Converts smartphone camera frames (inside the 3D-printed sensor box via Iriun Webcam)
into anonymous, floor-referenced Section 5A 3D radar point clouds at 8 Hz, then
immediately discards the raw optical frame (Privacy by Design).

Supports:
  - Live mode with 2-person tracking (caregiver inhibition), phone rotation (--rotate),
    calibration preview (--preview), and simulated IMU bump hotkey ('t').
  - Recording mode (--record file.jsonl [--label POSTURE]) for stage backup & room calibration.
  - Replay mode (--replay scenarios/03_nocturnal_pre_exit.jsonl) for deterministic stage safety net.
  - Optional live push to the Edge FastAPI server (--server http://127.0.0.1:8000).
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np

from src.common.config import BedZone, PatientProfile, RoomConfig, normalize_radar_frame
from src.ml.inference import RadarPostureClassifier
from src.orchestrator.engine import ClinicalOrchestrator

WIN_NAME = "60GHz Radar Emulator HUD (q: quit | t: toggle IMU tilt | r: reset)"

JOINT_SNR = {
    0: 24.0,               # Head
    11: 28.5, 12: 28.5,    # Shoulders
    13: 20.0, 14: 20.0,    # Elbows
    15: 17.5, 16: 17.5,    # Wrists
    23: 30.0, 24: 30.0,    # Hips
    25: 22.5, 26: 22.5,    # Knees
    27: 18.0, 28: 18.0,    # Ankles
}
TORSO_PAIRS = [(11, 12), (23, 24), (11, 23), (12, 24)]
TORSO_IDX = [11, 12, 23, 24]


class _PoseTrackState:
    """Per-person EMA smoothing state for stable 3D positions & Doppler velocity."""

    def __init__(self) -> None:
        self.hip_smooth: Optional[np.ndarray] = None
        self.pos_smooth: Optional[np.ndarray] = None
        self.vel_smooth: Optional[np.ndarray] = None

    def reset(self) -> None:
        self.hip_smooth = None
        self.pos_smooth = None
        self.vel_smooth = None


def estimate_hip_cam(img_pts, world: np.ndarray, w: int, h: int, f_px: float) -> Optional[np.ndarray]:
    depths = []
    for i, j in TORSO_PAIRS:
        if img_pts[i].visibility < 0.45 or img_pts[j].visibility < 0.45:
            continue
        d_px = np.hypot((img_pts[i].x - img_pts[j].x) * w, (img_pts[i].y - img_pts[j].y) * h)
        d_w = np.hypot(world[i, 0] - world[j, 0], world[i, 1] - world[j, 1])
        if d_px > 18.0 and d_w > 0.10:
            depths.append(f_px * d_w / d_px)
    if not depths:
        return None
    y_cam = float(np.clip(np.median(depths), 0.6, 5.0))
    hip_u = 0.5 * (img_pts[23].x + img_pts[24].x) * w
    hip_v = 0.5 * (img_pts[23].y + img_pts[24].y) * h
    return np.array(
        [((hip_u - w / 2.0) / f_px) * y_cam, y_cam, -((hip_v - h / 2.0) / f_px) * y_cam],
        dtype=np.float32,
    )


def to_room_frame(pts_cam: np.ndarray, sensor_height_m: float, sensor_pitch_deg: float) -> np.ndarray:
    th = np.deg2rad(sensor_pitch_deg)
    c, s = np.cos(th), np.sin(th)
    return np.column_stack(
        [
            pts_cam[:, 0],
            pts_cam[:, 1] * c + pts_cam[:, 2] * s,
            sensor_height_m - pts_cam[:, 1] * s + pts_cam[:, 2] * c,
        ]
    )


def rotate_frame(frame, rotate_deg: int):
    import cv2

    deg = rotate_deg % 360
    if deg == 90:
        return cv2.rotate(frame, cv2.ROTATE_90_CLOCKWISE)
    if deg == 180:
        return cv2.rotate(frame, cv2.ROTATE_180)
    if deg == 270:
        return cv2.rotate(frame, cv2.ROTATE_90_COUNTERCLOCKWISE)
    return frame


def push_to_server(server_url: str, payload: Dict[str, Any]) -> None:
    """Non-blocking-ish short-timeout HTTP POST to the Edge FastAPI server."""
    url = server_url.rstrip("/") + "/api/radar/frame"
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=0.25):
            pass
    except Exception:
        # Never stall real-time 8 Hz radar loop if dashboard server is momentarily down
        pass


def print_status_line(frame_id: int, snapshot_dict: Dict[str, Any], perception_dict: Dict[str, Any]) -> None:
    m = perception_dict.get("metrics", {})
    z_p90 = m.get("z_p90", 0.0) or 0.0
    bed_d = m.get("bed_edge_signed_dist", 0.0) or 0.0
    alert_tag = ""
    if snapshot_dict["emitted_events"]:
        evts = ", ".join(f"{e['event']}({e['priority']})" for e in snapshot_dict["emitted_events"])
        alert_tag = f"  >>> EVENT: {evts}"
    print(
        f"f={frame_id:4d} | state={snapshot_dict['confirmed_state']:14s} "
        f"(raw={snapshot_dict['raw_state']:14s} p={snapshot_dict['confidence']:.2f}) | "
        f"tgts={snapshot_dict['num_targets']} cg={int(snapshot_dict['caregiver_present'])} | "
        f"z90={z_p90:.2f}m dBed={bed_d:+.2f}m | LED={snapshot_dict['led_state']:10s} "
        f"MIC={'ON' if snapshot_dict['mic_active'] else 'OFF'}{alert_tag}"
    )


def run_replay(
    replay_path: Path,
    cfg: RoomConfig,
    classifier: RadarPostureClassifier,
    orchestrator: ClinicalOrchestrator,
    speed: float = 1.0,
    server_url: Optional[str] = None,
) -> None:
    if not replay_path.exists():
        raise FileNotFoundError(f"Replay JSONL not found: {replay_path}")

    classifier.reset()
    orchestrator.reset()
    print(f"[replay] Replaying {replay_path} at {speed:.2f}x speed (Ctrl+C to stop)...")

    prev_ts_ms: Optional[int] = None
    try:
        with replay_path.open("r", encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                raw = json.loads(line)
                frame = normalize_radar_frame(raw, cfg.bed_zone)
                ts_ms = frame["timestamp_ms"]
                if prev_ts_ms is not None and speed > 0:
                    dt_s = max(0.0, (ts_ms - prev_ts_ms) / 1000.0)
                    if 0.0 < dt_s < 5.0:
                        time.sleep(dt_s / speed)
                prev_ts_ms = ts_ms

                perc = classifier.predict_frame(frame)
                snap = orchestrator.step(perc, ts_ms)
                print_status_line(frame["frame_id"], snap.to_dict(), perc.to_dict())

                if server_url:
                    push_to_server(server_url, frame)
    except KeyboardInterrupt:
        print("\n[replay] Stopped.")

    print(f"\n[replay] Completed. Total nursing-station events emitted: {len(orchestrator.event_log)}")
    for idx, evt in enumerate(orchestrator.event_log, 1):
        print(f"  {idx}. {json.dumps(evt)}")


def run_live(
    cfg: RoomConfig,
    classifier: RadarPostureClassifier,
    orchestrator: ClinicalOrchestrator,
    record_path: Optional[Path] = None,
    record_label: Optional[str] = None,
    preview: bool = True,
    server_url: Optional[str] = None,
) -> None:
    import cv2
    import mediapipe as mp
    from huggingface_hub import hf_hub_download

    model_path = hf_hub_download(
        repo_id="litert-community/MediaPipe-PoseLandmarker-Full",
        filename="pose_landmarker_full.task",
    )
    options = mp.tasks.vision.PoseLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=model_path),
        running_mode=mp.tasks.vision.RunningMode.VIDEO,
        num_poses=2,  # Track up to 2 people (patient + caregiver inhibition)
    )

    backend = cv2.CAP_DSHOW if sys.platform.startswith("win") else cv2.CAP_ANY
    cap = cv2.VideoCapture(cfg.camera_index, backend)
    if not cap.isOpened():
        raise RuntimeError(
            f"Could not open camera index {cfg.camera_index}. "
            "Check Iriun Webcam connection or pass --camera 0/1/2."
        )

    record_fh = None
    if record_path is not None:
        record_path.parent.mkdir(parents=True, exist_ok=True)
        record_fh = record_path.open("a", encoding="utf-8")
        print(f"[live] Recording 8 Hz radar frames to {record_path} (label={record_label or 'unlabeled'})")

    sensor_origin = np.array([0.0, 0.0, cfg.sensor_height_m], dtype=np.float32)
    tracks: List[_PoseTrackState] = [_PoseTrackState(), _PoseTrackState()]
    prev_t = start_t = time.perf_counter()
    last_emit_t = 0.0
    last_ts_ms = -1
    frame_id = 0
    simulated_tilt_deg = 0.3
    last_hud_lines: List[str] = ["Initializing 60 GHz radar emulator..."]

    print(
        f"[live] Running 60 GHz emulator on camera={cfg.camera_index} "
        f"(rotate={cfg.rotate_deg} deg, h={cfg.sensor_height_m}m, pitch={cfg.sensor_pitch_deg} deg, "
        f"privacy_headless={not preview})"
    )

    try:
        with mp.tasks.vision.PoseLandmarker.create_from_options(options) as landmarker:
            while cap.isOpened():
                ret, frame = cap.read()
                if not ret:
                    break

                if cfg.rotate_deg % 360 != 0:
                    frame = rotate_frame(frame, cfg.rotate_deg)

                now = time.perf_counter()
                dt = max(now - prev_t, 1e-3)
                prev_t = now
                ts_ms = max(last_ts_ms + 1, int((now - start_t) * 1000))
                last_ts_ms = ts_ms

                h, w = frame.shape[:2]
                f_px = (w / 2.0) / np.tan(np.deg2rad(cfg.fov_h_deg / 2.0))
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                res = landmarker.detect_for_video(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb), ts_ms)

                # Privacy by Design: drop RGB reference immediately unless local calibration preview is requested
                del rgb
                if not preview:
                    del frame
                    frame = None

                n_detected = min(len(res.pose_world_landmarks), len(res.pose_landmarks), 2)
                active_img_pts: List[Any] = []
                for p_idx in range(2):
                    if p_idx < n_detected:
                        img_pts = res.pose_landmarks[p_idx]
                        world = np.array([[p.x, p.y, p.z] for p in res.pose_world_landmarks[p_idx]], dtype=np.float32)
                        hip_raw = estimate_hip_cam(img_pts, world, w, h, f_px)
                        if hip_raw is not None:
                            tr = tracks[p_idx]
                            tr.hip_smooth = hip_raw if tr.hip_smooth is None else 0.25 * hip_raw + 0.75 * tr.hip_smooth
                            joints_cam = np.column_stack(
                                [
                                    tr.hip_smooth[0] + world[:, 0],
                                    tr.hip_smooth[1] + world[:, 2],
                                    tr.hip_smooth[2] - world[:, 1],
                                ]
                            )
                            joints_room = to_room_frame(joints_cam, cfg.sensor_height_m, cfg.sensor_pitch_deg)
                            if tr.pos_smooth is None:
                                tr.pos_smooth = joints_room.copy()
                                tr.vel_smooth = np.zeros_like(joints_room)
                            else:
                                prev_pos = tr.pos_smooth.copy()
                                tr.pos_smooth = 0.30 * joints_room + 0.70 * tr.pos_smooth
                                tr.vel_smooth = 0.25 * ((tr.pos_smooth - prev_pos) / dt) + 0.75 * tr.vel_smooth
                            active_img_pts.append((p_idx, img_pts))
                        else:
                            tracks[p_idx].reset()
                    else:
                        tracks[p_idx].reset()

                if (now - last_emit_t) >= (1.0 / cfg.target_hz):
                    last_emit_t = now
                    point_cloud: List[Dict[str, float]] = []
                    targets: List[Dict[str, Any]] = []

                    for p_idx, img_pts in active_img_pts:
                        tr = tracks[p_idx]
                        if tr.pos_smooth is None or tr.vel_smooth is None:
                            continue
                        person_pts: List[Dict[str, float]] = []
                        person_vels: List[np.ndarray] = []

                        for idx, snr in JOINT_SNR.items():
                            if img_pts[idx].visibility < 0.50:
                                continue
                            p = tr.pos_smooth[idx]
                            v3 = tr.vel_smooth[idx]
                            rel = p - sensor_origin
                            r = max(float(np.linalg.norm(rel)), 1e-4)
                            vr = float(np.dot(v3, rel) / r)
                            person_pts.append(
                                {
                                    "x": round(float(p[0]), 3),
                                    "y": round(float(p[1]), 3),
                                    "z": round(float(np.clip(p[2], 0.05, 2.40)), 3),
                                    "v": round(vr, 3),
                                    "snr": snr,
                                }
                            )
                            person_vels.append(v3)

                        if min(img_pts[i].visibility for i in TORSO_IDX) >= 0.50:
                            tp = tr.pos_smooth[TORSO_IDX].mean(axis=0)
                            tv = tr.vel_smooth[TORSO_IDX].mean(axis=0)
                            rel = tp - sensor_origin
                            r = max(float(np.linalg.norm(rel)), 1e-4)
                            person_pts.append(
                                {
                                    "x": round(float(tp[0]), 3),
                                    "y": round(float(tp[1]), 3),
                                    "z": round(float(np.clip(tp[2], 0.05, 2.40)), 3),
                                    "v": round(float(np.dot(tv, rel) / r), 3),
                                    "snr": 32.0,
                                }
                            )
                            person_vels.append(tv)

                        if person_pts:
                            xs = [pt["x"] for pt in person_pts]
                            ys = [pt["y"] for pt in person_pts]
                            zs = [pt["z"] for pt in person_pts]
                            cx, cy, cz = float(np.mean(xs)), float(np.mean(ys)), float(np.mean(zs))
                            mean_v = np.mean(person_vels, axis=0)
                            targets.append(
                                {
                                    "track_id": p_idx + 1,
                                    "centroid": {"x": round(cx, 3), "y": round(cy, 3), "z": round(cz, 3)},
                                    "velocity": {
                                        "vx": round(float(mean_v[0]), 3),
                                        "vy": round(float(mean_v[1]), 3),
                                        "vz": round(float(mean_v[2]), 3),
                                    },
                                    "bbox_max_z": round(max(zs), 3),
                                    "in_bed_zone": cfg.bed_zone.contains(cx, cy),
                                    "num_points": len(person_pts),
                                }
                            )
                            point_cloud.extend(person_pts)

                    wall_ts_ms = int(time.time() * 1000)
                    payload: Dict[str, Any] = {
                        "device_id": cfg.device_id,
                        "timestamp_ms": wall_ts_ms,
                        "frame_id": frame_id,
                        "heartbeat_ok": True,
                        "imu_tilt_deg": simulated_tilt_deg,
                        "targets": targets,
                        "point_cloud": point_cloud,
                    }
                    if record_label:
                        payload["label"] = record_label.upper()

                    if record_fh is not None:
                        record_fh.write(json.dumps(payload) + "\n")
                        record_fh.flush()

                    perc = classifier.predict_frame(payload)
                    snap = orchestrator.step(perc, wall_ts_ms)
                    snap_d = snap.to_dict()
                    perc_d = perc.to_dict()
                    print_status_line(frame_id, snap_d, perc_d)

                    if server_url:
                        push_to_server(server_url, payload)

                    m = perc_d.get("metrics", {})
                    last_hud_lines = [
                        f"STATE: {snap.confirmed_state} (raw={snap.raw_state} {snap.confidence*100:.0f}%)",
                        f"Targets: {snap.num_targets} | Caregiver inhibit: {snap.caregiver_present}",
                        f"z90={m.get('z_p90', 0):.2f}m | dBed={m.get('bed_edge_signed_dist', 0):+.2f}m | IMU={simulated_tilt_deg:.1f}deg",
                        f"LED={snap.led_state} | MIC={'ON' if snap.mic_active else 'OFF'} | AudioRetained=0B",
                    ]
                    if snap.active_alert:
                        last_hud_lines.append(f"ALERT: {snap.active_alert['event']} [{snap.active_alert['priority']}]")

                    frame_id += 1

                if preview and frame is not None:
                    # Draw clean calibration overlay (never saved)
                    y_off = 28
                    for line_txt in last_hud_lines:
                        color = (0, 60, 255) if line_txt.startswith("ALERT:") else (0, 255, 140)
                        cv2.putText(frame, line_txt, (14, y_off), cv2.FONT_HERSHEY_SIMPLEX, 0.62, (0, 0, 0), 3)
                        cv2.putText(frame, line_txt, (14, y_off), cv2.FONT_HERSHEY_SIMPLEX, 0.62, color, 2)
                        y_off += 26
                    cv2.imshow(WIN_NAME, frame)
                    key = cv2.waitKey(1) & 0xFF
                    if key == ord("q") or cv2.getWindowProperty(WIN_NAME, cv2.WND_PROP_VISIBLE) < 1:
                        break
                    if key == ord("t"):
                        simulated_tilt_deg = 14.5 if simulated_tilt_deg < 5.0 else 0.3
                        print(f"[live] Simulated IMU tilt toggled -> {simulated_tilt_deg:.1f} deg")
                    if key == ord("r"):
                        classifier.reset()
                        orchestrator.reset()
                        simulated_tilt_deg = 0.3
                        print("[live] Classifier & Orchestrator reset.")
    except KeyboardInterrupt:
        print("\n[live] Stopped.")
    finally:
        cap.release()
        if preview:
            cv2.destroyAllWindows()
        if record_fh is not None:
            record_fh.close()


def build_arg_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Camera-to-60 GHz Radar Emulator & Edge Runner")
    p.add_argument("--config", type=Path, default=None, help="Path to room_config.json")
    p.add_argument("--camera", type=int, default=None, help="OpenCV camera index (overrides config)")
    p.add_argument("--height", type=float, default=None, help="Sensor height from floor in meters")
    p.add_argument("--pitch", type=float, default=None, help="Downward sensor tilt in degrees")
    p.add_argument("--rotate", type=int, choices=[0, 90, 180, 270], default=None, help="Rotate phone feed (for 3D-printed box)")
    p.add_argument("--hz", type=float, default=None, help="Target radar frame rate (5-10 Hz)")
    p.add_argument("--risk", type=int, choices=[1, 2, 3], default=None, help="Patient risk level (1-3)")
    p.add_argument("--lang", choices=["en", "fr"], default=None, help="Vocal script language")
    p.add_argument("--day", action="store_true", help="Simulate daytime instead of nocturnal window")
    p.add_argument("--headless", action="store_true", help="Strict privacy mode: no OpenCV preview window")
    p.add_argument("--record", type=Path, default=None, help="Save emitted Section 5A frames to JSONL")
    p.add_argument("--label", type=str, default=None, help="Optional posture label when recording calibration clips")
    p.add_argument("--replay", type=Path, default=None, help="Replay a recorded or scenario JSONL file instead of camera")
    p.add_argument("--speed", type=float, default=1.0, help="Replay speed multiplier (e.g. 2.0 for 2x)")
    p.add_argument("--server", type=str, default=None, help="Optional Edge FastAPI server URL (e.g. http://127.0.0.1:8000)")
    return p


def main() -> None:
    args = build_arg_parser().parse_args()
    cfg = RoomConfig.load(args.config)
    if args.camera is not None:
        cfg.camera_index = args.camera
    if args.height is not None:
        cfg.sensor_height_m = args.height
    if args.pitch is not None:
        cfg.sensor_pitch_deg = args.pitch
    if args.rotate is not None:
        cfg.rotate_deg = args.rotate
    if args.hz is not None:
        cfg.target_hz = args.hz

    profile = PatientProfile(
        bed_id=cfg.default_profile.bed_id,
        risk_level=args.risk if args.risk is not None else cfg.default_profile.risk_level,
        night_window=cfg.default_profile.night_window,
        lang=args.lang if args.lang is not None else cfg.default_profile.lang,
    )

    classifier = RadarPostureClassifier(bed_zone=cfg.bed_zone)
    orchestrator = ClinicalOrchestrator(profile=profile, force_night_mode=(not args.day))

    if args.replay is not None:
        run_replay(
            replay_path=args.replay,
            cfg=cfg,
            classifier=classifier,
            orchestrator=orchestrator,
            speed=args.speed,
            server_url=args.server,
        )
    else:
        run_live(
            cfg=cfg,
            classifier=classifier,
            orchestrator=orchestrator,
            record_path=args.record,
            record_label=args.label,
            preview=not args.headless,
            server_url=args.server,
        )


if __name__ == "__main__":
    main()
