# Veillance (Guardian 60 GHz) — Prévention Active des Chutes 100 % Edge

> **English summary.** Team project from the Hackathon IA en Santé (Toulouse, 2026), challenge 1: fall prevention. Camera-free, cloud-free bedside device: a 60 GHz radar feeds an on-device TinyML posture model (HistGradientBoosting, 1.45 MB, ~8 ms per frame), and a deterministic clinical engine picks one of 9 closed, pre-recorded voice prompts (no free LLM text in the room). Fictitious patients only. Run `./start_demo.sh` and open http://127.0.0.1:8000/.

> **Hackathon AI for Health** — Système embarqué **sans caméra, sans Cloud et sans Wi-Fi requis** de prévention active des chutes en chambre d’hôpital et à domicile.

**Veillance** combine un radar millimétrique 60 GHz (`TI IWR6843`), un capteur de luminosité ambiante (`BH1750`), un boîtier tactile de chevet avec éclairage LED de guidage, **48 voix humaines multilingues 100 % hors-ligne** (ElevenLabs, fondu progressif `700 ms`), un accéléromètre fail-safe (`IMU`) et un scoring clinique officiel **Hendrich II (`0–16 pts`)** sur 30 dossiers patients.

---

## Sommaire

1. [Vue d’ensemble & Principes cliniques](#1-vue-densemble--principes-cliniques)
2. [Démarrage rapide](#2-démarrage-rapide)
   - [A. Serveur Edge + Démo Web 3D Jury (Python / FastAPI)](#a-serveur-edge--démo-web-3d-jury-python--fastapi)
   - [B. Application Mobile Boîtier Patient & Espace Infirmier (React / PWA)](#b-application-mobile-boîtier-patient--espace-infirmier-react--pwa)
3. [Fonctionnalités principales](#3-fonctionnalités-principales)
4. [Performances vérifiées (TinyML `mm-ADL` & Cohorte 30 patients)](#4-performances-vérifiées-tinyml-mm-adl--cohorte-30-patients)
5. [Architecture du dépôt](#5-architecture-du-dépôt)
6. [Tests & Vérification automatisée](#6-tests--vérification-automatisée)
7. [Documentation complémentaire](#7-documentation-complémentaire)
8. [Équipe & Participants](#8-équipe--participants)

---

## 1. Vue d’ensemble & Principes cliniques

| Pilier | Choix d’architecture |
|---|---|
| **Vie privée & RGPD** | **0 caméra / 0 pixel vidéo** (radar 60 GHz uniquement), **0 Cloud** (exécution 100 % Edge sur Raspberry Pi en `OverlayFS` lecture seule, profil pseudonymisé en RAM uniquement). |
| **Zéro hallucination médicale** | Cerveau clinique déterministe (Tier 2) à **9 actions `VOICE_ID` fermées** et auditables — aucun texte généré librement par LLM en chambre. |
| **Anti-fatigue d’alarme** | Détection de présence soignant (`≥ 2` cibles radar) et *Pause soins* inhibant automatiquement les pré-alertes ; 0 alerte inutile sur retournement nocturne ou patient autonome (`P004`). |
| **Accessibilité universelle** | Mode **Sourd haute visibilité** (`P024` : audio strictement coupé, écran violet très contrasté), typographie `Atkinson Hyperlegible`, support **FR / EN / ES / AR** (avec `dir="rtl"` natif pour l’arabe). |
| **Continuité Hôpital ↔ Domicile** | BOM cible industrielle `~150–250 €` par boîtier autonome, amorti dès la première fracture évitée (`10 000–15 000 €+`). |

---

## 2. Démarrage rapide

### A. Serveur Edge + Démo Web 3D Jury (Python / FastAPI)

#### Lancement 1-clic
- **Linux :** `./start_demo.sh` (crée/utilise `.venv`, vérifie les dépendances, démarre le serveur Edge et ouvre `http://127.0.0.1:8000/`).
- **Windows :** double-cliquez sur `start_demo.bat`.

#### Ligne de commande
```bash
# Linux / macOS
python3 -m venv .venv
source .venv/bin/activate
pip install -r ressource/requirements.txt
python -m src.api.server
```
```powershell
# Windows (PowerShell)
pip install -r ressource/requirements.txt
python -m src.api.server
```
Ouvrez ensuite **`http://127.0.0.1:8000/`**.

---

### B. Application Mobile Boîtier Patient & Espace Infirmier (React / PWA)

L’application dans `frontend/` simule le boîtier de chevet réel au **format paysage smartphone plein écran (PWA)** et fonctionne en **mode hybride** :
- **100 % autonome** sur smartphone (embarque les 30 patients Hendrich II, le moteur clinique et les 48 voix studio ElevenLabs) ;
- **Connectée en direct** au serveur Edge FastAPI (`/api/patients` + `WS /ws/stream`) s’il tourne sur le port `8000`.

```bash
cd frontend
npm ci
npm run dev -- --host 0.0.0.0 --port 5173
```

Routes principales :
- **Boîtier Patient + Espace Infirmier (mobile paysage) :** `http://localhost:5173/boitier` (ou `/appareil/203`)
- **Dashboard mural 20 chambres (`5×4`) :** `http://localhost:5173/`

> **Astuce plein écran sur téléphone :** appuyez sur l’icône **`⛶`** en haut à droite sur Android (Chrome) pour masquer la barre d’adresse et verrouiller le paysage, ou utilisez **Ajouter à l’écran d’accueil** (Android & iOS Safari) pour lancer la PWA en plein écran natif.

---

## 3. Fonctionnalités principales

### Plateforme Edge & Démo Web 3D (`src/`)
- **Chambre d’hôpital 3D interactive (`Three.js` 100 % hors-ligne) :** caméra 360° libre, éclairage jour/nuit piloté par le luxmètre `BH1750`, bandeau LED dynamique sous le lit, écran et bascule 3D IMU du boîtier mural, mannequins anonymes (patient + soignant).
- **Présentation Pas à pas :** pause automatique sur chaque temps fort clinique (`Espace` / `→`), mode *Continu lent*, raccourcis soutenance (`B` Vue Patient / Mode Soignant, `M` Muet).
- **Scoring officiel Hendrich II (`0–16 pts`, seuil haut risque `≥ 5`) :** calculé sur les 30 dossiers Excel (`P001`–`P030`), éditable en direct en RAM, avec export de **rapport clinique A4 PDF** (`HAS / CDAR / Hendrich II`, `src/api/report.py`).
- **Configuration boîtier & Bipeur soignant DECT :** politiques de lever (dont *Alitement strict* déclenchant `sit_up_strict_alert` dès `SITTING_IN_BED`), sonneries médicales Web Audio hors-ligne et mode vibreur.
- **Vrais enregistrements radar TI IWR6843 :** scénarios `06_real_ti60ghz_bed_exit` et `07_real_ti60ghz_fall` issus du dataset `OwenHan10/mm-ADL` (sujet `sub-10` jamais vu à l’entraînement).

### Application Mobile Boîtier & Espace Infirmier (`frontend/`)
- **Écran Boîtier Patient (format paysage zéro scroll) :**
  - Veille nocturne apaisante avec horloge grand format et bouton **« Besoin d’aide ? »**.
  - Réveil contextualisé avec **bandeaux LED réactifs** (ambre, rouge pulsé, violet sourd, blanc doux), **haut-parleur animé** diffusant uniquement les **48 vraies voix studio ElevenLabs offline** (`Lise/Aymeric`, `Melanie/Jerry`, `Daniela/Fernando`, `Leen/Mohsen` — aucune synthèse vocale robotique navigateur).
  - Interaction patient **100 % tactile par boutons** : **Bien / Moyen / Pas bien**, grille des **6 besoins** (*Toilettes, Boire, J’ai mal, Me lever, Confort, Parler*), boutons d’urgence sur chute, **Mode Sourd Haute Visibilité** (`P024`), **Pause soins** et **Maintenance IMU**.
- **Espace Infirmier intégré (Atelier Médical · Bone & Sage, 3 onglets) :**
  1. **Config patient (simplifiée en 3 blocs rapides) :** choix du patient parmi les 30 dossiers + raccourcis, 4 seuils d’alerte sur une ligne (`Dès qu’il s’assoit`, `Bord du lit`, `Une fois debout`, `Chute uniquement`), précautions et aide à la marche en **pilules tactiles 1-clic**, choix langue/voix (*Écouter la voix*), et accordéons repliés pour la grille complète **Hendrich II (`0–16`)**, le dossier médical et le verrouillage d’accès (**Accès direct**, **Appui long**, ou **PIN `1234`**).
  2. **Analytique & Radar 60 GHz :** plan architectural vue de dessus en temps réel, 4 KPIs, contrôle luminosité `BH1750`, courbe d’activité, 8 déclencheurs cliniques et journal horodaté.
  3. **Vue Service (30 lits) :** recherche, filtrage (*Tous*, *Haut risque ≥ 5*, *Modifiés*) et accès au tableau mural.

---

## 4. Performances vérifiées (TinyML `mm-ADL` & Cohorte 30 patients)

Évaluation stricte **Leave-Subjects-Out** sur le dataset réel `OwenHan10/mm-ADL` (TI IWR6843ISK-ODS, 11 sujets, 187 534 trames ; test sur `sub-10` & `sub-11` jamais vus, `31 466` trames) :

| Indicateur | Valeur mesurée |
|---|---|
| **Architecture TinyML v3** | `HistGradientBoosting` (58 features calibrées au lit) + filtre temporel causal 2 Ko |
| **Empreinte modèle** | **`1,45 Mo`** (`1 480,8 Ko`, budget < 2 Mo) |
| **Latence CPU (sans GPU)** | **`~8,2 ms / trame`** (> 12× plus rapide que 10 Hz) |
| **Précision globale / pondérée** | **`90,72 %`** acc. / **`91,5 %`** préc. pond. / **`0,909`** F1 pond. |
| **Détection clinique par épisode** | **`100 %` `FALL` (121/121)** · **`100 %` `BED_EDGE` (163/163)** · **`99,1 %` `LYING` (110/111)** |
| **Faux `FALL` depuis `LYING`** | **`0` / 1 848 trames** |
| **Voix studio offline** | **48 clips `.mp3`** (`FR / EN / ES / AR` × `Femme / Homme` × `6` consignes, `5,36 Mo`, `0 ms` latence réseau) |

Détails complets par classe et matrice de validation dans [`JURY_METRICS.md`](JURY_METRICS.md).

---

## 5. Architecture du dépôt

```text
Hackathon-IA-Health/
├── start_demo.sh / start_demo.bat     # Lanceurs 1-clic Linux / Windows (serveur Edge 8000)
├── config/room_config.json            # Calibration fixe du lit (BedZone 5 paramètres)
├── models/radar_posture_model.joblib  # Modèle TinyML 60 GHz v3 entraîné (1,45 Mo)
├── ressource/
│   └── requirements.txt                   # Dépendances Python Edge
├── scenarios/                         # 9 scénarios JSONL (dont 2 vrais enregistrements TI 60 GHz)
├── scripts/
│   ├── generate_scenarios.py          # Génération des scénarios cliniques
│   └── verify_pipeline.py             # Vérification end-to-end (30 patients, 9 scénarios, API/WS)
├── src/
│   ├── ml/                            # Features 58D calibrées au lit, entraînement & inférence causale
│   ├── patients/scoring.py            # Parseur Excel stdlib + moteur officiel Hendrich II (0–16)
│   ├── orchestrator/engine.py         # Cerveau clinique déterministe Tier 2 (9 VOICE_ID fermés)
│   └── api/                           # FastAPI, WS /ws/stream, rapport PDF A4, UI 3D & 48 MP3 offline
├── frontend/                          # App mobile PWA (React 19 + TypeScript + Vite 6 + Vitest)
│   ├── public/
│   │   ├── audio/                     # 48 voix studio ElevenLabs offline + manifest.json
│   │   ├── fonts/                     # Atkinson Hyperlegible + Schibsted Grotesk (.woff2 locaux)
│   │   └── manifest.webmanifest       # Manifeste PWA plein écran paysage
│   └── src/
│       ├── views/                     # DeviceAppView (Boîtier mobile) & NurseDashboardView (Tableau mural)
│       ├── components/                # NurseSpaceSheet (3 onglets), RadarRoomSvg, RoomGrid, DetailPanel
│       ├── lib/                       # guardianEngine, guardianStore, studioAudio, fullscreen, rules
│       └── data/patients30.json       # 30 patients pré-scorés Hendrich II pour mode autonome
├── PRODUCT.md                         # Vision produit, modèle économique & conformité RGPD/MDR
├── DESIGN.md                          # Système de design « Atelier Médical · Bone & Sage »
├── JURY_METRICS.md                    # Fiche complète de métriques vérifiées
└── doc_technique_scientifique.md      # Documentation technique & scientifique détaillée
```

---

## 6. Tests & Vérification automatisée

### Pipeline Python (30 patients, 9 scénarios, API & WebSocket)
```bash
python -m scripts.verify_pipeline
```

### Application Mobile & Frontend (Vitest + Build TypeScript/Vite)
```bash
cd frontend
npm test
npm run build
```

---

## 7. Documentation complémentaire

- [`PRODUCT.md`](PRODUCT.md) — Proposition de valeur, ROI hospitalier/domicile, concurrence et trajectoire réglementaire (CE / MDR).
- [`JURY_METRICS.md`](JURY_METRICS.md) — Résultats Leave-Subjects-Out `mm-ADL`, latences CPU et invariants de confidentialité.
- [`DESIGN.md`](DESIGN.md) — Charte graphique **Atelier Médical · Bone & Sage** et règles d’ergonomie.
- [`doc_technique_scientifique.md`](doc_technique_scientifique.md) — Fondements scientifiques, traitement du signal radar 60 GHz et architecture complète.
- [`frontend/BACKEND_INTEGRATION.md`](frontend/BACKEND_INTEGRATION.md) — Contrat d’intégration REST / WebSocket du frontend.

---

## 8. Équipe & origine

Projet réalisé en équipe de 6 lors du Hackathon IA en Santé (Toulouse, 2026), défi 1 « prévention des chutes ». Code publié à titre de démonstration ; aucune donnée réelle de patient.

## 9. Données et crédits

- **Patients** : 30 profils entièrement fictifs issus du sujet du hackathon (aucune donnée réelle), conservés au format JSON (`frontend/src/data/patients30.json`) et re-scorés en Hendrich II au démarrage. Le tableur d'origine n'est pas redistribué.
- **Radar** : dataset mm-ADL (Han, Wang & Bolic, 2026, CC BY 4.0), https://doi.org/10.5281/zenodo.22405011 — utilisé pour l'entraînement et les scénarios `06`/`07`.
- **Voix** : générées avec ElevenLabs.
- **Three.js** (MIT), polices Atkinson Hyperlegible et Schibsted Grotesk (SIL OFL).
