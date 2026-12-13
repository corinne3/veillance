# Design System — Veillance (Atelier Médical · Bone & Sage)

## Visual World
European domestic-clinical precision appliance inspired by Braun / Withings medical hardware: warm alabaster-bone surfaces, deep anodized slate chassis, botanical medical sage for calm/primary actions, crisp 1 px warm hairlines, and zero neon or drop-shadow noise.

## Palette Tokens
| Role | Token | Hex | Usage |
|---|---|---|---|
| Ground | `--ground` | `#F4F2EC` | Main page ground & left room column |
| Elevated Panel | `--panel` | `#FAF8F4` | Right nursing station & simulation drawer |
| Stage (Day) | `--stage` | `#EAE6DC` | Architectural 3D room stage & edge footer |
| Stage (Dusk < 10 lux) | `--stage-dusk` | `#DED8CB` | Automatic BH1750 night-mode stage tint |
| Hairline | `--hairline` | `#DDD8CE` | 1 px structural dividers |
| Hairline Strong | `--hairline-strong` | `#C9C2B5` | Button borders & stage framing |
| Ink Primary | `--ink` | `#1C242B` | Headings, values, primary copy |
| Ink Secondary | `--ink-2` | `#46515C` | Clinical descriptions & labels |
| Ink Muted | `--ink-muted` | `#64707C` | Secondary metadata & units |
| Shell / Header | `--shell` | `#1C242B` | 56 px top bar & drawer header |
| Device Bezel | `--bezel` | `#161B20` | Recessed bedside hardware front screen |
| Sage (Calm / Primary) | `--sage` | `#2D6A5B` | Primary CTA, standby calm state, focus rings |
| Amber (Pre-Exit) | `--amber` | `#B45309` | `PRE_ALERT_ORANGE`, `BED_EDGE`, `FAST_SIT_UP` |
| Crimson (Critical Fall) | `--crimson` | `#B91C1C` | `CRITICAL_RED`, `FALL`, active triage alert |
| Plum (Deaf / Maint.) | `--plum` | `#6D28D9` | `VISUAL_ONLY_DEAF` (`P024`), `MAINTENANCE`, caregiver |

## Typography
- **Primary Face:** `Schibsted Grotesk` (self-hosted variable `.woff2` under `src/api/static/fonts/`, 100% offline, full French diacritics).
- **Data / Codes:** System monospace with `font-variant-numeric: tabular-nums` strictly for `VOICE_ID` codes, confidence percentages, IMU degrees, and lux readouts.
- **Scale:** `h1` 21 px (800, -0.025 em), bedside screen headline 22 px (800), active decision `h2` 19 px (800), body 14 px (400), metadata 11.5–12.5 px.

## Layout & Component Discipline
- **First Viewport:** 56 px deep-slate header (with `FR | EN` toggle, quick audio mute button, and `Démonstrations` primary CTA) + 2-column split (interactive 3D hospital room + contextual Step-by-Step presenter bar + recessed bedside device screen / minimal Nursing Station) + 36 px edge footer. Responsive across `390×844` mobile, `1280×720` projector, `1440×900`, and `1920×1080`.
- **Zero Clutter:** Contextual controls (Step-by-Step bar, 15 s Voice Triage panel, `Acquitter` button) stay hidden at rest. Guided pitch demos, offline ElevenLabs human voice controls (`FR/EN/ES/AR` × Female/Male), 30-patient picker, BH1750 lux slider, and optional TinyML telemetry live inside a native light-dismiss `<dialog class="sim-drawer">`, closed by default.
- **Structural Rules:** Full borders + subtle surface tints (no one-sided accent bars on rounded boxes), no eyebrow kickers above headings, no nested cards, authored 1.75 px stroke inline SVG icons only (zero emoji), automatic `dir="rtl"` for Arabic bedside copy.
