"""End-to-end verification of the Edge TinyML model, 30 patients, 9 scenarios, 48 ElevenLabs audio clips, and Edge API."""

from __future__ import annotations

import json
import time

from fastapi.testclient import TestClient

from src.api.server import app
from src.common.config import PROJECT_ROOT, RoomConfig
from src.ml.inference import RadarPostureClassifier
from src.orchestrator.engine import VOICE_CATALOG, ClinicalOrchestrator
from src.patients.scoring import load_patients_xlsx


def run_scenario(clf: RadarPostureClassifier, rel_path: str, profile, lux_override: float | None = None):
    clf.reset()
    orch = ClinicalOrchestrator(profile=profile, force_night_mode=None)
    snaps = []
    for line in (PROJECT_ROOT / rel_path).read_text(encoding="utf-8").splitlines():
        if not line.strip():
            continue
        fr = json.loads(line)
        if lux_override is not None:
            fr["ambient_lux"] = lux_override
        perc = clf.predict_frame(fr)
        snaps.append(orch.step(perc, fr["timestamp_ms"]))
    return orch.event_log, snaps


def main() -> None:
    cfg = RoomConfig.load()
    clf = RadarPostureClassifier(bed_zone=cfg.bed_zone)
    patients = {p.patient_ref: p for p in load_patients_xlsx()}
    assert len(patients) == 30, f"Expected 30 patients, got {len(patients)}"
    for ref, rec in patients.items():
        assert 0 <= rec.risk_score <= 16, f"Invalid Hendrich II score on {ref}: {rec.risk_score}"
        assert rec.hendrich2["score"] == rec.risk_score
        assert rec.risk_level in (1, 2, 3), f"Invalid risk_level on {ref}"
        assert rec.sector and rec.sector.strip(), f"Empty sector on {ref}"
    assert patients["P003"].risk_score == 9 and patients["P003"].hendrich2["high_risk"] is True
    assert patients["P017"].risk_score == 4 and patients["P004"].risk_score == 0
    print(f"[PASS] Loaded & scored all {len(patients)} patients (P001-P030) with official Hendrich II (0-16)")

    # 1. Single-frame latency check
    sample_frame = json.loads(
        (PROJECT_ROOT / "scenarios/03_nocturnal_pre_exit.jsonl").read_text(encoding="utf-8").splitlines()[60]
    )
    t0 = time.perf_counter()
    for _ in range(150):
        clf.predict_frame(sample_frame)
    lat_ms = ((time.perf_counter() - t0) / 150.0) * 1000.0
    print(f"[PERF] Model size={clf.model_size_kb} KB | Single-frame latency={lat_ms:.3f} ms")
    assert clf.model_size_kb < 2048.0

    # 2. Verify multilingual VOICE_CATALOG (fr, en, es, ar) & all 48 offline ElevenLabs MP3 clips
    spoken_ids = [
        "VOICE_REORIENT_CALM",
        "VOICE_ORTHO_SLOW",
        "VOICE_SEDATIVE_WAIT",
        "VOICE_URGENCY_TOILET",
        "VOICE_MOBILITY_AID",
        "VOICE_CHECK_DISTRESS",
    ]
    audio_root = PROJECT_ROOT / "src/api/static/audio"
    manifest = json.loads((audio_root / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["offline_ready"] is True
    mp3_count = 0
    for lang in ("fr", "en", "es", "ar"):
        assert lang in VOICE_CATALOG, f"Missing {lang} in VOICE_CATALOG"
        for vid in spoken_ids:
            assert VOICE_CATALOG[lang][vid]["speech"], f"Missing speech text for {lang}/{vid}"
        for gender in ("female", "male"):
            for vid in spoken_ids:
                p = audio_root / lang / gender / f"{vid}.mp3"
                assert p.exists() and p.stat().st_size > 40_000, f"Invalid audio clip: {p}"
                mp3_count += 1
    print(f"[PASS] Verified {mp3_count} offline ElevenLabs MP3 clips (4 languages x 2 genders x 6 clinical prompts)")

    p017 = patients["P017"].to_ram_profile(lang="fr")
    p024 = patients["P024"].to_ram_profile(lang="fr")
    p012 = patients["P012"].to_ram_profile(lang="fr")
    p004 = patients["P004"].to_ram_profile(lang="fr")

    # 3. All 9 scenarios across representative clinical profiles
    ev1, _ = run_scenario(clf, "scenarios/01_restless_turning.jsonl", p017)
    assert len(ev1) == 0, f"Expected 0 alerts on restless turning, got {ev1}"
    print("[PASS] 01_restless_turning (P017) -> 0 alerts")

    ev2, s2 = run_scenario(clf, "scenarios/02_caregiver_visit.jsonl", p017)
    assert len(ev2) == 0 and any(s.caregiver_present for s in s2)
    print("[PASS] 02_caregiver_visit (P017) -> 0 alerts (caregiver inhibition)")

    ev3, s3 = run_scenario(clf, "scenarios/03_nocturnal_pre_exit.jsonl", p024)
    assert any(e["voice_id_triggered"] == "VISUAL_ONLY_DEAF" for e in ev3)
    assert all(s.vocal_prompt is None for s in s3)
    print("[PASS] 03_nocturnal_pre_exit (P024 Deaf) -> VISUAL_ONLY_DEAF (audio strictly muted, giant screen)")

    ev4, s4 = run_scenario(clf, "scenarios/04_fall_no_response.jsonl", p017)
    assert any(e["event"] == "fall_confirmed" and e["alert_level"] == "CRITICAL_RED" and e["priority"] == "CRITICAL" for e in ev4)
    assert any(s.mic_active for s in s4)
    assert all(e["audio_retained_bytes"] == 0 for e in ev4)
    print(f"[PASS] 04_fall_no_response (P017) -> {[(e['event'], e['priority']) for e in ev4]}")

    ev5, _ = run_scenario(clf, "scenarios/05_sensor_impact_tilt.jsonl", p017)
    assert any(e["alert_level"] == "MAINTENANCE" for e in ev5)
    print("[PASS] 05_sensor_impact_tilt -> MAINTENANCE")

    ev6, _ = run_scenario(clf, "scenarios/06_real_ti60ghz_bed_exit.jsonl", p017)
    assert any(e["alert_level"] == "PRE_ALERT_ORANGE" for e in ev6)
    print(f"[PASS] 06_real_ti60ghz_bed_exit (REAL TI IWR6843 sub-10) -> {[e['voice_id_triggered'] for e in ev6]}")

    ev7, _ = run_scenario(clf, "scenarios/07_real_ti60ghz_fall.jsonl", p017)
    assert any(e["event"] == "fall_confirmed" and e["priority"] == "CRITICAL" for e in ev7)
    print(f"[PASS] 07_real_ti60ghz_fall     (REAL TI IWR6843 sub-10) -> {[(e['event'], e['priority']) for e in ev7]}")

    ev8, _ = run_scenario(clf, "scenarios/08_fast_sit_up_ortho.jsonl", p017)
    assert any(e["voice_id_triggered"] == "VOICE_ORTHO_SLOW" for e in ev8), f"Expected VOICE_ORTHO_SLOW: {ev8}"
    print(f"[PASS] 08_fast_sit_up_ortho (P017) -> {[e['voice_id_triggered'] for e in ev8]}")

    ev9_p12, _ = run_scenario(clf, "scenarios/09_prolonged_agitation.jsonl", p012)
    assert any(e["voice_id_triggered"] == "VOICE_CHECK_DISTRESS" for e in ev9_p12), f"Expected VOICE_CHECK_DISTRESS: {ev9_p12}"
    ev9_p04, _ = run_scenario(clf, "scenarios/09_prolonged_agitation.jsonl", p004, lux_override=40.0)
    assert len(ev9_p04) == 0, f"Expected 0 alerts for autonomous P004: {ev9_p04}"
    print("[PASS] 09_prolonged_agitation -> P012 (Insulin): VOICE_CHECK_DISTRESS | P004 (Autonome): 0 alerts")

    # 4. FastAPI REST + WebSocket + Step-by-Step + Static Audio endpoints
    client = TestClient(app)
    assert client.get("/api/health").json()["patients_loaded"] == 30
    assert client.get("/api/patients").json()["count"] == 30
    assert client.get("/static/audio/manifest.json").status_code == 200
    assert client.get("/static/audio/fr/female/VOICE_ORTHO_SLOW.mp3").status_code == 200
    assert client.get("/static/audio/ar/male/VOICE_CHECK_DISTRESS.mp3").status_code == 200

    # Verify selecting every single patient (P001..P030) works cleanly
    for i in range(1, 31):
        ref = f"P{i:03d}"
        res = client.post(f"/api/patients/{ref}/select", json={"lang": "fr"})
        assert res.status_code == 200 and res.json()["profile"]["patient_ref"] == ref

    assert client.post("/api/patients/P024/select", json={"lang": "es"}).json()["profile"]["lang"] == "es"
    assert client.post("/api/patients/P024/select", json={"lang": "fr"}).json()["profile"]["flags"]["hearing_impaired"] is True
    assert client.post("/api/lux", json={"ambient_lux": 1.8}).json()["is_dark"] is True
    assert client.post("/api/pause-care", json={"duration_sec": 300}).json()["paused"] is True
    assert client.post("/api/resume-care").json()["paused"] is False
    assert client.post("/api/acknowledge").status_code == 200
    vt = client.post("/api/voice-triage", json={"conscious": True, "pain_reported": "hanche droite"}).json()
    assert vt["event"]["audio_retained_bytes"] == 0 and vt["event"]["voice_triage"]["priority"] == "HIGH"

    # Verify live Hendrich II nurse recalculation: P017 (4/16) + male_gender (+1) -> 5/16 High Risk!
    h2_res = client.post(
        "/api/patients/P017/config",
        json={"flags": {}, "hendrich2_items": {"male_gender": True}, "select": False},
    )
    assert h2_res.status_code == 200
    assert h2_res.json()["patient"]["risk_score"] == 5 and h2_res.json()["patient"]["hendrich2"]["high_risk"] is True
    assert client.post("/api/patients/P017/reset-config").json()["patient"]["risk_score"] == 4

    # Verify Nurse Device Setup API: strict_bed_rest triggers immediate alert on SITTING_IN_BED even for P004
    cfg_res = client.post(
        "/api/patients/P004/config",
        json={"flags": {"exit_policy": "strict_bed_rest", "alert_dwell_sec": 0.75, "pager_enabled": True}, "select": True},
    )
    assert cfg_res.status_code == 200 and cfg_res.json()["patient"]["is_customized"] is True
    strict_profile = patients["P004"].to_ram_profile(lang="fr")
    strict_profile.flags["exit_policy"] = "strict_bed_rest"
    strict_profile.flags["alert_dwell_sec"] = 0.75
    ev_strict, _ = run_scenario(clf, "scenarios/03_nocturnal_pre_exit.jsonl", strict_profile)
    assert any(e["event"] == "sit_up_strict_alert" for e in ev_strict), f"Expected sit_up_strict_alert: {ev_strict}"
    rst_res = client.post("/api/patients/P004/reset-config")
    assert rst_res.status_code == 200 and rst_res.json()["patient"]["is_customized"] is False

    # Verify HAS / C.D.A.R. / Hendrich II clinical report endpoints (HTML + real PDF)
    rep_html = client.get("/api/report?lang=fr")
    assert rep_html.status_code == 200 and "Hendrich II" in rep_html.text and "C.D.A.R." in rep_html.text
    rep_pdf = client.get("/api/report/pdf?lang=fr", follow_redirects=False)
    assert rep_pdf.status_code in (200, 307)
    if rep_pdf.status_code == 200:
        assert rep_pdf.content.startswith(b"%PDF-") and len(rep_pdf.content) > 5_000

    # Step-by-step API check
    assert client.post("/api/patients/P017/select", json={"lang": "fr"}).status_code == 200
    play_res = client.post("/api/scenarios/08_fast_sit_up_ortho/play?speed=8.0&step_mode=true")
    assert play_res.status_code == 200 and play_res.json()["step_mode"] is True
    assert client.post("/api/scenarios/pause").status_code == 200
    assert client.post("/api/scenarios/next").status_code == 200
    assert client.post("/api/scenarios/resume?speed=8.0").status_code == 200
    assert client.post("/api/reset").status_code == 200

    with client.websocket_connect("/ws/stream") as ws:
        hello = json.loads(ws.receive_text())
        assert hello["profile"]["patient_ref"] == "P017"
        assert hello["audio_retained_bytes"] == 0
    print("[PASS] Edge FastAPI (30/30 patients, 48 audio clips, step-by-step controls, voice-triage, WS) verified")

    print("\nALL END-TO-END CHECKS PASSED.")


if __name__ == "__main__":
    main()
