# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Vanilla HTML/CSS/JS + local Three.js (`src/api/static/vendor/three.min.js`) + 48 pre-generated offline ElevenLabs `.mp3` voice clips (`src/api/static/audio/`), served locally by FastAPI (`src/api/server.py`) over WebSocket (`/ws/stream`) and REST, running 100% offline with zero external CDN or cloud dependencies.

## Users

- **Primary (on stage / pitch):** Hackathon jury (clinicians, hospital directors, engineers) evaluating the end-to-end AI fall-prevention system in 60 seconds without technical clutter.
- **Product end-users represented on screen:**
  1. **Hospital / home patient** in bed (including elderly, cognitively disoriented, visually impaired, and deaf patients such as `P024`) who sees the built-in bedside box screen and floor LED, and hears calm fade-in voice prompts.
  2. **Ward nurse / caregiver** monitoring the Nursing Station (alerts, triage, device health) and tapping bedside controls (*Pause Soins*, *Acquitter*) on the box screen.

## Product Purpose

**Veillance** prevents hospital and post-discharge falls from bed without cameras or cloud servers. It detects bed-exit intent (`LYING` → `SITTING_IN_BED` → `BED_EDGE` → `FAST_SIT_UP` → `STANDING` → `FALL`, plus prolonged `AGITATION`), intervenes locally via dimmable floor LED + built-in bedside screen + contextual voice prompts from a closed 9-action `VOICE_ID` catalog, triages confirmed falls via a 15-second radar-triggered local microphone (`0 bytes` audio retained), and eliminates alarm fatigue through per-patient risk contextualization and automatic caregiver inhibition (`>= 2` radar targets).

## Positioning

Complete lens-free 100% edge fusion (~€150–€250 industrial Raspberry Pi unit, PoE, read-only `OverlayFS`, zero Wi-Fi/cloud required) combining 60 GHz mmWave radar + BH1750 luxmeter + built-in bedside screen + contextual voice brake/triage + anti-silent-failure accelerometer, bridging hospital wards and home discharge with the exact same hardware.

## Operating Context

- **Primary demo stage:** Clean 2-view pitch layout with instant full `FR | EN` toggle (plus `FR / EN / ES / AR` bedside voices & RTL Arabic bedside display):
  - **Left view:** Interactive 3D architectural hospital room (Three.js, free 360° orbit/zoom, dynamic under-bed LED, 3D IMU wall-box tilt), contextual **Step-by-Step presenter bar** (*Étape suivante* / `Space` / `→`, *Continu*, *Rejouer*, hidden at rest), and built-in bedside device screen (*Vue Patient* / *Mode Soignant* with live *Pause soins*, *Acquitter*, and *Choc boîtier / Recalibrer*).
  - **Right view:** Minimal hospital Nursing Station (active decision, color-coded human-readable Alert Log, contextual 15 s voice triage panel shown only when mic is open, device heartbeat/IMU status).
  - **Quiet collapsible demo drawer:** Guided list of 6 numbered pitch scenarios (*Pas à pas* default or *Continu lent*), 100% offline human voice selector (Female/Male across FR/EN/ES/AR with live preview), and folded 30-patient picker (`P001`–`P030`), BH1750 lux slider, civility toggle, and optional TinyML telemetry.

## Capabilities and Constraints

- **100% Offline & Zero External Assets:** Must load with zero internet/CDN fonts or scripts.
- **Privacy by Design:** Zero camera/pixels; zero PII; `civility: null` default; microphone strictly OFF by default (opens only on confirmed fall or `P012` insulin distress, `audio_retained_bytes: 0`).
- **Clinical Guardrails (Deterministic Tier 2):**
  - `P024` (deafness) strictly mutes audio (`VISUAL_ONLY_DEAF`) and relies on high-contrast giant text on the bedside screen + immediate nurse alert.
  - `P012` (insulin + prolonged agitation) triggers `VOICE_CHECK_DISTRESS` without claiming radar detects glucose/sweat.
  - Autonomous low-risk patients (`P004`, `P007`, `P010`, `P016`, `P021`, `P023`, `P029`) and caregiver visits (`>= 2` targets) emit `SILENT_NO_ACTION` (zero false alerts).

## Brand Commitments

- Product name: **Veillance**
- Default interface language: **French (`FR`)**, with `EN` toggle.

## Evidence on Hand

- Real 60 GHz TI IWR6843ISK-ODS TinyML model (`models/radar_posture_model.joblib`, 1.18 MB, trained on 187,534 frames across 11 subjects from `OwenHan10/mm-ADL`, Leave-Subjects-Out validated on unseen `sub-10` & `sub-11`).
- Two real unseen-subject (`sub-10`) TI IWR6843 replay clips (`scenarios/06_real_ti60ghz_bed_exit.jsonl`, `scenarios/07_real_ti60ghz_fall.jsonl`).
- 30 fictitious hackathon patients (`frontend/src/data/patients30.json`; original spreadsheet not redistributed) scored live in `src/patients/scoring.py`.
- 7 clinical simulation scenarios covering all edge cases (`scenarios/01`–`05`, `08`–`09`).
- 48 studio-quality offline ElevenLabs (`eleven_multilingual_v2`) human voice clips covering 4 languages (`FR`, `EN`, `ES`, `AR`) × 2 genders (`Female`, `Male`) × 6 spoken clinical prompts (`5.36 MB` total, 700 ms fade-in).
- Verified jury metrics report (`JURY_METRICS.md`) and 1-click Windows launcher (`start_demo.bat`).

## Product Principles

1. **Calm clarity over dashboard noise:** Every pixel earns its place; technical telemetry lives in a drawer, never fighting clinical comprehension.
2. **Instant legibility for non-technical juries:** A nurse or hospital director must grasp the room posture, the bedside box response, and the nursing station decision within 3 seconds.
3. **Honest hardware feel:** The bedside device screen behaves like a real physical clinical appliance (auto-dimmed in darkness, high-contrast in alert, tactile bedside controls for nurses).
4. **Visible privacy & fail-safety:** Zero pixels, zero retained audio bytes, and accelerometer self-diagnostics are structural facts, not marketing stickers.

## Accessibility & Inclusion

- High-contrast large typography on the bedside screen for deaf (`P024`) and visually impaired (`P015`) elderly patients.
- Color is never the sole status indicator: every alert level pairs clear French clinical labels, icons, and contrast.
