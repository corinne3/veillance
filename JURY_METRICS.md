# Veillance — Fiche de Métriques Vérifiées (Jury & Investisseurs)

> Toutes les mesures ci-dessous proviennent d'exécutions réelles et reproductibles sur le dépôt local (`python -m scripts.verify_pipeline` et évaluation stricte **Leave-Subjects-Out** sur le dataset `OwenHan10/mm-ADL`, sans aucune fuite sur les sujets de test).

---

## 1. Modèle TinyML de Perception 60 GHz (`Module 1` — Architecture v3 Calibrée au Lit)

- **Dataset d'entraînement réel :** `OwenHan10/mm-ADL` (radar millimétrique 60 GHz **TI IWR6843ISK-ODS**, Zenodo DOI `10.5281/zenodo.22405011`).
  - **55 enregistrements**, **11 sujets**, **187 534 trames** alignées (~10,6 Hz).
- **Hypothèse réaliste d'installation hôpital (5 paramètres fixes de la chambre) :**
  - Comme dans toute chambre d'hôpital, le boîtier mural connaît sa **calibration d'installation fixe** `BedZone(x_min, x_max, y_min, y_max, mattress_height_m)` (`config/room_config.json`), effectuée une seule fois à la pose en ~10 secondes.
- **Architecture TinyML 2 étages (`src/ml/features.py`, `train_mm_adl.py`, `inference.py`) :**
  1. **Étage 1 (Encodeur spatial-cinématique calibré au lit) :** `HistGradientBoostingClassifier` sur **58 caractéristiques** — hauteurs normalisées au matelas (`z - z_matelas`), accumulation multi-trames du nuage 3D (`0,85 s`), descripteurs **PCA 3D** (linéarité, planarité, verticalité), géométrie du lit (`distance signée au bord`, `% points sur lit`, `% points près du bord`, détecteur de **jambes pendantes hors matelas**, vitesse de sortie du lit) et trajectoires causales `0,5 s` → `3,0 s`.
  2. **Étage 2 (Filtre temporel causal multi-échelles) :** modèle linéaire calibré (`2 Ko`) entraîné par validation croisée Leave-One-Subject-Out (9-fold OOF sur `sub-01`..`sub-09`) sur **35 descripteurs de trajectoire de probabilités** (`0,5 s`, `1,1 s`, `2,4 s`, `4,7 s` + dérivées).
- **Budget embarqué (Raspberry Pi 4/5 CPU seul, sans GPU) :**
  - **Taille du modèle :** **`1 480,8 Ko` (1,45 Mo)** — sous le budget TinyML de `2 Mo`.
  - **Latence d'inférence CPU :** **`~8,2 ms / trame`** (~120 trames/s, soit > 12× plus rapide que la cadence capteur 10 Hz).

### Validation Leave-Subjects-Out (sujets jamais vus : `sub-10` & `sub-11`, `31 466` trames)

| Classe posturale | Précision (v1 → **v3**) | Rappel (v1 → **v3**) | F1-score (v1 → **v3**) | Détection par épisode (clinique) | Support (trames) |
|---|---:|---:|---:|---:|---:|
| `LYING` (Couché) | 67,7 % → **80,8 %** | 49,2 % → **65,9 %** | 0,570 → **0,725** *(+15,5 pts)* | **110 / 111 (99,1 %)** | 1 848 |
| `SITTING_IN_BED` (Assis) | 50,8 % → **85,7 %** | 62,2 % → **83,8 %** | 0,559 → **0,847** *(+28,8 pts)* | **240 / 244 (98,4 %)** | 4 343 |
| `BED_EDGE` (Bord de lit) | 46,1 % → **69,1 %** | 78,0 % → **89,5 %** | 0,580 → **0,780** *(+20,0 pts)* | **163 / 163 (100,0 %)** | 2 682 |
| `STANDING` (Debout) | 94,7 % → **98,1 %** | 79,8 % → **94,2 %** | 0,867 → **0,961** *(+9,4 pts)* | **370 / 370 (100,0 %)** | 20 042 |
| `FALL` (Chute) | 63,2 % → **80,7 %** | 83,5 % → **94,4 %** | 0,719 → **0,870** *(+15,1 pts)* | **121 / 121 (100,0 %)** | 2 551 |
| **Global (brut trame à trame)** | 80,4 % → **91,5 %** (pond.) | 75,75 % → **90,72 %** (acc.) | 0,770 → **0,909** *(+13,9 pts)* | **100 % chutes & pré-levers** | **31 466** |
| **Moyenne Macro (5 classes)** | — → **82,9 %** | ~70,5 % → **85,6 %** | 0,659 → **0,837** *(+17,8 pts)* | — | — |

> **Fait marquant (Matrice de confusion sur 31 466 trames jamais vues) :** **`0` trame `LYING` classée à tort en `FALL`** sur les 1 848 trames couchées, et **100 % des épisodes** de `FALL` (121/121), `BED_EDGE` (163/163) et `STANDING` (370/370) détectés.
>
> **Remarque clinique & roadmap industrialisation (pour investisseurs) :**
> - En démonstration comme en production, la perception Tier 1 est filtrée par le **cerveau clinique déterministe Tier 2** (`src/orchestrator/engine.py` : vote majoritaire, temps de maintien `dwell`, inhibition soignant `>= 2` cibles) → **0 fausse alarme** sur retournement nocturne, visite soignant et patient autonome (`P004`), et **100 % de détection** sur les chutes et levers à risque.
> - **Déploiement pilote hôpital (prochain palier > 95 % trame à trame) :** canal micro-Doppler respiratoire natif du TI IWR6843 (verrouillage `LYING` même patient totalement immobile) + fine-tuning sur lit médicalisé réel (couette, barrières).

---

## 2. Cohorte clinique des 30 patients — Modèle Hendrich II (`Hackathon_Chutes_30_patients.xlsx`)

- **30 patients chargés et scorés selon l'échelle clinique validée Hendrich II (`0–16 pts`, seuil haut risque `≥ 5`) :**
  - **6 critères sur 8 pré-calculés automatiquement depuis le dataset** (*Confusion/désorientation `+4`*, *Troubles d'élimination `+1`*, *Vertiges/hypotension `+1`*, *Antiépileptiques `+2`*, *Benzodiazépines `+1`*, *Get-Up-and-Go / mobilité `0 / +1 / +3 / +4`*).
  - **2 critères absents du fichier anonymisé complétables en direct par l'infirmière** dans l'onglet *Configuration boîtier* (*Sexe masculin `+1`*, *Dépression symptomatique `+2`*, + résultat réel du test *Get-Up-and-Go*) avec recalcul instantané en RAM.
  - Exemples : **`P003` / `P030`** (`9/16`, Haut risque), **`P024`** (`8/16`, Surdité + Cognitif), **`P020`** (`5/16`, Prégabaline + Déambulateur), **`P017`** (`4/16` + Parkinson/Vertiges, passe à `5/16` dès qu'un critère supplémentaire est renseigné), **`P004`** (`0/16`, Autonome → `0` alerte inutile).
- **Cas critiques couverts sans hallucination (arbre déterministe fermé) :**
  - **Surdité (`P024`) :** audio strictement coupé (`vocal_prompt == None`), bascule automatique sur écran géant haute visibilité + flash visuel + alerte poste.
  - **Présence soignant :** détection `>= 2` cibles radar → inhibition instantanée des alertes pré-lever.
  - **Chute sans réponse (15 s) :** ouverture micro local 15 s → escalade automatique `CRITICAL_RED` en cas de silence.
  - **Auto-diagnostic Fail-Safe :** inclinaison accéléromètre `>= 5°` (ex. choc brancard `14,5°`) → alerte `MAINTENANCE` immédiate.

---

## 3. Voix humaines 100 % hors-ligne & Confidentialité

- **Voix pré-générées (ElevenLabs `eleven_multilingual_v2`) :**
  - **48 fichiers `.mp3` embarqués localement** (`src/api/static/audio/`) = **5,36 Mo** au total.
  - **4 langues** (`Français`, `English`, `Español`, `العربية`) × **2 voix** (`Femme` + `Homme`) × **6 consignes cliniques** validées.
  - **Latence de diffusion :** `0 ms` réseau (100 % offline) avec **fade-in progressif de 700 ms** pour ne pas surprendre le patient.
- **Invariants vie privée & RGPD (vérifiés par tests automatisés) :**
  - **Caméra / image :** `0 pixel` (capteur radar 60 GHz uniquement).
  - **Audio stocké :** **`0 octet`** (`audio_retained_bytes: 0` sur 100 % des événements).
  - **Cloud / Wi-Fi :** `0` dépendance externe (100 % Edge sur Raspberry Pi + `OverlayFS` read-only).
  - **BOM industrielle cible :** `~150–250 €` par boîtier (amorti dès la 1re fracture du col du fémur évitée, coût moyen `10 000–15 000 €+`).
