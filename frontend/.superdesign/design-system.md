# Design System — Vigilance Chutes (Prototype Hackathon IA Santé)

## Product & Surface Modes
- **Nurse Dashboard (`/`) — Operate Mode**: Night-first obsidian monochrome interface (`#080A0F` canvas, `#11141C` cards) with optional day toggle. Focal metric is the deterministic vigilance `%` index (`tabular-nums`), with surgical crimson (`#EF4444`) reserved exclusively for Level 3 / patient call alerts.
- **Patient Device App (`/appareil/:room`) — Operate Kiosk Mode**: Zero-scroll touch screen (`800×480`, `480×800`, `390×844`) featuring `"Comment vous sentez-vous ?"` (`Bien` / `Moyen` / `Pas bien`), `"Appeler l'équipe"`, `"Répéter"`, and 4 closed alert states.

## Core Tokens
- **Typeface**: Self-hosted `Atkinson Hyperlegible` (`400`, `700`) via `/fonts/*.woff2` (zero CDN).
- **Dark Surfaces**: Canvas `#080A0F` · Card `#11141C` · Card Hover `#171C28` · Nested Well `#181D27`.
- **Semantic Accents**: Calm dot `#34D399` · Watch/Attention `#F59E0B` · Alert `#EF4444` · Confirmed `#818CF8`.
- **Craft Rules**: Full uniform borders (no one-sided accent bars on rounded boxes), themed browser selection/scrollbars, `text-wrap: balance` on headings, zero emojis, zero medical diagnostic claims.
