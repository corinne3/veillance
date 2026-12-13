"""
Raspberry Pi 100% Edge API Server (FastAPI + WebSocket).

Runs locally on the device (or demo laptop) with zero cloud / zero Wi-Fi dependencies:
  - Loads & scores all 30 patients (P001-P030) from `Hackathon_Chutes_30_patients.xlsx`.
  - Ingests live 8-10 Hz Section 6A frames (`ambient_lux`, `imu_tilt_deg`, `point_cloud`, `targets`).
  - Runs Tier 1 (Real TI IWR6843 mm-ADL TinyML < 2 MB) + Tier 2 (Deterministic Clinical Brain).
  - Streams live 3D point clouds, posture state, Device Front Screen state, and Section 6C
    nursing-station alerts to the Split-Screen Dashboard via WS /ws/stream.
"""

from __future__ import annotations

import asyncio
import json
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, RedirectResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from src.api.report import render_clinical_report_html, render_html_to_pdf_bytes
from src.common.config import PROJECT_ROOT, PatientProfile, RoomConfig, normalize_radar_frame
from src.ml.inference import RadarPostureClassifier
from src.orchestrator.engine import ClinicalOrchestrator
from src.patients.scoring import (
    PatientRecord,
    compute_hendrich2_from_items,
    derive_risk_level,
    load_patients_xlsx,
)

SCENARIOS_DIR = PROJECT_ROOT / "scenarios"
STATIC_DIR = Path(__file__).resolve().parent / "static"
STATIC_INDEX = STATIC_DIR / "index.html"


class ProfileUpdateRequest(BaseModel):
    bed_id: str = Field(default="LIT-17")
    patient_ref: str = Field(default="P017")
    risk_score: int = Field(default=87, ge=0, le=100)
    risk_level: int = Field(default=3, ge=1, le=3)
    night_window: str = Field(default="22:00-06:00")
    lang: str = Field(default="fr")
    civility: Optional[str] = Field(default=None)
    flags: Optional[Dict[str, Any]] = Field(default=None)
    force_night_mode: Optional[bool] = Field(default=None)


class PatientSelectRequest(BaseModel):
    lang: str = Field(default="fr")
    civility: Optional[str] = Field(default=None)


class PatientConfigUpdateRequest(BaseModel):
    flags: Dict[str, Any] = Field(default_factory=dict)
    hendrich2_items: Optional[Dict[str, Any]] = Field(default=None)
    lang: Optional[str] = Field(default=None)
    civility: Optional[str] = Field(default=None)
    select: bool = Field(default=True)


class LuxUpdateRequest(BaseModel):
    ambient_lux: float = Field(ge=0.0, le=500.0)


class PauseCareRequest(BaseModel):
    duration_sec: float = Field(default=600.0, ge=10.0, le=3600.0)


class VoiceTriageRequest(BaseModel):
    conscious: bool
    pain_reported: Optional[str] = None
    priority: Optional[str] = None


class ImuTiltRequest(BaseModel):
    tilt_deg: float = Field(default=14.5)
    heartbeat_ok: bool = Field(default=True)


class EdgeRuntime:
    """In-memory edge pipeline state (zero raw data persistence, OverlayFS ready)."""

    def __init__(self) -> None:
        self.cfg = RoomConfig.load()
        self.patients: List[PatientRecord] = load_patients_xlsx()
        self.patients_by_ref: Dict[str, PatientRecord] = {p.patient_ref: p for p in self.patients}
        self.custom_patient_configs: Dict[str, Dict[str, Any]] = {}

        initial_profile = (
            self.patients_by_ref["P017"].to_ram_profile(lang="fr", civility=None)
            if "P017" in self.patients_by_ref
            else self.cfg.default_profile
        )
        self.classifier = RadarPostureClassifier(bed_zone=self.cfg.bed_zone)
        self.orchestrator = ClinicalOrchestrator(
            profile=initial_profile,
            force_night_mode=None,  # Driven by live BH1750 ambient_lux (< 10 lux = dark)
        )
        self.clients: Set[WebSocket] = set()
        self.latest_packet: Optional[Dict[str, Any]] = None
        self.active_scenario: Optional[str] = None
        self._replay_task: Optional[asyncio.Task] = None
        self._imu_override_deg: Optional[float] = None
        self._heartbeat_override: Optional[bool] = None
        self._lux_override: float = 3.2  # Default nocturnal room (BH1750 luxmeter)

        # Interactive playback / step-by-step presenter state
        self.step_mode: bool = False
        self.paused: bool = False
        self.playback_speed: float = 1.0
        self.step_index: int = 0
        self.step_label: str = ""
        self.step_label_en: str = ""
        self.frame_index: int = 0
        self.total_frames: int = 0
        self._resume_event: asyncio.Event = asyncio.Event()
        self._resume_event.set()

    def available_scenarios(self) -> List[str]:
        if not SCENARIOS_DIR.exists():
            return []
        return sorted(p.stem for p in SCENARIOS_DIR.glob("*.jsonl"))

    def _compute_effective_scoring(self, ref: str) -> tuple[Dict[str, Any], Dict[str, Any], int, int]:
        rec = self.patients_by_ref[ref]
        override = self.custom_patient_configs.get(ref) or {}
        merged_flags = dict(rec.flags)
        if override.get("flags"):
            merged_flags.update(override["flags"])

        h2_items = dict(rec.hendrich2["items"])
        if override.get("hendrich2_items"):
            h2_items.update(override["hendrich2_items"])
        hendrich2 = compute_hendrich2_from_items(h2_items)
        risk_score = int(hendrich2["score"])
        risk_level = derive_risk_level(hendrich2, merged_flags, has_fall_history=rec.has_fall_history)
        return merged_flags, hendrich2, risk_score, risk_level

    def build_ram_profile(
        self,
        ref: str,
        lang: Optional[str] = None,
        civility: Optional[str] = None,
    ) -> PatientProfile:
        rec = self.patients_by_ref[ref]
        override = self.custom_patient_configs.get(ref) or {}
        merged_flags, _, risk_score, risk_level = self._compute_effective_scoring(ref)
        eff_lang = lang if lang is not None else override.get("lang", self.orchestrator.profile.lang)
        eff_civ = civility if civility is not None else override.get("civility", self.orchestrator.profile.civility)
        return PatientProfile(
            bed_id=rec.bed_id,
            patient_ref=rec.patient_ref,
            risk_score=risk_score,
            risk_level=risk_level,
            night_window="22:00-06:00",
            lang=eff_lang,
            civility=eff_civ,
            flags=merged_flags,
        )

    def build_patient_dict(self, ref: str) -> Optional[Dict[str, Any]]:
        rec = self.patients_by_ref.get(ref)
        if rec is None:
            return None
        d = rec.to_dashboard_dict()
        override = self.custom_patient_configs.get(ref)
        if override:
            merged_flags, hendrich2, risk_score, risk_level = self._compute_effective_scoring(ref)
            d["flags"] = merged_flags
            d["hendrich2"] = hendrich2
            d["risk_score"] = risk_score
            d["risk_level"] = risk_level
            d["is_customized"] = True
            d["profile"] = self.build_ram_profile(ref).to_dict()
        else:
            d["is_customized"] = False
        return d

    def active_patient_meta(self) -> Optional[Dict[str, Any]]:
        return self.build_patient_dict(self.orchestrator.profile.patient_ref)

    async def broadcast(self, message: Dict[str, Any]) -> None:
        if not self.clients:
            return
        dead: List[WebSocket] = []
        payload = json.dumps(message)
        for ws in list(self.clients):
            try:
                await ws.send_text(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    def playback_info(self) -> Dict[str, Any]:
        progress = (
            min(1.0, self.frame_index / max(self.total_frames - 1, 1))
            if self.total_frames > 0
            else 0.0
        )
        return {
            "scenario": self.active_scenario,
            "paused": self.paused,
            "step_mode": self.step_mode,
            "step_index": self.step_index,
            "step_label": self.step_label,
            "step_label_en": self.step_label_en,
            "frame_index": self.frame_index,
            "total_frames": self.total_frames,
            "progress": round(progress, 3),
            "speed": self.playback_speed,
        }

    async def broadcast_playback_state(self) -> None:
        info = self.playback_info()
        if self.latest_packet is not None and self.latest_packet.get("type") == "frame":
            self.latest_packet["playback"] = info
        await self.broadcast({"type": "playback_state", **info})

    async def ingest_frame(self, raw_frame: Dict[str, Any]) -> Dict[str, Any]:
        frame = normalize_radar_frame(raw_frame, self.cfg.bed_zone)
        if self._imu_override_deg is not None:
            frame["imu_tilt_deg"] = self._imu_override_deg
        if self._heartbeat_override is not None:
            frame["heartbeat_ok"] = self._heartbeat_override
        frame["ambient_lux"] = self._lux_override

        ts_ms = frame["timestamp_ms"] or int(time.time() * 1000)
        perc = self.classifier.predict_frame(frame)
        snap = self.orchestrator.step(perc, ts_ms)

        packet = {
            "type": "frame",
            "scenario": self.active_scenario,
            "playback": self.playback_info() if self.active_scenario else None,
            "radar": frame,
            "perception": perc.to_dict(),
            "orchestrator": snap.to_dict(),
            "bed_zone": self.cfg.bed_zone.to_dict(),
            "profile": self.orchestrator.profile.to_dict(),
            "patient": self.active_patient_meta(),
            "event_log": self.orchestrator.event_log[-25:],
        }
        self.latest_packet = packet
        await self.broadcast(packet)
        return packet

    async def stop_replay(self) -> None:
        self.paused = False
        self._resume_event.set()
        if self._replay_task is not None and not self._replay_task.done():
            self._replay_task.cancel()
            try:
                await self._replay_task
            except asyncio.CancelledError:
                pass
        self._replay_task = None
        self.active_scenario = None
        self.step_mode = False
        self.step_index = 0
        self.step_label = ""
        self.step_label_en = ""
        self.frame_index = 0
        self.total_frames = 0

    def reset_state(self) -> None:
        self.classifier.reset()
        self.orchestrator.reset()
        self._imu_override_deg = None
        self._heartbeat_override = None

    @staticmethod
    def _milestone_label(snap: Dict[str, Any], emitted: List[Dict[str, Any]], is_start: bool) -> tuple[str, str]:
        if is_start:
            return ("Situation initiale", "Initial room state")
        if emitted:
            evt = emitted[-1]
            ev_name = evt.get("event", "")
            vt = evt.get("voice_triage") or {}
            if ev_name == "fall_confirmed" and vt.get("conscious") is False:
                return ("Escalade critique (15 s sans réponse)", "Critical escalation (15s no response)")
            if ev_name == "fall_confirmed":
                return ("Chute détectée · Triage vocal 15 s", "Fall detected · 15s voice triage")
            if ev_name == "sit_up_strict_alert":
                return ("Alitement strict · Alerte dès le redressement", "Strict bed rest · Sit-up alert")
            if ev_name == "fast_sit_up_alert":
                return ("Redressement brusque · Frein vocal", "Rapid sit-up · Vocal brake")
            if ev_name == "pre_exit_alert":
                if evt.get("voice_id_triggered") == "VISUAL_ONLY_DEAF":
                    return ("Mode Sourd · Écran haute visibilité", "Deaf Mode · High-contrast screen")
                return ("Tentative de lever · Pré-alerte", "Bed exit attempt · Pre-alert")
            if ev_name == "bed_exit_unassisted":
                return ("Lever sans assistance · Pré-alerte", "Unassisted exit · Pre-alert")
            if ev_name == "distress_agitation_alert":
                return ("Agitation anormale · Vérification", "Abnormal agitation · Distress check")
            if ev_name == "sensor_maintenance_alert":
                return ("Choc boîtier · Maintenance", "Unit impact · Maintenance")
            return ("Alerte clinique", "Clinical alert")
        if snap.get("caregiver_present"):
            if snap.get("confirmed_state") in ("BED_EDGE", "SITTING_IN_BED", "STANDING"):
                return ("Mouvement assisté (0 alerte)", "Assisted movement (0 alerts)")
            return ("Arrivée d'un soignant (alertes inhibées)", "Caregiver entered (alerts inhibited)")
        if snap.get("voice_id") == "LED_GUIDANCE_ONLY":
            return ("Éclairage de guidage doux au sol", "Soft floor guidance lighting")
        if snap.get("kinematic_event") == "AGITATION":
            return ("Agitation détectée (patient autonome · 0 alerte)", "Agitation detected (autonomous · 0 alerts)")
        return ("Nouvelle posture détectée", "New posture detected")

    async def pause_playback(self) -> Dict[str, Any]:
        if self.active_scenario:
            self.paused = True
            self._resume_event.clear()
            await self.broadcast_playback_state()
        return self.playback_info()

    async def resume_playback(self, speed: Optional[float] = None) -> Dict[str, Any]:
        if self.active_scenario:
            if speed is not None and 0.1 <= speed <= 20.0:
                self.playback_speed = float(speed)
            self.step_mode = False
            self.paused = False
            self._resume_event.set()
            await self.broadcast_playback_state()
        return self.playback_info()

    async def next_step(self) -> Dict[str, Any]:
        if self.active_scenario:
            self.step_mode = True
            self.paused = False
            self._resume_event.set()
            await self.broadcast_playback_state()
        return self.playback_info()

    async def start_scenario(self, name: str, speed: float = 1.0, step_mode: bool = False) -> None:
        path = SCENARIOS_DIR / f"{name}.jsonl"
        if not path.exists():
            raise FileNotFoundError(f"Unknown scenario '{name}'")

        await self.stop_replay()
        self.reset_state()
        self.active_scenario = name
        self.step_mode = bool(step_mode)
        self.paused = False
        self.playback_speed = float(speed)
        self.step_index = 0
        self.step_label = "Démarrage..."
        self._resume_event.set()

        raw_frames = [
            json.loads(line.strip())
            for line in path.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]
        self.frame_index = 0
        self.total_frames = len(raw_frames)

        async def _runner() -> None:
            prev_ts_ms: Optional[int] = None
            last_pause_idx = -999
            prev_caregiver = False
            prev_voice_id = "SILENT_NO_ACTION"
            prev_kin: Optional[str] = None
            prev_posture: Optional[str] = None
            posture_changed_idx: Optional[int] = None
            seen_led_guidance = False
            seen_caregiver_move = False

            try:
                for idx, raw in enumerate(raw_frames):
                    if self.paused:
                        await self._resume_event.wait()

                    ts_ms = int(raw.get("timestamp_ms", 0))
                    if prev_ts_ms is not None and self.playback_speed > 0:
                        dt_s = max(0.0, (ts_ms - prev_ts_ms) / 1000.0)
                        if 0.0 < dt_s < 5.0:
                            if self.step_mode:
                                # Smooth visible 3D transitions (~80ms/frame), faster during long 15s mic wait
                                if self.orchestrator._mic_active and (idx - last_pause_idx) > 10:
                                    delay = min(0.03, dt_s / 4.0)
                                else:
                                    delay = min(0.11, dt_s / max(self.playback_speed, 0.75))
                            else:
                                delay = dt_s / self.playback_speed
                            if delay > 0:
                                await asyncio.sleep(delay)
                    prev_ts_ms = ts_ms

                    if self.paused:
                        await self._resume_event.wait()

                    self.frame_index = idx
                    packet = await self.ingest_frame(raw)
                    orch = packet["orchestrator"]
                    emitted = orch.get("emitted_events") or []
                    cur_posture = orch.get("confirmed_state")
                    cur_caregiver = bool(orch.get("caregiver_present"))
                    cur_voice = orch.get("voice_id", "SILENT_NO_ACTION")
                    cur_kin = orch.get("kinematic_event")

                    if cur_posture != prev_posture:
                        posture_changed_idx = idx

                    should_pause = False
                    is_start = False

                    if self.step_mode and idx < len(raw_frames) - 1:
                        frames_since = idx - last_pause_idx
                        if idx == min(2, len(raw_frames) - 1):
                            # Initial resting frame so presenter can introduce the room
                            should_pause = True
                            is_start = True
                        elif emitted:
                            # Always pause immediately on any clinical alert
                            should_pause = True
                        elif cur_caregiver and not prev_caregiver and frames_since >= 4:
                            # Caregiver entered the room
                            should_pause = True
                        elif cur_voice == "LED_GUIDANCE_ONLY" and not seen_led_guidance and frames_since >= 10:
                            seen_led_guidance = True
                            should_pause = True
                        elif (
                            cur_kin == "AGITATION"
                            and prev_kin != "AGITATION"
                            and orch.get("alert_level") == "NONE"
                            and frames_since >= 10
                        ):
                            # Autonomous patient agitation (0 alert)
                            should_pause = True
                        elif (
                            cur_caregiver
                            and not seen_caregiver_move
                            and cur_posture in ("BED_EDGE", "SITTING_IN_BED", "STANDING")
                            and posture_changed_idx is not None
                            and (idx - posture_changed_idx) >= 6
                            and frames_since >= 12
                        ):
                            # Patient moving while caregiver inhibits alerts
                            seen_caregiver_move = True
                            should_pause = True

                    prev_caregiver = cur_caregiver
                    prev_voice_id = cur_voice
                    prev_kin = cur_kin
                    prev_posture = cur_posture

                    if should_pause:
                        last_pause_idx = idx
                        self.step_index += 1
                        self.step_label, self.step_label_en = self._milestone_label(orch, emitted, is_start)
                        self.paused = True
                        self._resume_event.clear()
                        await self.broadcast_playback_state()
                        await self._resume_event.wait()

            except asyncio.CancelledError:
                raise
            finally:
                if self.active_scenario == name:
                    self.active_scenario = None
                    self.paused = False
                    self._resume_event.set()
                    if self.latest_packet is not None and self.latest_packet.get("type") == "frame":
                        self.latest_packet["playback"] = None
                    await self.broadcast(
                        {
                            "type": "scenario_complete",
                            "scenario": name,
                            "step_index": self.step_index,
                        }
                    )

        self._replay_task = asyncio.create_task(_runner())


runtime = EdgeRuntime()

app = FastAPI(
    title="Veillance — 100% Edge Fall Prevention API",
    version="2.0.0",
    description="Raspberry Pi Edge 60 GHz radar TinyML + 30-patient clinical brain + bedside device screen API.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
if STATIC_DIR.is_dir():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")


@app.get("/", response_class=HTMLResponse)
async def get_dashboard() -> HTMLResponse:
    if not STATIC_INDEX.exists():
        raise HTTPException(status_code=404, detail="Dashboard UI not found")
    return HTMLResponse(content=STATIC_INDEX.read_text(encoding="utf-8"))


@app.get("/api/report", response_class=HTMLResponse)
async def get_clinical_report_html(lang: str = "fr", autoprint: bool = False) -> HTMLResponse:
    """Render an authentic A4 French/English HAS · C.D.A.R. · Hendrich II nursing handoff sheet."""
    patient = runtime.active_patient_meta() or {}
    profile = runtime.orchestrator.profile.to_dict()
    html_doc = render_clinical_report_html(
        patient=patient,
        profile=profile,
        events=list(runtime.orchestrator.event_log),
        device_id=runtime.cfg.device_id,
        ambient_lux=runtime._lux_override,
        lang=lang,
        autoprint=autoprint,
    )
    return HTMLResponse(content=html_doc)


@app.get("/api/report/pdf")
async def get_clinical_report_pdf(lang: str = "fr") -> Response:
    """Generate and download a real A4 PDF clinical handoff report (100% offline)."""
    patient = runtime.active_patient_meta() or {}
    profile = runtime.orchestrator.profile.to_dict()
    html_doc = render_clinical_report_html(
        patient=patient,
        profile=profile,
        events=list(runtime.orchestrator.event_log),
        device_id=runtime.cfg.device_id,
        ambient_lux=runtime._lux_override,
        lang=lang,
        autoprint=False,
    )
    pdf_bytes = await asyncio.to_thread(render_html_to_pdf_bytes, html_doc)
    if pdf_bytes is None:
        return RedirectResponse(url=f"/api/report?lang={lang}&autoprint=1")
    ref = patient.get("patient_ref", "P017")
    bed = patient.get("bed_id", "LIT-17")
    fname = f"Rapport_Clinique_{bed}_{ref}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{fname}"'},
    )


@app.get("/api/health")
async def get_health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "device_id": runtime.cfg.device_id,
        "model_size_kb": runtime.classifier.model_size_kb,
        "dataset": runtime.classifier.dataset_name,
        "patients_loaded": len(runtime.patients),
        "ambient_lux": runtime._lux_override,
        "bed_zone": runtime.cfg.bed_zone.to_dict(),
        "profile": runtime.orchestrator.profile.to_dict(),
        "active_scenario": runtime.active_scenario,
        "scenarios": runtime.available_scenarios(),
        "audio_retained_bytes": 0,
    }


@app.get("/api/patients")
async def get_patients() -> Dict[str, Any]:
    return {
        "active_patient_ref": runtime.orchestrator.profile.patient_ref,
        "count": len(runtime.patients),
        "patients": [runtime.build_patient_dict(p.patient_ref) for p in runtime.patients],
    }


@app.post("/api/patients/{patient_ref}/select")
async def select_patient(patient_ref: str, req: Optional[PatientSelectRequest] = None) -> Dict[str, Any]:
    ref = patient_ref.upper()
    if ref not in runtime.patients_by_ref:
        raise HTTPException(status_code=404, detail=f"Patient '{ref}' not found in dataset")
    lang = req.lang if req else runtime.orchestrator.profile.lang
    civ = req.civility if req else runtime.orchestrator.profile.civility
    profile = runtime.build_ram_profile(ref, lang=lang, civility=civ)
    runtime.orchestrator.update_profile(profile)
    msg = {
        "type": "profile_updated",
        "profile": profile.to_dict(),
        "patient": runtime.build_patient_dict(ref),
        "ambient_lux": runtime._lux_override,
    }
    await runtime.broadcast(msg)
    return msg


@app.post("/api/patients/{patient_ref}/config")
async def update_patient_config(patient_ref: str, req: PatientConfigUpdateRequest) -> Dict[str, Any]:
    """Nurse Device Setup endpoint: personalize device behavior in RAM for a patient."""
    ref = patient_ref.upper()
    rec = runtime.patients_by_ref.get(ref)
    if rec is None:
        raise HTTPException(status_code=404, detail=f"Patient '{ref}' not found in dataset")

    merged_flags = dict(rec.flags)
    existing = runtime.custom_patient_configs.get(ref)
    if existing and existing.get("flags"):
        merged_flags.update(existing["flags"])
    merged_flags.update(req.flags or {})

    # Sanitize exit_policy & alert_dwell_sec
    policy = str(merged_flags.get("exit_policy", "bed_edge"))
    if policy not in ("strict_bed_rest", "bed_edge", "standing_only", "fall_only"):
        policy = "bed_edge"
    merged_flags["exit_policy"] = policy
    if merged_flags.get("alert_dwell_sec") is not None:
        merged_flags["alert_dwell_sec"] = round(max(0.4, min(5.0, float(merged_flags["alert_dwell_sec"]))), 2)
    merged_flags["monitor_day_and_night"] = bool(merged_flags.get("monitor_day_and_night", False))
    merged_flags["pager_enabled"] = bool(merged_flags.get("pager_enabled", True))

    merged_h2 = dict(rec.hendrich2["items"])
    if existing and existing.get("hendrich2_items"):
        merged_h2.update(existing["hendrich2_items"])
    if req.hendrich2_items:
        merged_h2.update(req.hendrich2_items)

    runtime.custom_patient_configs[ref] = {
        "flags": merged_flags,
        "hendrich2_items": merged_h2,
        "lang": req.lang if req.lang is not None else runtime.orchestrator.profile.lang,
        "civility": req.civility,
    }

    profile = runtime.build_ram_profile(
        ref,
        lang=runtime.custom_patient_configs[ref]["lang"],
        civility=runtime.custom_patient_configs[ref]["civility"],
    )
    if req.select or runtime.orchestrator.profile.patient_ref == ref:
        runtime.orchestrator.update_profile(profile)

    msg = {
        "type": "profile_updated",
        "profile": profile.to_dict(),
        "patient": runtime.build_patient_dict(ref),
        "ambient_lux": runtime._lux_override,
    }
    await runtime.broadcast(msg)
    return msg


@app.post("/api/patients/{patient_ref}/reset-config")
async def reset_patient_config(patient_ref: str) -> Dict[str, Any]:
    """Restore original dataset-derived flags and exit policy for a patient."""
    ref = patient_ref.upper()
    if ref not in runtime.patients_by_ref:
        raise HTTPException(status_code=404, detail=f"Patient '{ref}' not found in dataset")
    runtime.custom_patient_configs.pop(ref, None)
    profile = runtime.build_ram_profile(ref)
    if runtime.orchestrator.profile.patient_ref == ref:
        runtime.orchestrator.update_profile(profile)
    msg = {
        "type": "profile_updated",
        "profile": profile.to_dict(),
        "patient": runtime.build_patient_dict(ref),
        "ambient_lux": runtime._lux_override,
    }
    await runtime.broadcast(msg)
    return msg


@app.get("/api/state")
async def get_state() -> Dict[str, Any]:
    if runtime.latest_packet is not None:
        return runtime.latest_packet
    return {
        "type": "idle",
        "scenario": runtime.active_scenario,
        "bed_zone": runtime.cfg.bed_zone.to_dict(),
        "profile": runtime.orchestrator.profile.to_dict(),
        "patient": runtime.active_patient_meta(),
        "ambient_lux": runtime._lux_override,
        "event_log": runtime.orchestrator.event_log,
        "audio_retained_bytes": 0,
    }


@app.post("/api/radar/frame")
async def post_radar_frame(frame: Dict[str, Any]) -> Dict[str, Any]:
    return await runtime.ingest_frame(frame)


@app.post("/api/profile")
async def post_profile(req: ProfileUpdateRequest) -> Dict[str, Any]:
    flags = req.flags if req.flags is not None else runtime.orchestrator.profile.flags
    profile = PatientProfile(
        bed_id=req.bed_id,
        patient_ref=req.patient_ref,
        risk_score=req.risk_score,
        risk_level=req.risk_level,
        night_window=req.night_window,
        lang=req.lang,
        civility=req.civility,
        flags=flags,
    )
    runtime.orchestrator.update_profile(profile)
    runtime.orchestrator.force_night_mode = req.force_night_mode
    msg = {
        "type": "profile_updated",
        "profile": profile.to_dict(),
        "patient": runtime.active_patient_meta(),
        "ambient_lux": runtime._lux_override,
    }
    await runtime.broadcast(msg)
    return msg


@app.post("/api/lux")
async def post_lux(req: LuxUpdateRequest) -> Dict[str, Any]:
    """Update live BH1750 ambient light sensor value (lux)."""
    runtime._lux_override = float(req.ambient_lux)
    msg = {"type": "lux_updated", "ambient_lux": runtime._lux_override, "is_dark": runtime._lux_override < 10.0}
    await runtime.broadcast(msg)
    return msg


@app.post("/api/pause-care")
async def post_pause_care(req: Optional[PauseCareRequest] = None) -> Dict[str, Any]:
    """Bedside nurse tapped 'Pause Soins' on the box's built-in screen."""
    dur = req.duration_sec if req else 600.0
    runtime.orchestrator.pause_care(duration_sec=dur)
    if runtime.latest_packet and runtime.latest_packet.get("type") == "frame":
        runtime.latest_packet["orchestrator"]["care_paused"] = True
    msg = {"type": "care_paused", "paused": True, "duration_sec": dur}
    await runtime.broadcast(msg)
    return msg


@app.post("/api/resume-care")
async def post_resume_care() -> Dict[str, Any]:
    runtime.orchestrator.resume_care()
    if runtime.latest_packet and runtime.latest_packet.get("type") == "frame":
        runtime.latest_packet["orchestrator"]["care_paused"] = False
    msg = {"type": "care_paused", "paused": False}
    await runtime.broadcast(msg)
    return msg


@app.post("/api/acknowledge")
async def post_acknowledge() -> Dict[str, Any]:
    """Acknowledge active alert from Nursing Station or bedside Device Screen."""
    runtime.orchestrator.acknowledge_alert()
    if runtime.latest_packet and runtime.latest_packet.get("type") == "frame":
        runtime.latest_packet["orchestrator"]["mic_active"] = False
        runtime.latest_packet["event_log"] = runtime.orchestrator.event_log[-25:]
    msg = {"type": "acknowledged", "event_log": runtime.orchestrator.event_log[-25:]}
    await runtime.broadcast(msg)
    return msg


@app.post("/api/voice-triage")
async def post_voice_triage(req: VoiceTriageRequest) -> Dict[str, Any]:
    """Module 4 (Local Voice Triage) callback: receives structured result, 0 B audio retained."""
    evt = runtime.orchestrator.submit_voice_triage(
        conscious=req.conscious,
        pain_reported=req.pain_reported,
        priority=req.priority,
    )
    msg = {
        "type": "voice_triage",
        "event": evt,
        "event_log": runtime.orchestrator.event_log[-25:],
        "audio_retained_bytes": 0,
    }
    await runtime.broadcast(msg)
    return msg


@app.post("/api/imu-tilt")
async def post_imu_tilt(req: ImuTiltRequest) -> Dict[str, Any]:
    """Simulate (or recalibrate) a physical impact/tilt on the sensor box."""
    if abs(req.tilt_deg) < 0.1 and req.heartbeat_ok:
        runtime._imu_override_deg = None
        runtime._heartbeat_override = None
    else:
        runtime._imu_override_deg = req.tilt_deg
        runtime._heartbeat_override = req.heartbeat_ok
    synthetic_frame = {
        "device_id": runtime.cfg.device_id,
        "timestamp_ms": int(time.time() * 1000),
        "frame_id": -1,
        "heartbeat_ok": req.heartbeat_ok,
        "imu_tilt_deg": req.tilt_deg,
        "ambient_lux": runtime._lux_override,
        "targets": runtime.latest_packet["radar"]["targets"] if runtime.latest_packet else [],
        "point_cloud": runtime.latest_packet["radar"]["point_cloud"] if runtime.latest_packet else [],
    }
    return await runtime.ingest_frame(synthetic_frame)


@app.get("/api/scenarios")
async def list_scenarios() -> Dict[str, Any]:
    return {"scenarios": runtime.available_scenarios(), "active": runtime.active_scenario}


@app.post("/api/scenarios/{name}/play")
async def play_scenario(name: str, speed: float = 1.0, step_mode: bool = False) -> Dict[str, Any]:
    if speed <= 0.0 or speed > 20.0:
        raise HTTPException(status_code=400, detail="speed must be in (0, 20]")
    try:
        await runtime.start_scenario(name, speed=speed, step_mode=step_mode)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return {"status": "playing", "scenario": name, "speed": speed, "step_mode": step_mode}


@app.post("/api/scenarios/next")
async def next_scenario_step() -> Dict[str, Any]:
    return await runtime.next_step()


@app.post("/api/scenarios/pause")
async def pause_scenario() -> Dict[str, Any]:
    return await runtime.pause_playback()


@app.post("/api/scenarios/resume")
async def resume_scenario(speed: Optional[float] = None) -> Dict[str, Any]:
    return await runtime.resume_playback(speed=speed)


@app.post("/api/scenarios/stop")
async def stop_scenario() -> Dict[str, Any]:
    await runtime.stop_replay()
    return {"status": "stopped"}


@app.post("/api/reset")
async def reset_all() -> Dict[str, Any]:
    await runtime.stop_replay()
    runtime.reset_state()
    runtime.latest_packet = None
    await runtime.broadcast({"type": "reset"})
    return {"status": "reset"}


@app.websocket("/ws/stream")
async def ws_stream(websocket: WebSocket) -> None:
    await websocket.accept()
    runtime.clients.add(websocket)
    try:
        await websocket.send_text(
            json.dumps(
                runtime.latest_packet
                or {
                    "type": "hello",
                    "device_id": runtime.cfg.device_id,
                    "bed_zone": runtime.cfg.bed_zone.to_dict(),
                    "profile": runtime.orchestrator.profile.to_dict(),
                    "patient": runtime.active_patient_meta(),
                    "ambient_lux": runtime._lux_override,
                    "scenarios": runtime.available_scenarios(),
                    "audio_retained_bytes": 0,
                }
            )
        )
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        runtime.clients.discard(websocket)
    except Exception:
        runtime.clients.discard(websocket)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("src.api.server:app", host="0.0.0.0", port=8000, reload=False)
