"""
Tier 2 — Central Clinical Decision Brain (Local on Raspberry Pi).

Strict separation of concerns:
  - Tier 1 (Radar TinyML) provides room-agnostic physical state + kinematics.
  - Tier 2 executes 100% deterministic, auditable clinical guardrails (zero LLM
    hallucinations) combining:
      Physical State x Environment (ambient_lux) x RAM Patient Profile (flags)
    to select:
      1) Alert Level: NONE | PRE_ALERT_ORANGE | CRITICAL_RED | MAINTENANCE
      2) Closed VOICE_ID catalog (9 validated actions, FR/EN, neutral civility)
      3) Built-in Device Screen display state (Patient Mode + Nurse Bedside Mode)
  - Raw audio is NEVER stored (`audio_retained_bytes` is always 0).
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Deque, Dict, List, Optional, Tuple

from src.common.config import PatientProfile
from src.ml.inference import PerceptionResult

IMU_TILT_ALERT_DEG = 5.0
DARK_LUX_THRESHOLD = 10.0
VOICE_TRIAGE_WINDOW_SEC = 15.0

# Closed, clinically validated catalog of 9 VOICE_ID actions (FR default + EN)
VOICE_CATALOG: Dict[str, Dict[str, Dict[str, str]]] = {
    "fr": {
        "SILENT_NO_ACTION": {
            "headline": "VEILLE CALME",
            "speech": "",
            "screen": "Tout va bien · Veille nocturne active",
        },
        "VISUAL_ONLY_DEAF": {
            "headline": "RESTEZ AU LIT — AIDE EN ROUTE",
            "speech": "",  # Audio strictly muted for deaf patients (P024)
            "screen": "Il fait nuit. Restez assis ou allongé, l'infirmière arrive immédiatement.",
        },
        "LED_GUIDANCE_ONLY": {
            "headline": "ÉCLAIRAGE DE GUIDAGE ACTIF",
            "speech": "",
            "screen": "Lumière douce au sol activée pour votre sécurité.",
        },
        "VOICE_REORIENT_CALM": {
            "headline": "VOUS ÊTES À L'HÔPITAL — NUIT",
            "speech": "Vous êtes à l'hôpital, il fait nuit. Restez tranquillement au lit, quelqu'un arrive.",
            "screen": "Vous êtes à l'hôpital, il fait nuit. Restez au lit, une soignante arrive.",
        },
        "VOICE_ORTHO_SLOW": {
            "headline": "DOUCEMENT — RESTEZ ASSIS",
            "speech": "Doucement, ne vous levez pas brusquement. Restez assis au bord du lit, une infirmière arrive.",
            "screen": "Ne vous levez pas brusquement (risque de vertige). Restez assis, l'infirmière arrive.",
        },
        "VOICE_SEDATIVE_WAIT": {
            "headline": "ATTENDEZ DE L'AIDE",
            "speech": "Vous avez pris un traitement qui peut provoquer des vertiges. Restez allongé, l'équipe arrive.",
            "screen": "Traitement sédatif actif. Restez allongé, une soignante arrive.",
        },
        "VOICE_URGENCY_TOILET": {
            "headline": "L'INFIRMIÈRE ARRIVE TOUT DE SUITE",
            "speech": "Ne vous précipitez pas seul aux toilettes, l'infirmière a été prévenue et arrive tout de suite.",
            "screen": "Ne vous levez pas seul pour les toilettes. L'infirmière arrive immédiatement.",
        },
        "VOICE_MOBILITY_AID": {
            "headline": "ATTENDEZ VOTRE AIDE À LA MARCHE",
            "speech": "Ne vous levez pas sans votre aide à la marche ou sans accompagnement. Restez assis, l'équipe arrive.",
            "screen": "Attendez votre aide à la marche / l'équipe soignante avant de vous lever.",
        },
        "VOICE_CHECK_DISTRESS": {
            "headline": "M'ENTENDEZ-VOUS ? AVEZ-VOUS MAL ?",
            "speech": "M'entendez-vous ? Avez-vous mal quelque part ou un malaise ? L'équipe a été alertée.",
            "screen": "M'entendez-vous ? Parlez calmement — secours alertés (0 octet conservé).",
        },
    },
    "en": {
        "SILENT_NO_ACTION": {
            "headline": "CALM STANDBY",
            "speech": "",
            "screen": "All clear · Night monitoring active",
        },
        "VISUAL_ONLY_DEAF": {
            "headline": "STAY IN BED — NURSE ON THE WAY",
            "speech": "",  # Audio strictly muted for deaf patients (P024)
            "screen": "It is nighttime. Please stay seated or lying down, a nurse is coming right away.",
        },
        "LED_GUIDANCE_ONLY": {
            "headline": "FLOOR GUIDANCE LIGHT ON",
            "speech": "",
            "screen": "Soft floor lighting turned on for your safety.",
        },
        "VOICE_REORIENT_CALM": {
            "headline": "YOU ARE AT THE HOSPITAL — NIGHT",
            "speech": "You are at the hospital, it is nighttime. Stay in bed, someone is coming.",
            "screen": "You are at the hospital, it is nighttime. Stay in bed, help is coming.",
        },
        "VOICE_ORTHO_SLOW": {
            "headline": "SLOWLY — STAY SEATED",
            "speech": "Slowly, do not stand up suddenly. Stay seated on the edge of the bed, a nurse is on the way.",
            "screen": "Do not stand up suddenly (dizziness risk). Stay seated, a nurse is coming.",
        },
        "VOICE_SEDATIVE_WAIT": {
            "headline": "PLEASE STAY LYING DOWN",
            "speech": "You took medication that may cause dizziness. Please stay lying down, help is coming.",
            "screen": "Medication may cause dizziness. Stay lying down, help is on the way.",
        },
        "VOICE_URGENCY_TOILET": {
            "headline": "NURSE COMING RIGHT AWAY",
            "speech": "Please do not rush to the bathroom alone, the nurse has been notified and is coming right away.",
            "screen": "Do not walk to the bathroom alone. A nurse is coming right away.",
        },
        "VOICE_MOBILITY_AID": {
            "headline": "WAIT FOR YOUR MOBILITY AID",
            "speech": "Please do not get up without your mobility aid or assistance. Stay seated, the team is coming.",
            "screen": "Please wait for your mobility aid or staff assistance before standing.",
        },
        "VOICE_CHECK_DISTRESS": {
            "headline": "CAN YOU HEAR ME? ARE YOU IN PAIN?",
            "speech": "Can you hear me? Are you in pain or feeling unwell? Help is on the way.",
            "screen": "Can you hear me? Speak calmly — team alerted (0 bytes retained).",
        },
    },
    "es": {
        "SILENT_NO_ACTION": {
            "headline": "VIGILANCIA TRANQUILA",
            "speech": "",
            "screen": "Todo en orden · Vigilancia nocturna activa",
        },
        "VISUAL_ONLY_DEAF": {
            "headline": "QUÉDESE EN LA CAMA — AYUDA EN CAMINO",
            "speech": "",
            "screen": "Es de noche. Quédese sentado o acostado, la enfermera llega enseguida.",
        },
        "LED_GUIDANCE_ONLY": {
            "headline": "LUZ GUÍA ACTIVADA",
            "speech": "",
            "screen": "Iluminación suave en el suelo activada para su seguridad.",
        },
        "VOICE_REORIENT_CALM": {
            "headline": "ESTÁ EN EL HOSPITAL — NOCHE",
            "speech": "Está en el hospital, es de noche. Quédese tranquilamente en la cama, alguien viene enseguida.",
            "screen": "Está en el hospital, es de noche. Quédese en la cama, la enfermera viene.",
        },
        "VOICE_ORTHO_SLOW": {
            "headline": "DESPACIO — QUÉDESE SENTADO",
            "speech": "Despacio, no se levante de golpe. Quédese sentado al borde de la cama, la enfermera está en camino.",
            "screen": "No se levante de golpe (riesgo de mareo). Quédese sentado, la enfermera llega.",
        },
        "VOICE_SEDATIVE_WAIT": {
            "headline": "QUÉDESE ACOSTADO",
            "speech": "Ha tomado un medicamento que puede causar mareos. Quédese acostado, el equipo viene a ayudarle.",
            "screen": "Tratamiento sedante activo. Quédese acostado, la enfermera llega.",
        },
        "VOICE_URGENCY_TOILET": {
            "headline": "LA ENFERMERA LLEGA ENSEGUIDA",
            "speech": "Por favor, no vaya solo al baño. La enfermera ya ha sido avisada y llega enseguida.",
            "screen": "No vaya solo al baño. La enfermera ya está en camino.",
        },
        "VOICE_MOBILITY_AID": {
            "headline": "ESPERE SU APOYO PARA CAMINAR",
            "speech": "No se levante sin su apoyo para caminar ni sin ayuda. Quédese sentado, el equipo llega pronto.",
            "screen": "Espere su andador o al equipo antes de levantarse.",
        },
        "VOICE_CHECK_DISTRESS": {
            "headline": "¿ME ESCUCHA? ¿SIENTE DOLOR?",
            "speech": "¿Me escucha? ¿Siente algún dolor o malestar? El equipo médico ya está en camino.",
            "screen": "¿Me escucha? Hable con calma — equipo avisado (0 bytes guardados).",
        },
    },
    "ar": {
        "SILENT_NO_ACTION": {
            "headline": "مراقبة هادئة",
            "speech": "",
            "screen": "كل شيء على ما يرام · المراقبة الليلية نشطة",
        },
        "VISUAL_ONLY_DEAF": {
            "headline": "ابقَ في السرير — المساعدة في الطريق",
            "speech": "",
            "screen": "الوقت ليل. ابقَ جالساً أو مستلقياً، الممرضة قادمة فوراً.",
        },
        "LED_GUIDANCE_ONLY": {
            "headline": "إضاءة الإرشاد مفعّلة",
            "speech": "",
            "screen": "تم تشغيل إضاءة أرضية هادئة لسلامتك.",
        },
        "VOICE_REORIENT_CALM": {
            "headline": "أنت في المستشفى — ليل",
            "speech": "أنت في المستشفى والوقت ليل الآن. ابقَ في السرير بهدوء، الممرضة في الطريق إليك.",
            "screen": "أنت في المستشفى، الوقت ليل. ابقَ في السرير، الممرضة في الطريق.",
        },
        "VOICE_ORTHO_SLOW": {
            "headline": "تمهّل — ابقَ جالساً",
            "speech": "تمهّل، لا تنهض فجأة. ابقَ جالساً على طرف السرير، الممرضة قادمة الآن.",
            "screen": "لا تنهض فجأة (خطر الدوار). ابقَ جالساً، الممرضة قادمة.",
        },
        "VOICE_SEDATIVE_WAIT": {
            "headline": "ابقَ مستلقياً — المساعدة قادمة",
            "speech": "لقد تناولت دواءً قد يسبب الدوار. ابقَ مستلقياً، الفريق الطبي في الطريق إليك.",
            "screen": "تم تناول دواء مهدئ. ابقَ مستلقياً، الفريق الطبي قادم.",
        },
        "VOICE_URGENCY_TOILET": {
            "headline": "الممرضة قادمة فوراً",
            "speech": "من فضلك لا تذهب إلى الحمام وحدك. تم إبلاغ الممرضة وهي قادمة فوراً.",
            "screen": "لا تذهب إلى الحمام وحدك. الممرضة في الطريق فوراً.",
        },
        "VOICE_MOBILITY_AID": {
            "headline": "انتظر وسيلة المساعدة",
            "speech": "لا تنهض بدون وسيلة المساعدة على المشي. ابقَ جالساً، الفريق قادم لمساعدتك.",
            "screen": "انتظر وسيلة المشي أو الفريق الطبي قبل النهوض.",
        },
        "VOICE_CHECK_DISTRESS": {
            "headline": "هل تسمعني؟ هل تشعر بألم؟",
            "speech": "هل تسمعني؟ هل تشعر بألم أو تعب؟ لقد تم إبلاغ الفريق الطبي وهو في الطريق.",
            "screen": "هل تسمعني؟ تحدّث بهدوء — تم إبلاغ الفريق (0 بايت محفوظ).",
        },
    },
}


def _apply_civility(text: str, lang: str, civility: Optional[str]) -> str:
    """Apply optional RAM-only civility prefix; strictly gender-neutral when civility is None."""
    if not text or not civility:
        return text
    c = civility.upper()
    if lang == "fr":
        prefix = "Monsieur, " if c == "M" else ("Madame, " if c == "F" else "")
    else:
        prefix = "Sir, " if c == "M" else ("Madam, " if c == "F" else "")
    if not prefix:
        return text
    return prefix + text[0].lower() + text[1:]


@dataclass
class OrchestratorSnapshot:
    """Full room + device screen + nursing-station snapshot emitted after each sensor frame."""

    timestamp_ms: int
    bed_id: str
    patient_ref: str
    risk_score: int
    risk_level: int
    ambient_lux: float
    is_dark: bool
    raw_state: str
    confirmed_state: str
    kinematic_event: Optional[str]      # None | "FAST_SIT_UP" | "AGITATION"
    confidence: float
    num_targets: int
    caregiver_present: bool
    care_paused: bool
    heartbeat_ok: bool
    imu_tilt_deg: float
    alert_level: str                    # "NONE" | "PRE_ALERT_ORANGE" | "CRITICAL_RED" | "MAINTENANCE"
    voice_id: str                       # One of the 9 closed VOICE_IDs
    led_state: str                      # "OFF" | "SOFT_AMBER" | "SOFT_WHITE" | "ALERT_RED" | "VISUAL_PULSE"
    vocal_brake_active: bool
    vocal_prompt: Optional[str]
    device_screen: Dict[str, Any]
    decision_reason: str
    mic_active: bool
    mic_remaining_s: float
    audio_retained_bytes: int
    active_alert: Optional[Dict[str, Any]]
    live_risk_score: int = 0
    risk_delta: int = 0
    risk_delta_tag: Optional[str] = None
    emitted_events: List[Dict[str, Any]] = field(default_factory=list)

    def to_dict(self) -> Dict[str, Any]:
        return {
            "timestamp_ms": self.timestamp_ms,
            "bed_id": self.bed_id,
            "patient_ref": self.patient_ref,
            "risk_score": self.risk_score,
            "live_risk_score": self.live_risk_score,
            "risk_delta": self.risk_delta,
            "risk_delta_tag": self.risk_delta_tag,
            "risk_level": self.risk_level,
            "ambient_lux": round(self.ambient_lux, 1),
            "is_dark": self.is_dark,
            "is_night": self.is_dark,
            "raw_state": self.raw_state,
            "confirmed_state": self.confirmed_state,
            "kinematic_event": self.kinematic_event,
            "confidence": round(self.confidence, 3),
            "num_targets": self.num_targets,
            "caregiver_present": self.caregiver_present,
            "care_paused": self.care_paused,
            "heartbeat_ok": self.heartbeat_ok,
            "imu_tilt_deg": round(self.imu_tilt_deg, 2),
            "alert_level": self.alert_level,
            "voice_id": self.voice_id,
            "led_state": self.led_state,
            "vocal_brake_active": self.vocal_brake_active,
            "vocal_prompt": self.vocal_prompt,
            "device_screen": self.device_screen,
            "decision_reason": self.decision_reason,
            "mic_active": self.mic_active,
            "mic_remaining_s": round(self.mic_remaining_s, 1),
            "audio_retained_bytes": self.audio_retained_bytes,
            "active_alert": self.active_alert,
            "emitted_events": self.emitted_events,
        }


class ClinicalOrchestrator:
    """Tier 2 Deterministic Clinical Decision Brain."""

    def __init__(
        self,
        profile: Optional[PatientProfile] = None,
        force_night_mode: Optional[bool] = None,
        triage_window_sec: float = VOICE_TRIAGE_WINDOW_SEC,
    ):
        self.profile: PatientProfile = profile or PatientProfile()
        # None = follow real BH1750 ambient_lux (< 10 lux = dark); bool overrides if requested
        self.force_night_mode: Optional[bool] = force_night_mode
        self.triage_window_sec: float = triage_window_sec

        self._vote_window: Deque[str] = deque(maxlen=5)
        self._state_since_sec: Optional[float] = None
        self._current_state: str = "EMPTY"
        self._prev_confirmed_state: str = "EMPTY"
        self._last_t_sec: Optional[float] = None

        # Kinematic trackers for AGITATION & FAST_SIT_UP
        self._agitation_since_sec: Optional[float] = None
        self._fast_sit_until_sec: float = 0.0

        # Bedside Nurse Care Pause (tapped on the built-in device screen)
        self._care_paused_until_sec: float = 0.0

        # Anti-alarm-fatigue latches
        self._pre_exit_emitted: bool = False
        self._bed_exit_emitted: bool = False
        self._agitation_emitted: bool = False
        self._fall_emitted: bool = False
        self._tamper_emitted: bool = False

        # Event-driven voice triage state (Module 4 hook — mic OFF by default)
        self._mic_active: bool = False
        self._mic_started_sec: Optional[float] = None
        self._triage_completed: bool = False
        self._voice_triage_result: Optional[Dict[str, Any]] = None

        self._active_alert: Optional[Dict[str, Any]] = None
        self.event_log: List[Dict[str, Any]] = []

    def reset(self) -> None:
        self._vote_window.clear()
        self._state_since_sec = None
        self._current_state = "EMPTY"
        self._prev_confirmed_state = "EMPTY"
        self._last_t_sec = None
        self._agitation_since_sec = None
        self._fast_sit_until_sec = 0.0
        self._care_paused_until_sec = 0.0
        self._pre_exit_emitted = False
        self._bed_exit_emitted = False
        self._agitation_emitted = False
        self._fall_emitted = False
        self._tamper_emitted = False
        self._mic_active = False
        self._mic_started_sec = None
        self._triage_completed = False
        self._voice_triage_result = None
        self._active_alert = None
        self.event_log.clear()

    def update_profile(self, profile: PatientProfile) -> None:
        """Push pseudonymized Section 6B profile to RAM (clears per-patient latches)."""
        self.profile = profile
        self._pre_exit_emitted = False
        self._bed_exit_emitted = False
        self._agitation_emitted = False
        self._fall_emitted = False

    def pause_care(self, duration_sec: float = 600.0) -> None:
        """Bedside nurse tapped 'Pause Soins' on the box screen."""
        base = self._last_t_sec if self._last_t_sec is not None else datetime.now().timestamp()
        self._care_paused_until_sec = base + duration_sec
        self._active_alert = None

    def resume_care(self) -> None:
        self._care_paused_until_sec = 0.0

    def acknowledge_alert(self) -> None:
        """Nurse acknowledged the active alert (from nursing station or bedside screen)."""
        self._active_alert = None
        self._mic_active = False
        for evt in self.event_log:
            evt["acknowledged"] = True

    def _lang(self) -> str:
        code = (self.profile.lang or "fr").lower()
        return code if code in VOICE_CATALOG else "fr"

    def _ui_is_fr(self) -> bool:
        return self._lang() != "en"

    def _voice_entry(self, voice_id: str) -> Tuple[str, Optional[str], str]:
        lang = self._lang()
        cat = VOICE_CATALOG[lang].get(voice_id, VOICE_CATALOG[lang]["SILENT_NO_ACTION"])
        speech = _apply_civility(cat["speech"], lang, self.profile.civility) if cat["speech"] else None
        return cat["headline"], speech, cat["screen"]

    def _build_event(
        self,
        event_name: str,
        alert_level: str,
        voice_id: str,
        confidence: float,
        priority: str,
        voice_triage: Optional[Dict[str, Any]] = None,
        details: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Build Section 6C outgoing nursing-station event."""
        evt: Dict[str, Any] = {
            "bed_id": self.profile.bed_id,
            "patient_ref": self.profile.patient_ref,
            "event": event_name,
            "alert_level": alert_level,
            "voice_id_triggered": voice_id,
            "confidence": round(float(confidence), 3),
            "priority": priority,
            "voice_triage": voice_triage,
            "pager_enabled": bool((self.profile.flags or {}).get("pager_enabled", True)),
            "audio_retained_bytes": 0,
        }
        if details:
            evt["details"] = details
        return evt

    def _select_pre_exit_voice(self, is_fast_sit_up: bool, is_dark: bool) -> Tuple[str, str]:
        """
        Strict deterministic clinical priority tree for pre-exit / bed-edge / standing.
        Returns (voice_id, human-readable explainability reason).
        """
        f = self.profile.flags or {}
        fr = self._ui_is_fr()

        # 1. Deafness ALWAYS overrides every spoken voice line (P024)
        if f.get("hearing_impaired"):
            return (
                "VISUAL_ONLY_DEAF",
                "Surdité détectée : audio coupé, écran haute visibilité et alerte infirmière."
                if fr
                else "Hearing impairment profile: audio muted, high-contrast screen and immediate nurse alert.",
            )

        # 2. Orthostatic hypotension on rapid sit-up (P017, P006, P019)
        if f.get("ortho_hypotension") and is_fast_sit_up:
            return (
                "VOICE_ORTHO_SLOW",
                "Redressement brusque avec risque de vertige : consigne vocale de ralentissement."
                if fr
                else "Rapid sit-up with dizziness risk: calm slow-down voice guidance.",
            )

        # 3. Cognitive impairment / nocturnal confusion (P003, P013, P030)
        if f.get("cognitive_impairment"):
            return (
                "VOICE_REORIENT_CALM",
                "Désorientation nocturne et tentative de lever : réorientation vocale calme."
                if fr
                else "Nocturnal disorientation and exit attempt: calm reorientation script.",
            )

        # 4. Orthostatic hypotension at bed edge
        if f.get("ortho_hypotension"):
            return (
                "VOICE_ORTHO_SLOW",
                "Risque de vertige au bord du lit : consigne vocale de rester assis."
                if fr
                else "Orthostatic dizziness risk at bed edge: stay seated guidance.",
            )

        # 5. Sedative active (P009, P014, P020, P025)
        if f.get("sedative_active"):
            return (
                "VOICE_SEDATIVE_WAIT",
                "Traitement sédatif actif : consigne vocale d'attente soignant."
                if fr
                else "Active sedative medication: wait-for-help voice guidance.",
            )

        # 6. Diuretic / urinary urgency (P006, P028)
        if f.get("diuretic_active"):
            return (
                "VOICE_URGENCY_TOILET",
                "Traitement diurétique et tentative de lever : assistance toilettes proposée."
                if fr
                else "Diuretic / urinary urgency on exit intent: assisted bathroom guidance.",
            )

        # 7. Mobility aid required (P001, P005, P008, P011, P022, P026, P027)
        if f.get("mobility_aid"):
            aid = f["mobility_aid"]
            aid_fr = {"deambulateur": "déambulateur", "aide_humaine": "aide humaine", "bequilles": "béquilles", "canne": "canne"}.get(aid, aid)
            aid_en = {"deambulateur": "walker", "aide_humaine": "staff assistance", "bequilles": "crutches", "canne": "cane"}.get(aid, aid)
            return (
                "VOICE_MOBILITY_AID",
                f"Aide à la marche requise ({aid_fr}) : rappel vocal avant le lever."
                if fr
                else f"Mobility aid required ({aid_en}): reminder before standing.",
            )

        # 8. Visual impairment / darkness fallback (P015)
        if f.get("visual_impairment") or is_dark:
            return (
                "LED_GUIDANCE_ONLY",
                "Obscurité ou vision réduite : guidage lumineux doux au sol sans alarme inutile."
                if fr
                else "Darkness or reduced vision: soft floor LED guidance without alarm fatigue.",
            )

        return (
            "SILENT_NO_ACTION",
            "Patient autonome, aucun facteur de risque critique : veille silencieuse."
            if fr
            else "Autonomous patient, no active clinical risk flags: silent monitoring.",
        )

    def submit_voice_triage(
        self,
        conscious: bool,
        pain_reported: Optional[str] = None,
        priority: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Module 4 (Local Voice Triage) callback — raw audio immediately purged (0 B)."""
        if priority is None:
            if not conscious:
                priority = "CRITICAL"
            elif pain_reported:
                priority = "HIGH"
            else:
                priority = "MEDIUM"

        triage = {
            "conscious": bool(conscious),
            "pain_reported": pain_reported,
            "priority": priority,
        }
        self._voice_triage_result = triage
        self._mic_active = False
        self._triage_completed = True

        evt = self._build_event(
            event_name="fall_confirmed",
            alert_level="CRITICAL_RED" if priority in ("CRITICAL", "HIGH") else "PRE_ALERT_ORANGE",
            voice_id="VOICE_CHECK_DISTRESS",
            confidence=0.97,
            priority=priority,
            voice_triage=triage,
            details=(
                "Triage vocal local terminé ; audio brut immédiatement purgé (0 octet)."
                if self._lang() == "fr"
                else "Local voice triage completed; raw audio purged (0 bytes)."
            ),
        )
        self._active_alert = evt
        self.event_log.append(evt)
        return evt

    def step(self, perception: PerceptionResult, timestamp_ms: int) -> OrchestratorSnapshot:
        """Execute deterministic Tier 2 clinical rules for one sensor frame."""
        t_sec = timestamp_ms / 1000.0
        if self._last_t_sec is not None and t_sec < self._last_t_sec:
            self.reset()
        self._last_t_sec = t_sec

        ambient_lux = float(perception.ambient_lux)
        is_dark = (
            self.force_night_mode
            if self.force_night_mode is not None
            else (ambient_lux < DARK_LUX_THRESHOLD)
        )
        flags = self.profile.flags or {}
        fr = self._ui_is_fr()
        emitted: List[Dict[str, Any]] = []

        # 1. Clinical spatial contextualization (Module 2):
        #    - Seated posture right on/outside the configured bed boundary -> BED_EDGE.
        #    - Flat posture deep inside the center of the bed -> LYING (prevents in-bed
        #      Doppler agitation from falsely triggering BED_EDGE).
        contextual_state = perception.state
        bed_dist = perception.metrics.get("bed_edge_signed_dist")
        z_p90 = float(perception.metrics.get("z_p90") or 0.0)
        if contextual_state == "SITTING_IN_BED" and bed_dist is not None and float(bed_dist) >= -0.20:
            contextual_state = "BED_EDGE"
        elif contextual_state == "BED_EDGE" and bed_dist is not None and float(bed_dist) < -0.25 and z_p90 < 0.95:
            contextual_state = "LYING"

        # 2. Temporal majority-vote smoothing (immediate pass-through for high-conf FALL)
        self._vote_window.append(contextual_state)
        if contextual_state == "FALL" and perception.confidence >= 0.80:
            smoothed_state = "FALL"
        else:
            smoothed_state = max(set(self._vote_window), key=list(self._vote_window).count)

        if smoothed_state != self._current_state or self._state_since_sec is None:
            self._prev_confirmed_state = self._current_state
            self._current_state = smoothed_state
            self._state_since_sec = t_sec
            # Detect FAST_SIT_UP when rising rapidly from LYING -> SITTING/BED_EDGE
            dz05 = float(perception.metrics.get("delta_z_05s") or 0.0)
            max_vz = float(perception.metrics.get("max_vz_1s") or 0.0)
            if self._prev_confirmed_state == "LYING" and smoothed_state in ("SITTING_IN_BED", "BED_EDGE"):
                if dz05 >= 0.28 or max_vz >= 0.50:
                    self._fast_sit_until_sec = t_sec + 4.0

        dwell_s = max(0.0, t_sec - self._state_since_sec)

        # 3. Kinematic AGITATION detector (sustained >= 3.5s high Doppler while LYING;
        #    brief < 2.5s tossing/turning stays normal LYING -> SILENT_NO_ACTION!)
        v_rad = float(perception.metrics.get("v_radial_p90") or 0.0)
        if self._current_state == "LYING" and v_rad >= 0.24:
            if self._agitation_since_sec is None:
                self._agitation_since_sec = t_sec
        else:
            self._agitation_since_sec = None

        is_prolonged_agitation = (
            self._agitation_since_sec is not None and (t_sec - self._agitation_since_sec) >= 3.5
        )
        is_fast_sit_up = t_sec <= self._fast_sit_until_sec
        kinematic_event: Optional[str] = (
            "AGITATION" if is_prolonged_agitation else ("FAST_SIT_UP" if is_fast_sit_up else None)
        )

        # Clear latches once patient settles calmly in bed
        if self._current_state == "LYING" and not is_prolonged_agitation and dwell_s >= 2.0:
            self._pre_exit_emitted = False
            self._bed_exit_emitted = False
            self._agitation_emitted = False
            if not self._fall_emitted:
                self._active_alert = None

        # Default standby outputs
        alert_level = "NONE"
        voice_id = "SILENT_NO_ACTION"
        led_state = "OFF"
        vocal_brake_active = False
        vocal_prompt: Optional[str] = None
        state_lbl_fr = {
            "EMPTY": "en veille",
            "LYING": "couché au lit",
            "SITTING_IN_BED": "assis au lit",
            "BED_EDGE": "bord du lit",
            "STANDING": "debout",
            "FALL": "chute",
        }.get(self._current_state, self._current_state)
        state_lbl_en = {
            "EMPTY": "standby",
            "LYING": "lying in bed",
            "SITTING_IN_BED": "sitting in bed",
            "BED_EDGE": "bed edge",
            "STANDING": "standing",
            "FALL": "fall",
        }.get(self._current_state, self._current_state)
        decision_reason = (
            f"Veille calme ({state_lbl_fr}, {ambient_lux:.0f} lux) : aucune alerte."
            if fr
            else f"Calm standby ({state_lbl_en}, {ambient_lux:.0f} lux): no alert."
        )
        lang_code = self._lang()
        standby_copy = {
            "fr": ("02:14 · NUIT" if is_dark else "VEILLE ACTIVE", "Surveillance sans caméra · 0 octet audio conservé"),
            "en": ("02:14 · NIGHT" if is_dark else "ACTIVE STANDBY", "Lens-free monitoring · 0 B audio retained"),
            "es": ("02:14 · NOCHE" if is_dark else "VIGILANCIA ACTIVA", "Vigilancia sin cámara · 0 bytes de audio guardados"),
            "ar": ("02:14 · ليل" if is_dark else "مراقبة نشطة", "مراقبة بدون كاميرا · 0 بايت صوت محفوظ"),
        }.get(lang_code, ("02:14 · NUIT", "Surveillance sans caméra · 0 octet audio conservé"))
        device_screen: Dict[str, Any] = {
            "mode": "DIM_CLOCK",
            "brightness_pct": 8 if is_dark else 45,
            "headline": standby_copy[0],
            "message": standby_copy[1],
            "audio_muted": bool(flags.get("hearing_impaired")),
            "icon": "moon" if is_dark else "shield",
        }

        caregiver_present = perception.num_targets >= 2
        care_paused = t_sec < self._care_paused_until_sec

        # =====================================================================
        # PRIORITY 1: Fail-Safe Accelerometer / Heartbeat Maintenance Check
        # =====================================================================
        if not perception.heartbeat_ok or abs(perception.imu_tilt_deg) >= IMU_TILT_ALERT_DEG:
            alert_level = "MAINTENANCE"
            reason = (
                f"Boîtier déplacé/heurté ({perception.imu_tilt_deg:.1f}°)"
                if (fr and abs(perception.imu_tilt_deg) >= IMU_TILT_ALERT_DEG)
                else (
                    f"Sensor box tilted/impacted ({perception.imu_tilt_deg:.1f}°)"
                    if abs(perception.imu_tilt_deg) >= IMU_TILT_ALERT_DEG
                    else ("Perte du heartbeat capteur" if fr else "Sensor heartbeat lost")
                )
            )
            decision_reason = reason
            device_screen = {
                "mode": "MAINTENANCE",
                "brightness_pct": 90,
                "headline": "MAINTENANCE CAPTEUR" if fr else "SENSOR MAINTENANCE",
                "message": reason,
                "audio_muted": True,
                "icon": "wrench",
            }
            if not self._tamper_emitted:
                evt = self._build_event(
                    event_name="sensor_maintenance_alert",
                    alert_level="MAINTENANCE",
                    voice_id="SILENT_NO_ACTION",
                    confidence=1.0,
                    priority="MAINTENANCE",
                    details=reason,
                )
                self._tamper_emitted = True
                self._active_alert = evt
                emitted.append(evt)
                self.event_log.append(evt)
        else:
            self._tamper_emitted = False

        # =====================================================================
        # PRIORITY 2: Confirmed FALL (all risk levels, day & night)
        # =====================================================================
        if alert_level != "MAINTENANCE" and self._current_state == "FALL" and dwell_s >= 0.75:
            alert_level = "CRITICAL_RED"
            led_state = "ALERT_RED"
            is_deaf = bool(flags.get("hearing_impaired"))
            voice_id = "VISUAL_ONLY_DEAF" if is_deaf else "VOICE_CHECK_DISTRESS"
            headline, speech, scr_msg = self._voice_entry(voice_id)
            vocal_prompt = None if is_deaf else speech
            vocal_brake_active = not is_deaf
            decision_reason = (
                "Chute confirmée par radar 60 GHz → alerte critique + écran d'urgence"
                + (" (mode sourd : audio coupé)." if is_deaf else " + triage vocal 15 s.")
                if fr
                else "Fall confirmed by 60 GHz radar → critical alert + emergency screen."
            )
            device_screen = {
                "mode": "DEAF_ALERT" if is_deaf else "FALL_TRIAGE",
                "brightness_pct": 100,
                "headline": headline,
                "message": scr_msg,
                "audio_muted": is_deaf,
                "icon": "visual_alert" if is_deaf else "mic",
            }
            if not self._fall_emitted:
                self._fall_emitted = True
                if not is_deaf:
                    self._mic_active = True
                    self._mic_started_sec = t_sec
                    self._triage_completed = False
                evt = self._build_event(
                    event_name="fall_confirmed",
                    alert_level="CRITICAL_RED",
                    voice_id=voice_id,
                    confidence=max(perception.confidence, 0.92),
                    priority="CRITICAL" if is_deaf else "HIGH",
                    details=(
                        "Chute confirmée (patient sourd : escalade directe sans attente vocale)."
                        if (fr and is_deaf)
                        else (
                            "Chute confirmée par radar 60 GHz ; ouverture micro local 15 s (0 octet conservé)."
                            if fr
                            else "Fall confirmed by 60 GHz radar; 15s local voice triage opened."
                        )
                    ),
                )
                self._active_alert = evt
                emitted.append(evt)
                self.event_log.append(evt)

        # =====================================================================
        # PRIORITY 3: Caregiver Present (num_targets >= 2) or Nurse Care Pause
        # =====================================================================
        elif alert_level != "MAINTENANCE" and (caregiver_present or care_paused):
            voice_id = "SILENT_NO_ACTION"
            alert_level = "NONE"
            decision_reason = (
                "Soignant détecté dans la chambre (≥ 2 cibles radar) → alertes inhibées."
                if (fr and caregiver_present)
                else (
                    "Soins en cours (pause activée sur l'écran) → alertes inhibées."
                    if (fr and care_paused)
                    else "Caregiver present / care paused → alerts inhibited."
                )
            )
            device_screen = {
                "mode": "CARE_PAUSED",
                "brightness_pct": 55,
                "headline": "SOIGNANT PRÉSENT" if (fr and caregiver_present) else ("PAUSE SOINS" if fr else "CARE IN PROGRESS"),
                "message": "Alertes pré-lever inhibées automatiquement" if fr else "Pre-exit alerts automatically inhibited",
                "audio_muted": True,
                "icon": "nurse",
            }

        # =====================================================================
        # PRIORITY 4: Prolonged Abnormal AGITATION in Bed (P012 Insulin / P024 / P003)
        # =====================================================================
        elif alert_level != "MAINTENANCE" and is_prolonged_agitation:
            if flags.get("hearing_impaired"):
                voice_id = "VISUAL_ONLY_DEAF"
                alert_level = "PRE_ALERT_ORANGE"
                led_state = "VISUAL_PULSE"
                decision_reason = (
                    "Agitation prolongée avec surdité : écran haute visibilité et alerte infirmière."
                    if fr
                    else "Prolonged agitation with deafness: high-contrast screen and nurse alert."
                )
            elif flags.get("insulin_risk"):
                voice_id = "VOICE_CHECK_DISTRESS"
                alert_level = "PRE_ALERT_ORANGE"
                led_state = "SOFT_AMBER"
                decision_reason = (
                    "Agitation inhabituelle (diabète sous insuline) : vérification vocale de malaise et pré-alerte."
                    if fr
                    else "Unusual agitation (insulin diabetes): vocal distress check and nurse pre-alert."
                )
            elif flags.get("cognitive_impairment"):
                voice_id = "VOICE_REORIENT_CALM"
                alert_level = "PRE_ALERT_ORANGE"
                led_state = "SOFT_AMBER"
                decision_reason = (
                    "Agitation nocturne avec désorientation : réorientation vocale calme."
                    if fr
                    else "Nocturnal agitation with disorientation: calm vocal reorientation."
                )

            if voice_id != "SILENT_NO_ACTION":
                headline, speech, scr_msg = self._voice_entry(voice_id)
                vocal_prompt = speech
                vocal_brake_active = bool(speech)
                device_screen = {
                    "mode": "DEAF_ALERT" if voice_id == "VISUAL_ONLY_DEAF" else "PATIENT_MESSAGE",
                    "brightness_pct": 100 if voice_id == "VISUAL_ONLY_DEAF" else 85,
                    "headline": headline,
                    "message": scr_msg,
                    "audio_muted": voice_id == "VISUAL_ONLY_DEAF",
                    "icon": "visual_alert" if voice_id == "VISUAL_ONLY_DEAF" else "hand",
                }
                if not self._agitation_emitted:
                    self._agitation_emitted = True
                    if voice_id == "VOICE_CHECK_DISTRESS":
                        self._mic_active = True
                        self._mic_started_sec = t_sec
                        self._triage_completed = False
                    evt = self._build_event(
                        event_name="distress_agitation_alert",
                        alert_level="PRE_ALERT_ORANGE",
                        voice_id=voice_id,
                        confidence=max(perception.confidence, 0.88),
                        priority="HIGH",
                        details=decision_reason,
                    )
                    self._active_alert = evt
                    emitted.append(evt)
                    self.event_log.append(evt)

        # =====================================================================
        # PRIORITY 5: Pre-Exit / Strict Bed Rest / Fast Sit-Up / Bed-Edge / Standing
        # =====================================================================
        elif alert_level != "MAINTENANCE":
            clinical_flag_keys = (
                "cognitive_impairment",
                "hearing_impaired",
                "visual_impairment",
                "ortho_hypotension",
                "sedative_active",
                "diuretic_active",
                "insulin_risk",
                "mobility_aid",
            )
            has_clinical_flag = any(bool(flags.get(k)) for k in clinical_flag_keys)
            exit_policy = str(
                flags.get("exit_policy")
                or ("fall_only" if (self.profile.risk_level <= 1 and not has_clinical_flag) else "bed_edge")
            )
            monitor_24h = bool(flags.get("monitor_day_and_night", False))
            effective_dark = is_dark or monitor_24h
            custom_dwell = flags.get("alert_dwell_sec")

            is_autonomous_low_risk = (
                exit_policy == "fall_only"
                or (exit_policy == "bed_edge" and self.profile.risk_level <= 1 and not has_clinical_flag)
            )

            if is_autonomous_low_risk:
                # Autonomous / fall-only policy: zero bed-exit alarm fatigue!
                if self._current_state in ("BED_EDGE", "STANDING") and is_dark:
                    voice_id = "LED_GUIDANCE_ONLY"
                    led_state = "SOFT_WHITE"
                    headline, _, scr_msg = self._voice_entry(voice_id)
                    device_screen = {
                        "mode": "PATIENT_MESSAGE",
                        "brightness_pct": 40,
                        "headline": headline,
                        "message": scr_msg,
                        "audio_muted": True,
                        "icon": "moon",
                    }
                    decision_reason = (
                        "Patient autonome dans l'obscurité : éclairage doux au sol uniquement (0 alerte)."
                        if fr
                        else "Autonomous patient in darkness: soft floor LED only (0 alerts)."
                    )
                else:
                    voice_id = "SILENT_NO_ACTION"
                    decision_reason = (
                        "Patient autonome, mouvement normal : aucune alerte (anti-fatigue d'alarme)."
                        if fr
                        else "Autonomous patient, normal movement: no alert (anti-alarm fatigue)."
                    )

            elif exit_policy == "strict_bed_rest":
                # Strict bed-rest protocol configured by nurse: alert IMMEDIATELY on ANY sit-up in bed!
                if self._current_state in ("SITTING_IN_BED", "BED_EDGE", "STANDING"):
                    dwell_req = min(float(custom_dwell), 1.2) if custom_dwell is not None else 0.75
                    led_state = "SOFT_AMBER"
                    if dwell_s >= dwell_req:
                        voice_id, _ = self._select_pre_exit_voice(is_fast_sit_up, effective_dark)
                        if voice_id in ("SILENT_NO_ACTION", "LED_GUIDANCE_ONLY"):
                            voice_id = "VISUAL_ONLY_DEAF" if flags.get("hearing_impaired") else "VOICE_MOBILITY_AID"
                        if voice_id == "VISUAL_ONLY_DEAF":
                            led_state = "VISUAL_PULSE"
                        alert_level = "PRE_ALERT_ORANGE"
                        headline, speech, scr_msg = self._voice_entry(voice_id)
                        vocal_prompt = speech
                        vocal_brake_active = bool(speech)
                        decision_reason = (
                            "Alitement strict configuré : redressement au lit interdit — alerte infirmière et consigne immédiate."
                            if fr
                            else "Strict bed-rest configured: sitting up restricted — immediate nurse alert and bedside guidance."
                        )
                        device_screen = {
                            "mode": "DEAF_ALERT" if voice_id == "VISUAL_ONLY_DEAF" else "PATIENT_MESSAGE",
                            "brightness_pct": 100 if voice_id == "VISUAL_ONLY_DEAF" else 90,
                            "headline": headline,
                            "message": scr_msg,
                            "audio_muted": voice_id == "VISUAL_ONLY_DEAF",
                            "icon": "visual_alert" if voice_id == "VISUAL_ONLY_DEAF" else "hand",
                        }
                        is_standing = self._current_state == "STANDING"
                        should_emit = (not self._bed_exit_emitted) if is_standing else (not self._pre_exit_emitted)
                        if should_emit:
                            if is_standing:
                                self._bed_exit_emitted = True
                                ev_name = "bed_exit_unassisted"
                            else:
                                self._pre_exit_emitted = True
                                ev_name = "sit_up_strict_alert"
                            evt = self._build_event(
                                event_name=ev_name,
                                alert_level="PRE_ALERT_ORANGE",
                                voice_id=voice_id,
                                confidence=perception.confidence,
                                priority="HIGH",
                                details=decision_reason,
                            )
                            self._active_alert = evt
                            emitted.append(evt)
                            self.event_log.append(evt)

            else:
                # Standard at-risk policies ("bed_edge" default, or "standing_only")
                if self._current_state == "SITTING_IN_BED":
                    if exit_policy == "bed_edge" and is_fast_sit_up and (flags.get("ortho_hypotension") or flags.get("hearing_impaired")):
                        voice_id, decision_reason = self._select_pre_exit_voice(True, effective_dark)
                        alert_level = "PRE_ALERT_ORANGE"
                        led_state = "VISUAL_PULSE" if voice_id == "VISUAL_ONLY_DEAF" else "SOFT_AMBER"
                        headline, speech, scr_msg = self._voice_entry(voice_id)
                        vocal_prompt = speech
                        vocal_brake_active = bool(speech)
                        device_screen = {
                            "mode": "DEAF_ALERT" if voice_id == "VISUAL_ONLY_DEAF" else "PATIENT_MESSAGE",
                            "brightness_pct": 100 if voice_id == "VISUAL_ONLY_DEAF" else 85,
                            "headline": headline,
                            "message": scr_msg,
                            "audio_muted": voice_id == "VISUAL_ONLY_DEAF",
                            "icon": "visual_alert" if voice_id == "VISUAL_ONLY_DEAF" else "hand",
                        }
                        if not self._pre_exit_emitted:
                            self._pre_exit_emitted = True
                            evt = self._build_event(
                                event_name="fast_sit_up_alert",
                                alert_level="PRE_ALERT_ORANGE",
                                voice_id=voice_id,
                                confidence=perception.confidence,
                                priority="HIGH",
                                details=decision_reason,
                            )
                            self._active_alert = evt
                            emitted.append(evt)
                            self.event_log.append(evt)
                    elif dwell_s >= 1.2 and (is_dark or flags.get("visual_impairment")):
                        voice_id = "LED_GUIDANCE_ONLY"
                        led_state = "SOFT_AMBER"
                        headline, _, scr_msg = self._voice_entry(voice_id)
                        device_screen = {
                            "mode": "PATIENT_MESSAGE",
                            "brightness_pct": 50,
                            "headline": headline,
                            "message": scr_msg,
                            "audio_muted": True,
                            "icon": "moon",
                        }
                        decision_reason = (
                            f"Redressement au lit ({ambient_lux:.1f} lux) → éclairage doux au sol, pas encore d'alerte."
                            if fr
                            else f"Sitting up in bed ({ambient_lux:.1f} lux) → soft floor LED only."
                        )

                elif self._current_state in ("BED_EDGE", "STANDING"):
                    if exit_policy == "standing_only" and self._current_state == "BED_EDGE":
                        if is_dark or flags.get("visual_impairment"):
                            voice_id = "LED_GUIDANCE_ONLY"
                            led_state = "SOFT_AMBER"
                            headline, _, scr_msg = self._voice_entry(voice_id)
                            device_screen = {
                                "mode": "PATIENT_MESSAGE",
                                "brightness_pct": 50,
                                "headline": headline,
                                "message": scr_msg,
                                "audio_muted": True,
                                "icon": "moon",
                            }
                            decision_reason = (
                                "Bord du lit toléré (politique lever debout seul) : guidage lumineux doux uniquement."
                                if fr
                                else "Bed edge allowed (standing-only policy): soft floor LED only."
                            )
                    else:
                        if custom_dwell is not None:
                            dwell_req = float(custom_dwell) if effective_dark else float(custom_dwell) + 0.8
                        else:
                            dwell_req = (
                                (1.0 if effective_dark else 2.2)
                                if self.profile.risk_level >= 3
                                else (1.8 if effective_dark else 3.2)
                            )
                        led_state = "SOFT_AMBER" if is_dark else "SOFT_WHITE"
                        if dwell_s >= dwell_req:
                            voice_id, decision_reason = self._select_pre_exit_voice(is_fast_sit_up, effective_dark)
                            if voice_id == "VISUAL_ONLY_DEAF":
                                led_state = "VISUAL_PULSE"
                            headline, speech, scr_msg = self._voice_entry(voice_id)
                            vocal_prompt = speech
                            vocal_brake_active = bool(speech)
                            device_screen = {
                                "mode": "DEAF_ALERT" if voice_id == "VISUAL_ONLY_DEAF" else "PATIENT_MESSAGE",
                                "brightness_pct": 100 if voice_id == "VISUAL_ONLY_DEAF" else 85,
                                "headline": headline,
                                "message": scr_msg,
                                "audio_muted": voice_id in ("VISUAL_ONLY_DEAF", "LED_GUIDANCE_ONLY", "SILENT_NO_ACTION"),
                                "icon": "visual_alert" if voice_id == "VISUAL_ONLY_DEAF" else "hand",
                            }
                            if voice_id not in ("SILENT_NO_ACTION", "LED_GUIDANCE_ONLY"):
                                alert_level = "PRE_ALERT_ORANGE"
                                is_standing = self._current_state == "STANDING"
                                should_emit = (not self._bed_exit_emitted) if is_standing else (not self._pre_exit_emitted)
                                if should_emit:
                                    if is_standing:
                                        self._bed_exit_emitted = True
                                    else:
                                        self._pre_exit_emitted = True
                                    evt = self._build_event(
                                        event_name=(
                                            "bed_exit_unassisted"
                                            if is_standing
                                            else ("fast_sit_up_alert" if is_fast_sit_up else "pre_exit_alert")
                                        ),
                                        alert_level="PRE_ALERT_ORANGE",
                                        voice_id=voice_id,
                                        confidence=perception.confidence,
                                        priority="HIGH" if self.profile.risk_level >= 3 else "MEDIUM",
                                        details=decision_reason,
                                    )
                                    self._active_alert = evt
                                    emitted.append(evt)
                                    self.event_log.append(evt)

        # =====================================================================
        # VOICE TRIAGE 15s TIMEOUT ESCALATION (Silence = CRITICAL_RED)
        # =====================================================================
        mic_remaining_s = 0.0
        if self._mic_active and self._mic_started_sec is not None:
            elapsed_mic = max(0.0, t_sec - self._mic_started_sec)
            mic_remaining_s = max(0.0, self.triage_window_sec - elapsed_mic)
            if elapsed_mic >= self.triage_window_sec and not self._triage_completed:
                self._mic_active = False
                self._triage_completed = True
                triage = {
                    "conscious": False,
                    "pain_reported": None,
                    "priority": "CRITICAL",
                }
                self._voice_triage_result = triage
                alert_level = "CRITICAL_RED"
                evt = self._build_event(
                    event_name="fall_confirmed",
                    alert_level="CRITICAL_RED",
                    voice_id="VOICE_CHECK_DISTRESS",
                    confidence=0.98,
                    priority="CRITICAL",
                    voice_triage=triage,
                    details=(
                        "Aucune réponse vocale en 15 s — Escalade Critique Niveau 1 (0 octet conservé)."
                        if fr
                        else "No vocal response within 15s — Level 1 Critical Escalation (0 bytes retained)."
                    ),
                )
                self._active_alert = evt
                emitted.append(evt)
                self.event_log.append(evt)

        # Dynamic Hendrich II real-time reassessment (grounded in official Get-Up-and-Go /
        # impulsivity / post-fall HAS reassessment criteria observed by the 60 GHz radar)
        base_h2 = int(self.profile.risk_score)
        risk_delta = 0
        risk_delta_tag: Optional[str] = None
        if caregiver_present or care_paused:
            risk_delta = 0
            risk_delta_tag = "assisted"
        elif self._current_state == "FALL" or self._fall_emitted:
            unresponsive = bool(self._voice_triage_result and self._voice_triage_result.get("conscious") is False)
            risk_delta = 7 if unresponsive else 5
            risk_delta_tag = "unresponsive_fall" if unresponsive else "post_fall"
        elif is_prolonged_agitation:
            risk_delta = 4
            risk_delta_tag = "agitation"
        elif self._current_state == "STANDING" and alert_level == "PRE_ALERT_ORANGE":
            risk_delta = 2
            risk_delta_tag = "unassisted_exit"
        elif is_fast_sit_up or (self._current_state in ("SITTING_IN_BED", "BED_EDGE") and alert_level == "PRE_ALERT_ORANGE"):
            risk_delta = 1
            risk_delta_tag = "bed_exit_risk"
        live_risk_score = min(16, base_h2 + risk_delta)

        return OrchestratorSnapshot(
            timestamp_ms=timestamp_ms,
            bed_id=self.profile.bed_id,
            patient_ref=self.profile.patient_ref,
            risk_score=self.profile.risk_score,
            live_risk_score=live_risk_score,
            risk_delta=risk_delta,
            risk_delta_tag=risk_delta_tag,
            risk_level=self.profile.risk_level,
            ambient_lux=ambient_lux,
            is_dark=is_dark,
            raw_state=perception.state,
            confirmed_state=self._current_state,
            kinematic_event=kinematic_event,
            confidence=perception.confidence,
            num_targets=perception.num_targets,
            caregiver_present=caregiver_present,
            care_paused=care_paused,
            heartbeat_ok=perception.heartbeat_ok,
            imu_tilt_deg=perception.imu_tilt_deg,
            alert_level=alert_level,
            voice_id=voice_id,
            led_state=led_state,
            vocal_brake_active=vocal_brake_active,
            vocal_prompt=vocal_prompt,
            device_screen=device_screen,
            decision_reason=decision_reason,
            mic_active=self._mic_active,
            mic_remaining_s=mic_remaining_s,
            audio_retained_bytes=0,
            active_alert=self._active_alert,
            emitted_events=emitted,
        )
