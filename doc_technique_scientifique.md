# Documentation Technique & Scientifique — Système Hybride de Prévention Pré-Chute par Radar mmWave 60 GHz

**Version :** 1.0 (Prototype Hackathon MCO / HAD)  
**Architecture :** Edge TinyML (Capteur TI IWR6843ISK-ODS + Raspberry Pi) & Moteur Clinique Déterministe  

---

## 1. Problématique Clinique & Positionnement Scientifique
### 1.1 Enjeux de la prévention des chutes en MCO et HAD
La chute du patient hospitalisé ou suivi en Hospitalisation à Domicile (HAD) constitue un événement indésirable grave majeur, particulièrement concentré durant la période nocturne (levers non assistés vers les sanitaires, désorientation temporo-spatiale, iatrogénie sédative ou diurétique). Au-delà du traumatisme immédiat (fracture du col du fémur, dont le coût moyen de prise en charge dépasse $10\,000\text{–}15\,000\text{ €}$, traumatisme crânien), chaque chute accélère la perte d'autonomie et alourdit la durée de séjour.

Les dispositifs de surveillance conventionnels reposent majoritairement sur une **logique réactive post-impact** : l'alerte n'est émise qu'une fois le patient au sol. L'objectif scientifique et clinique de ce système est de déplacer la fenêtre d'intervention vers une **temporisation proactive pré-lever (`BED_EDGE`)**, en détectant l'intention de sortie du lit avant la verticalisation complète afin de sécuriser le patient (guidage vocal/visuel apaisant) et de prévenir l'équipe soignante à temps.

### 1.2 État de l'art et limites des capteurs existants
Trois familles technologiques dominent actuellement la surveillance en chambre, chacune présentant des verrous structurels :
* **Capteurs portés (bracelets, pendentifs, accéléromètres) :** Leur efficacité en conditions réelles est fortement limitée par une faible observance (« syndrome de la table de nuit » : oubli après la toilette ou refus par les patients confus). Sur le plan physique, ils échouent fréquemment sur les glissements lents hors du lit et restent cantonnés à une détection post-chute.
* **Capteurs optiques (caméras RGB, infrarouge ou de profondeur) :** Bien que riches en information géométrique, ils induisent une atteinte directe à l'intimité du patient (soins d'hygiène, déshabillage), entraînent un rejet fréquent des usagers comme des soignants, et imposent des contraintes RGPD lourdes liées au traitement d'images biométriques.
* **Lits médicalisés instrumentés (capteurs de charge/pression) :** Fiables sur la détection de sortie de lit, ils exigent un renouvellement coûteux du parc matériel ($3\,000\text{ €}$ à $4\,500\text{ €}$ par lit) et restent inadaptés au déploiement rapide en HAD sur une literie standard.

### 1.3 Proposition de valeur : l'approche Radar 60 GHz *Privacy by Design*
Notre solution associe un **capteur radar millimétrique 60 GHz sans contact (TI IWR6843ISK-ODS)** à un **moteur clinique symbolique déterministe** embarqué en *Edge*. Cette approche résout simultanément les verrous cliniques, éthiques et économiques :
* **Détection passive sans contact & insensible à l'obscurité :** Le radar fonctionne à travers les vêtements et draps légers, de jour comme de nuit sans éclairage intrusif, sans rien demander à porter au patient.
* ***Privacy by Design* native (`0 pixel`) :** Le capteur ne produit aucune image optique, mais uniquement des coordonnées 3D anonymes et des vitesses radiales Doppler.
* **Contextualisation médicale (Hendrich II) :** Contrairement aux détecteurs de mouvement génériques, chaque alerte est modulée par le profil clinique pseudonymisé du patient, réduisant drastiquement la fatigue d'alarme des soignants.

---

## 2. Architecture Matérielle & Logicielle (Edge-Native)
### 2.1 Topologie matérielle du boîtier chambre
Le système repose sur une architecture décentralisée (*Edge Computing*) conçue pour être déployée sans travaux d'infrastructure aussi bien en service hospitalier de soins aigus (MCO) qu'en Hospitalisation à Domicile (HAD) :

* **Capteur radar millimétrique 60 GHz (TI IWR6843ISK-ODS) :** Capteur FMCW (*Frequency-Modulated Continuous Wave*) à large champ de vision (3 émetteurs / 4 récepteurs) positionné à une hauteur nominale de **$1,50\text{ m}$** face au lit. Il acquiert entre **$10$ et $21,25\text{ trames/s}$** et fournit nativement les coordonnées spatiales 3D $(X, Y, Z)$ ainsi que la vitesse radiale par effet Doppler sans aucune capture optique.
* **Unité de calcul embarquée (Raspberry Pi 4 / 5) :** Exécute localement l'intégralité de la chaîne de traitement (extraction des descripteurs, inférence TinyML monocœur en $< 1\text{ ms/trame}$, moteur de règles cliniques et mémoire temporelle) sans nécessiter de GPU ni de connexion cloud permanente.
* **Actionneurs locaux de temporisation :**
  * *Haut-parleur directionnel (sortie audio locale) :* Diffusion de messages vocaux apaisants et personnalisés dès la détection d'une intention de lever à risque.
  * *Ruban LED basse consommation au sol (pilotage GPIO) :* Balisage lumineux progressif du chemin vers les sanitaires et canal d'alerte visuel exclusif pour les patients malentendants.
* **Connectivité & Résilience hors-ligne (*Offline-First*) :** Liaison série USB/UART entre le radar et le Raspberry Pi ; remontée des alertes graduées vers le poste soignant via réseau local sécurisé (HTTP REST `POST /api/radar/frame` ou MQTT). En cas de coupure Wi-Fi ou internet, la détection de posture et la temporisation en chambre restent **100 % opérationnelles**.
* **Coût matériel maîtrisé :** Architecture estimée entre **150 € et 250 €** par unité complète, contre $3\,000\text{ €}$ à $4\,500\text{ €}$ pour un lit médicalisé connecté équipé de capteurs de charge.

```text
┌─────────────────────────┐   USB / UART (10–21 Hz)   ┌──────────────────────────────────────────┐
│ Capteur Radar 60 GHz    │ ────────────────────────► │ Raspberry Pi (Unité Edge Chambre)        │
│ TI IWR6843ISK-ODS       │   Nuage 3D + Doppler      │  1. Normalisation repère sol (+1,50 m)   │
└─────────────────────────┘                           │  2. Extraction 58 features calibrées     │
                                                      │  3. Inférence TinyML (< 2 Mo)            │
┌─────────────────────────┐   GPIO / Audio local      │  4. ClinicalOrchestrator (Hendrich II +  │
│ Actionneurs Chambre     │ ◄──────────────────────── │     lissage temporel + détection soignant│
│ • Voix apaisante        │   Temporisation locale    └────────────────────┬─────────────────────┘
│ • Balisage LED au sol   │                                                │ Wi-Fi / LAN sécurisé
└─────────────────────────┘                                                ▼ (Alertes graduées + Zero-PII)
                                                      ┌──────────────────────────────────────────┐
                                                      │ Poste Soignant / Télésuivi HAD           │
                                                      │ • Alerte explicable & niveau d'urgence   │
                                                      └──────────────────────────────────────────┘
```

### 2.2 Format de trame, Chaîne d'inférence API & Mode Replay
Pour découpler l'acquisition matérielle de l'intelligence clinique et permettre des tests reproductibles sans capteur physique, chaque trame est normalisée sous un format JSON unifié transmis au service local via l'endpoint `POST /api/radar/frame` :
* **Nuage de points 3D & Cinématique :** liste des échos radar filtrés (`target_id` $\in [0, 252]$) contenant les coordonnées spatiales $(X, Y, Z)$ en mètres dans le repère sol, la vitesse radiale Doppler (`velocity`, en $\text{m/s}$) et le rapport signal/bruit (`snr`).
* **Contexte multi-cibles & Environnement :** nombre de personnes suivies simultanément (`num_targets`, utilisé pour l'inhibition soignant dès $\ge 2$ cibles), luminosité ambiante (`ambient_lux`, seuil nocturne à $10,0\text{ lux}$), état de santé capteur (`heartbeat_ok`) et inclinaison mesurée par l'accéléromètre interne (`imu_tilt_deg`).

À réception de chaque trame ($10\text{ Hz}$), le pipeline logiciel exécute séquentiellement :
1. L'extraction des **58 descripteurs calibrés au lit** (`RadarFeatureExtractor`) et l'inférence **TinyML à 2 étages** (Module 1) produisant la posture et son vecteur de probabilités.
2. L'évaluation déterministe par **`ClinicalOrchestrator`** (Module 2) croisant posture, historique temporel, environnement et `PatientProfile` en RAM.
3. La diffusion temps réel vers les actionneurs en chambre et le tableau de bord soignant via WebSocket.

Enfin, un **mode *Replay* déterministe** permet de rejouer à cadence réelle des scénarios cliniques enregistrés au format JSONL (retournement nocturne calme, visite soignant, lever brusque orthostatique, chute sans réponse, choc boîtier à $14,5^\circ$, ainsi que des séquences réelles issues du capteur TI 60 GHz), garantissant la reproductibilité intégrale des métriques et de la démonstration.


## 3. Module 1 : Perception Cinématique par IA Statistique (*TinyML*)
### 3.1 Jeu de données de référence (`mm-ADL`) & Préparation des données (`mm_adl_loader.py`)

Le modèle de reconnaissance posturale est entraîné et évalué sur le jeu de données public **[OwenHan10/mm-ADL](https://github.com/OwenHan10/mm-ADL)** (DOI Zenodo : `10.5281/zenodo.22405011`), constitué d'enregistrements réels acquis par un radar millimétrique 60 GHz **Texas Instruments IWR6843ISK-ODS** auprès de **11 participants pseudonymisés (`sub-01` à `sub-11`)** répartis sur **55 séquences continues** dans un environnement intérieur contrôlé de $4\text{ m} \times 8\text{ m}$ (cadence native : $\approx 21,25\text{ Hz}$).

Chaque enregistrement est structuré autour de trois fichiers synchronisés :
1. **`radar_data.csv` :** Observations brutes du nuage de points 3D $(X, Y, Z)$, vitesse radiale Doppler (`velocity`) et rapport signal/bruit (`snr`).
2. **`frame_labels.csv` :** Annotations d'activités issues des caméras de référence.
3. **`timestamps.csv` :** Table de correspondance temporelle Unix permettant de projeter les étiquettes caméra sur les trames radar.

**Justification scientifique et technique du choix de `mm-ADL` :**
* **Pertinence biomécanique pour le milieu hospitalier :** Les protocoles expérimentaux couvrent précisément les transitions critiques d'une chambre MCO ou HAD (transitions lit/coucher, assis/debout, marche libre, chutes et immobilisation au sol).
* **Liberté de segmentation temporelle :** Les séquences sont livrées en continu sans pré-découpage imposé, ce qui permet d'implémenter notre propre fenêtrage causal multi-échelle ($0,5\text{ s}$ à $4,7\text{ s}$) et d'appliquer une validation stricte *Leave-Subjects-Out* sans fuite de données entre fenêtres adjacentes.
* **Conformité *Privacy by Design* :** Aucune vidéo RGB synchronisée n'est incluse dans le jeu de données ; l'apprentissage repose exclusivement sur des nuages de points anonymes.

**Pipeline de chargement, alignement et structuration (`mm_adl_loader.py`) :**
* **Alignement temporel par intervalles (`_load_label_intervals`) :** Reconstruction des intervalles continus $[t_{\text{début}}, t_{\text{fin}}[$ par correspondance entre `frame_labels.csv` et `timestamps.csv`, avec tri chronologique strict, exclusion des intervalles incohérents ($t_{\text{fin}} \le t_{\text{début}}$), suppression des segments annotés `DELETE` et arrêt à la balise `END`.
* **Filtrage des cibles & robustesse CSV :** Conservation exclusive des échos suivis (`target_id` compris entre $0$ et $252$), ignorance des lignes CSV malformées ou tronquées, et sous-échantillonnage temporel d'un facteur `stride = 2` ($\approx 10,6\text{ FPS}$, porté à `stride = 6` sur `protocol-walk` pour limiter le déséquilibre de la classe marche).
* **Conversion vers le repère sol :** Translation verticale de $+1,50\text{ m}$ (`MM_ADL_SENSOR_HEIGHT_M`, correspondant à la hauteur nominale du trépied radar à $0^\circ$ d'inclinaison) et bornage de la hauteur $Z$ dans l'intervalle $[0,02\text{ m} ; 2,50\text{ m}]$.
* **Mapping vers 5 classes cliniques (`MM_ADL_TO_CLINICAL`) :** Projection stricte de 9 étiquettes de référence vers 5 états opérationnels (les classes marginales non mappées comme `Kneeling-*` étant écartées) :
  1. `LYING` : `LayBed-Stationary` (patient allongé au lit).
  2. `SITTING_IN_BED` : `Sit-Stationary`, `Transition-Stand-to-Sit`, `Transition-Sit-to-LayBed` (posture assise ou retour au calme dans le lit).
  3. `BED_EDGE` : `Transition-LayBed-to-Sit`, `Transition-Sit-to-Stand` (redressement actif et intention de lever).
  4. `STANDING` : `Walking` (patient debout ou en déplacement).
  5. `FALL` : `Falling`, `LayFloor-Stationary` (chute et immobilisation au sol).
### 3.2 Calibration Spatiale & Ingénierie des Descripteurs (*Feature Engineering* v3)
Afin d'assurer une généralisation immédiate d'une chambre à l'autre sans réentraînement, l'architecture repose sur une **calibration fixe de la zone lit (`BedZone`)** définie par **5 paramètres statiques** enregistrés dans `config/room_config.json` lors de la pose du boîtier mural ($10\text{ secondes}$ à l'installation) :

$$\text{BedZone} = \big(x_{\min},\; x_{\max},\; y_{\min},\; y_{\max},\; z_{\text{matelas}}\big)$$

Sur les données `mm-ADL`, ces coordonnées sont estimées uniquement à partir de la médiane spatiale des séquences `LayBed-Stationary` de chaque salle (`calibrate_room_bed_zones`), sans jamais exposer les étiquettes des autres postures. Pour les démonstrations en temps réel, une translation rigide pure (`_rigidly_align_frame`) projette les nuages de points dans le repère de la chambre cible sans aucune déformation du signal physique.

À chaque trame, `RadarFeatureExtractor` calcule **58 descripteurs calibrés au lit** répartis en quatre familles :
* **Élévation relative au matelas & profil vertical :** Hauteur normalisée par rapport au plan du matelas ($z - z_{\text{matelas}}$) et percentiles de distribution verticale (`z_p10` à `z_p90`).
* **Nuage 3D accumulé ($0,85\text{ s}$) & Analyse en Composantes Principales (ACP 3D) :** Agrégation glissante sur $0,85\text{ s}$ pour pallier la faible densité instantanée du radar ($\approx 15\text{ points/trame}$) et extraction des axes principaux d'inertie afin de discriminer un buste vertical (`SITTING_IN_BED` / `BED_EDGE`) d'un corps horizontal (`LYING` / `FALL`).
* **Descripteurs spatiaux liés à l'emprise du lit :** Distance signée au bord du lit le plus proche, proportion de points situés à l'intérieur de `BedZone` (`in_bed_ratio`), détecteur spécifique de jambes pendantes hors du matelas (*dangling-legs detector* pour `BED_EDGE`) et composante de vitesse perpendiculaire de sortie de lit.
* **Cinématique Doppler & trajectoires causales ($0,5\text{ s}$ à $3,0\text{ s}$) :** Fusion de la vitesse radiale Doppler mesurée nativement par le capteur ($v$) et de la vitesse verticale calculée $\frac{\Delta Z}{\Delta t}$ pour éliminer tout angle mort géométrique.

---

### 3.3 Architecture TinyML à Deux Étages (*Two-Stage Causal Pipeline*)
Pour combiner précision instantanée sur des transitions brèves (`FALL` $\approx 1,27\text{ s}$, `BED_EDGE` $\approx 1,59\text{ s}$) et stabilité temporelle sans latence excessive, le classifieur (`train_mm_adl.py`) enchaîne deux étages strictement causaux :

| Étage | Algorithme & Hyperparamètres | Entrée / Sortie | Rôle dans le pipeline |
| :--- | :--- | :--- | :--- |
| **Étage 1 : Perception spatiale-cinématique** | `HistGradientBoostingClassifier` (`max_iter=180`, `max_leaf_nodes=31`, `max_depth=9`, `learning_rate=0.06`, `min_samples_leaf=35`, $L_2 = 2,0$) | **58 features** $\rightarrow$ vecteur de probabilités brutes $p_t \in \mathbb{R}^5$ | Estime la posture instantanée selon les distributions naturelles des classes. |
| **Étage 2 : Filtre temporel multi-échelle** | `StandardScaler` + `LogisticRegression` (`C=0.2`, `class_weight="balanced"`) entraîné en validation croisée *Out-Of-Fold* (`GroupKFold`, $k=9$) | **Trajectoire 35D** $Z_t$ $\rightarrow$ probabilités lissées et décision finale | Stabilise les transitions et maximise la sensibilité sur les classes critiques (`FALL`, `BED_EDGE`). |

Le vecteur d'entrée de l'Étage 2 ($Z_t \in \mathbb{R}^{35}$) est construit indépendamment sur chaque enregistrement continu (zéro fuite inter-séquences) à partir des moyennes causales $\bar{p}_w$ sur $w \in \{5, 12, 25, 50\}$ trames (soit de $\approx 0,5\text{ s}$ à $\approx 4,7\text{ s}$ à $10,6\text{ FPS}$) et de leurs gradients temporels :

$$Z_t = \Big[ p_t,\; \bar{p}_{5},\; \bar{p}_{12},\; \bar{p}_{25},\; \bar{p}_{50},\; (\bar{p}_{5} - \bar{p}_{25}),\; (\bar{p}_{12} - \bar{p}_{50}) \Big]$$

---

### 3.4 Protocole de Validation *Leave-Subjects-Out* & Performances Embarquées
Afin d'exclure toute fuite de données liée à la morphologie individuelle ou à l'overlap des fenêtres temporelles, l'évaluation suit un protocole strict **Leave-Subjects-Out** :
* **Ensemble d'entraînement :** 9 participants (`sub-01` à `sub-09`), utilisés à la fois pour l'entraînement de l'Étage 1 et la génération des prédictions *Out-Of-Fold* alimentant l'Étage 2.
* **Ensemble de test inédit :** 2 participants totalement écartés de tout apprentissage et calibration (`sub-10` et `sub-11`).

Les performances sont évaluées selon trois axes complémentaires :
1. **Précision trame par trame et par épisode clinique :** Mesure de l'accuracy globale, du score *Macro-F1* et du rappel sur les états critiques (les validations de référence sur sujets inédits atteignent **85,3 % d'accuracy globale** et **97,6 % de rappel** sur la détection au sol), complétée par une évaluation au niveau des épisodes continus (`_evaluate_events`, durée minimale $5\text{ trames}$ avec tolérance de $\pm 15\text{ trames}$ soit $\approx 1,4\text{ s}$).
2. **Contraintes matérielles Raspberry Pi (*TinyML Budget*) :** L'ensemble sérialisé (`radar_posture_model.joblib`, incluant les deux étages) occupe **moins de $2\text{ Mo}$** ($< 2048\text{ Ko}$) et s'exécute en **moins de $1\text{ ms/trame}$** sur un seul cœur CPU, garantissant un fonctionnement temps réel à $10\text{–}20\text{ Hz}$ sans accélérateur graphique.
3. **Explicabilité physique :** Les variables dominantes du modèle reposent directement sur des grandeurs biomécaniques interprétables par les soignants : vitesse verticale ($\frac{\Delta Z}{\Delta t}$), élévation relative au matelas, distance signée au bord du lit et vitesses Doppler radiales.
--- 

## 4. Module 2 : Moteur Clinique Symbolique & Scoring Dynamique
### 4.1 Fondement médical : l'échelle validée Hendrich II (`scoring.py`)
Contrairement aux approches purement statistiques qui traitent tous les patients de manière uniforme, le système intègre l'**échelle clinique validée Hendrich II** (*Hendrich II Fall Risk Model*), spécifiquement conçue et validée pour les unités de soins aigus (MCO) et adaptée au suivi en HAD. Par rapport aux échelles alternatives (Morse, STRATIFY ou Tinetti), Hendrich II présente trois avantages décisifs pour une automatisation temps réel :
1. Elle pondère explicitement les facteurs **intrinsèques aigus** (confusion, vertiges, troubles d'élimination) et la **iatrogénie médicamenteuse nocturne** (benzodiazépines, antiépileptiques).
2. Elle s'appuie sur un **score borné de $0$ à $16$ points** avec un seuil de haut risque cliniquement établi à **$\ge 5$ points** (`HENDRICH2_HIGH_RISK_THRESHOLD = 5`).
3. Elle intègre une composante fonctionnelle dynamique (test *Get-Up-and-Go*) directement observable par cinématique radar.

Dans `src/patients/scoring.py`, la fonction `compute_hendrich2_from_items` évalue les **8 critères officiels** selon leur pondération exacte :

| Critère Hendrich II | Pondération | Source dans le prototype (`Hackathon_Chutes_30_patients.xlsx`) |
| :--- | :---: | :--- |
| Confusion / désorientation / impulsivité | **+4** | Pré-calculé automatiquement depuis le DPI |
| Dépression symptomatique | **+2** | Pré-calculé si mentionné / **éditable en direct par l'infirmière** |
| Troubles d'élimination (nycturie, incontinence, diurétiques) | **+1** | Pré-calculé automatiquement depuis le DPI |
| Vertiges / hypotension orthostatique | **+1** | Pré-calculé automatiquement depuis le DPI |
| Sexe masculin | **+1** | Absent du fichier anonymisé / **éditable en direct par l'infirmière** |
| Administration d'antiépileptiques | **+2** | Pré-calculé automatiquement depuis les traitements |
| Administration de benzodiazépines | **+1** | Pré-calculé automatiquement depuis les traitements |
| Test *Get-Up-and-Go* (capacité de lever) | **0 / +1 / +3 / +4** | Estimé depuis l'aide à la mobilité (canne `+1`, déambulateur/béquilles `+3`, aide humaine `+4`) |

À partir du score brut Hendrich II et du profil clinique, `derive_risk_level` projette chaque patient sur **3 niveaux de risque opérationnels (`risk_level` $\in \{1, 2, 3\}$)** qui gouvernent la sensibilité du boîtier en chambre :
* **Niveau 3 (Haut risque) :** `score >= 5`, ou `score >= 4` combiné à un antécédent de chute / hypotension orthostatique / surdité, ou présence d'un déficit auditif (`hearing_impaired`) ou cognitif (`cognitive_impairment`).
* **Niveau 2 (Risque modéré) :** `score` $\in [2, 4]$, ou présence d'au moins un drapeau clinique actif (sédation, diurétique, insuline, déficit visuel, aide à la mobilité), ou antécédent de chute documenté.
* **Niveau 1 (Risque faible) :** `score` $\in \{0, 1\}$ sans aucun drapeau clinique ni antécédent de chute ; le boîtier adopte alors une politique `exit_policy = "fall_only"` (zéro alerte de lever, surveillance exclusive des chutes).

---

### 4.2 Extraction automatisée depuis le DPI & Drapeaux cliniques (`flags`)
Pour garantir une exécution **100 % déterministe, reproductible et sans hallucination** (sans appel à un LLM pour l'interprétation médicale), l'extraction des facteurs de risque repose sur une normalisation Unicode NFKD avec repli ASCII (`_norm`) suivie d'un appariement lexical contrôlé sur les champs structurés du DPI (`antecedents`, `treatments`, `medical_history`, `reason`, `mobility_raw`, `lifestyle`, `caregiver_note`).

Au-delà du score Hendrich II, ce parseur génère un dictionnaire pseudonymisé de **drapeaux d'action au lit (`flags`)** embarqué dans le `PatientProfile` en RAM :
* **Iatrogénie nocturne :** `sedative_active` (benzodiazépines telles que lorazépam, oxazépam, alprazolam, diazépam, bromazépam, zopiclone, ainsi que tramadol et prégabaline), `diuretic_active` (furosémide, indapamide, nycturie) et `insulin_risk` (insuline, risque d'hypoglycémie nocturne).
* **Vulnérabilités physiologiques & sensorielles :** `ortho_hypotension` (vertiges, hypotension orthostatique, anémie), `cognitive_impairment`, `hearing_impaired` (surdité), `visual_impairment` (glaucome, latanoprost, port de lunettes) et `mobility_aid` (`aide_humaine`, `deambulateur`, `bequilles`, `canne`).
* **Paramètres de temporisation :** `exit_policy` (`"fall_only"` ou `"bed_edge"`) et temps de maintien requis avant alerte `alert_dwell_sec` (**$1,0\text{ s}$** pour le niveau 3 contre **$1,8\text{ s}$** pour les niveaux inférieurs).

---

### 4.3 Couplage cinématique Radar ↔ Moteur Clinique (`ClinicalOrchestrator`)
Le Module 2 (`src/orchestrator/engine.py`) assure une séparation stricte des responsabilités : le modèle TinyML (Module 1) fournit une perception physique agnostique, tandis que `ClinicalOrchestrator` applique des garde-fous symboliques déterministes combinant **Posture $\times$ Géométrie lit $\times$ Environnement (`ambient_lux`) $\times$ Profil patient (`flags`)** :

1. **Contextualisation spatiale au lit :** La prédiction brute est affinée à l'aide de la distance signée au bord du lit (`bed_edge_signed_dist`) et de la hauteur haute du nuage (`z_p90`). Une posture assise détectée à proximité ou au-delà du bord du matelas (`bed_edge_signed_dist >= -0.20`) est immédiatement qualifiée en `BED_EDGE` ; inversement, une posture basse confinée au centre du lit (`bed_edge_signed_dist < -0.25` et `z_p90 < 0.95`) est maintenue en `LYING` afin d'éviter qu'un mouvement d'agitation couché ne déclenche une fausse alerte de lever.
2. **Lissage temporel & temps de maintien (`dwell_s`) :** Une fenêtre glissante de vote majoritaire (`_vote_window`) stabilise les transitions brèves, tout en autorisant un contournement immédiat (*pass-through*) lorsqu'une chute est détectée avec une confiance $\ge 0,80$.
3. **Détecteurs cinématiques haute précision :**
   * **`FAST_SIT_UP` (lever brusque) :** Détecte un redressement rapide `LYING` $\rightarrow$ `SITTING_IN_BED`/`BED_EDGE` caractérisé par $\Delta z_{0,5\text{s}} \ge 0,28\text{ m}$ ou $v_{z,\max} \ge 0,50\text{ m/s}$ (mémorisé pendant $4,0\text{ s}$). Chez un patient présentant `ortho_hypotension` ou `hearing_impaired`, ce motif déclenche une temporisation immédiate sans attendre la fin du délai `dwell`.
   * **`AGITATION` prolongée :** Distingue les retournements nocturnes physiologiques (brefs, $< 2,5\text{ s}$, ignorés) d'une agitation soutenue en position couchée ($v_{\text{rad, p90}} \ge 0,24\text{ m/s}$ maintenue $\ge 3,5\text{ s}$).
4. **Objectivation dynamique du *Get-Up-and-Go* :** L'enregistrement horodaté des épisodes `BED_EDGE` et des tentatives répétées de redressement nocturne fournit au personnel soignant une mesure objective de l'instabilité posturale, permettant d'actualiser l'item *Get-Up-and-Go* du score Hendrich II directement depuis l'interface de configuration.

---

### 4.4 Règles de sécurité, Hiérarchie de priorité & Inhibition anti-fausses alertes
À chaque trame ($10\text{ Hz}$), `ClinicalOrchestrator` évalue un arbre de décision fermé à **priorité décroissante** garantissant la sécurité patient tout en éliminant les fausses alarmes en chambre :

1. **Priorité 1 — Auto-diagnostic Fail-Safe (`MAINTENANCE`) :** En cas de perte du *heartbeat* capteur ou de choc/déplacement du boîtier mesuré par l'accéléromètre interne ($|\theta_{\text{IMU}}| \ge 5,0^\circ$, constante `IMU_TILT_ALERT_DEG`), le système bascule immédiatement en état `MAINTENANCE` afin d'éviter toute surveillance aveugle sur un capteur désaligné.
2. **Priorité 2 — Chute confirmée (`CRITICAL_RED`) :** Toute posture `FALL` maintenue $\ge 0,75\text{ s}$ déclenche une alarme critique **de jour comme de nuit et quel que soit le niveau de risque** (y compris `risk_level = 1`). Pour les patients entendants, le boîtier ouvre un triage vocal local de $15\text{ s}$ (`VOICE_TRIAGE_WINDOW_SEC`, $0\text{ octet}$ audio conservé) ; pour les patients sourds (`hearing_impaired`), l'escalade critique est immédiate sans attente vocale.
3. **Priorité 3 — Inhibition anti-fausses alertes (`NONE`) :** Lorsque le radar suit **$\ge 2$ cibles simultanées** (`num_targets >= 2`, indiquant la présence d'un soignant ou d'un accompagnant au chevet) ou lorsqu'une pause soins manuelle est active (`care_paused`), toutes les alertes de lever et d'agitation sont automatiquement inhibées.
4. **Réarmement automatique (*latch reset*) :** Dès que le patient retrouve une posture `LYING` calme (sans agitation) pendant $\ge 2,0\text{ s}$, les verrous d'alertes pré-lever sont réinitialisés pour le cycle suivant.

---

## 5. Boucle d'Actionnement & Temporisation Adaptative
### 5.1 Matrice de décision graduée & Politiques anti-fatigue d'alarme
La boucle d'actionnement de `ClinicalOrchestrator` (`src/orchestrator/engine.py`) traduit la décision clinique en une réponse graduée combinant trois canaux locaux (ruban LED au sol, écran de chevet et diffusion audio) ainsi qu'une remontée vers le poste infirmier. La sensibilité est modulée par la luminosité ambiante (seuil nocturne `DARK_LUX_THRESHOLD = 10,0 lux`), le niveau de risque (`1` à `3`) et la politique de sortie configurée (`exit_policy`) :

| Niveau opérationnel | Code système (`alert_level` / `led_state`) | Conditions de déclenchement | Action en chambre & Poste soignant |
| :--- | :--- | :--- | :--- |
| **Niveau 1 — Veille passive** | `NONE` / `OFF` | `LYING` calme, patient autonome ou présence soignant (`num_targets >= 2` / `care_paused`) | Écran atténué, audio coupé (`SILENT_NO_ACTION`), aucune notification. |
| **Niveau 2 — Guidage doux** | `NONE` / `SOFT_WHITE` ou `SOFT_AMBER` | `SITTING_IN_BED` ($\ge 1,2\text{ s}$) dans l'obscurité ou déficit visuel ; patient autonome la nuit | Balisage LED progressif au sol (`LED_GUIDANCE_ONLY`), zéro alarme infirmière. |
| **Niveau 3 — Pré-alerte active** | `PRE_ALERT_ORANGE` / `SOFT_AMBER` ou `VISUAL_PULSE` | `BED_EDGE`/`STANDING` au-delà de `dwell_req`, `FAST_SIT_UP` à risque, ou `AGITATION` ($\ge 3,5\text{ s}$) | Temporisation en chambre (voix apaisante ou écran haute visibilité) + pré-alerte explicable au poste soignant. |
| **Niveau 4 — Alarme critique** | `CRITICAL_RED` / `ALERT_RED` | `FALL` confirmé ($\ge 0,75\text{ s}$) ou silence au bout de $15\text{ s}$ de triage vocal | Alarme prioritaire immédiate au poste soignant + écran d'urgence (`brightness_pct = 100 %`). |
| **Transverse — Maintenance** | `MAINTENANCE` | Perte *heartbeat* ou choc boîtier ($|\theta_{\text{IMU}}| \ge 5,0^\circ$) | Signalement technique immédiat sans fausse alarme clinique. |

Pour prévenir la **fatigue d'alarme** des équipes soignantes, quatre politiques de sortie (`exit_policy`) sont paramétrables par lit :
* **`fall_only` (patient autonome, niveau 1 sans drapeau) :** aucune alerte de lever ; seul un éclairage doux `SOFT_WHITE` accompagne les déplacements nocturnes, la surveillance restant active sur les chutes.
* **`standing_only` :** tolère la posture `BED_EDGE` (avec guidage LED ambre) et n'émet une pré-alerte qu'au passage en `STANDING`.
* **`bed_edge` (politique par défaut des patients à risque) :** déclenche la temporisation dès le bord du lit après un maintien `dwell_req` adapté (par défaut **$1,0\text{ s}$ la nuit / $2,2\text{ s}$ le jour** au niveau 3 ; **$1,8\text{ s}$ / $3,2\text{ s}$** au niveau 2).
* **`strict_bed_rest` (alitement strict prescrit) :** alerte immédiate dès le simple redressement `SITTING_IN_BED` après $0,75\text{ s}$ à $1,2\text{ s}$.

---

### 5.2 Catalogue vocal fermé hors-ligne & Triage post-chute
Afin d'éliminer tout risque d'hallucination générative et de garantir une latence réseau nulle, le boîtier n'utilise aucun modèle de synthèse vocale en ligne. Il sélectionne ses consignes dans un **catalogue fermé et cliniquement validé de 9 identifiants (`VOICE_CATALOG`)**, pré-générés localement sous forme de **48 fichiers `.mp3` embarqués** (`src/api/static/audio/`, soit **$5,36\text{ Mo}$** au total : 4 langues `fr`, `en`, `es`, `ar` $\times$ 2 voix Femme/Homme $\times$ 6 scripts parlés, complétés par 3 états sans audio). La diffusion s'effectue avec un **fade-in progressif de $700\text{ ms}$** afin de ne pas surprendre un patient somnolent.

Lors d'une intention de lever (`_select_pre_exit_voice`), un arbre de priorité déterministe choisit la consigne la plus pertinente selon le facteur de risque dominant :
1. **Surdité (`hearing_impaired`)** $\rightarrow$ `VISUAL_ONLY_DEAF` (priorité absolue, audio coupé).
2. **Lever brusque + hypotension (`ortho_hypotension` & `FAST_SIT_UP`)** $\rightarrow$ `VOICE_ORTHO_SLOW` (*« Doucement, ne vous levez pas brusquement… »*).
3. **Troubles cognitifs (`cognitive_impairment`)** $\rightarrow$ `VOICE_REORIENT_CALM` (réorientation spatio-temporelle calme).
4. **Hypotension au bord du lit** $\rightarrow$ `VOICE_ORTHO_SLOW`.
5. **Traitement sédatif (`sedative_active`)** $\rightarrow$ `VOICE_SEDATIVE_WAIT`.
6. **Diurétique / nycturie (`diuretic_active`)** $\rightarrow$ `VOICE_URGENCY_TOILET`.
7. **Aide technique requise (`mobility_aid`)** $\rightarrow$ `VOICE_MOBILITY_AID`.

En cas de chute confirmée ou d'agitation nocturne chez un patient diabétique sous insuline (`insulin_risk`), le boîtier diffuse `VOICE_CHECK_DISTRESS` (*« M'entendez-vous ? Avez-vous mal quelque part ? »*) et ouvre une fenêtre d'écoute locale de **$15\text{ s}$** (`VOICE_TRIAGE_WINDOW_SEC`) avec **zéro octet enregistré** (`audio_retained_bytes = 0`). L'absence de réponse à l'issue des $15\text{ s}$ provoque l'escalade automatique en `CRITICAL_RED`.

---

### 5.3 Adaptation multi-sensorielle au profil patient
L'architecture adapte nativement ses canaux de sortie aux déficiences sensorielles documentées dans le `PatientProfile` :
* **Surdité ou malentendance sévère (`hearing_impaired`) :** Toute sortie audio est strictement verrouillée (`vocal_prompt = None`, `audio_muted = True`) sur l'ensemble des états. La temporisation bascule exclusivement sur le canal visuel (`mode = "DEAF_ALERT"`), combinant un affichage à fort contraste à **100 % de luminosité** sur l'écran de chevet et une pulsation lumineuse **`VISUAL_PULSE`** sur le ruban LED au sol. En cas de chute, le triage vocal de $15\text{ s}$ est court-circuité au profit d'une **escalade critique immédiate** vers le poste soignant.
* **Déficience visuelle (`visual_impairment`) :** Dès le redressement au lit (`SITTING_IN_BED` maintenu $\ge 1,2\text{ s}$), le balisage LED au sol (`SOFT_AMBER`) est activé systématiquement — y compris lorsque la luminosité ambiante dépasse le seuil nocturne — afin de maximiser les repères de contraste au sol, en complément du guidage vocal adapté.

---

## 6. Conformité Réglementaire, Sécurité & Éthique (RGPD / AI Act)
### 6.1 *Privacy by Design* & Architecture *Zero-PII in RAM* (RGPD)
L'architecture du boîtier répond nativement aux principes de **protection des données dès la conception** (*Privacy by Design*, Art. 25 du RGPD) et de **minimisation des données** (Art. 5) grâce à quatre garanties techniques vérifiables :
* **Anonymat physique par capteur radar (`0 pixel`) :** Contrairement aux caméras RGB ou de profondeur, le radar millimétrique 60 GHz ne capture aucune image optique ni trait facial ; il ne produit qu'un nuage de points 3D épars et des vitesses Doppler, préservant intégralement l'intimité du patient lors des soins ou du déshabillage.
* **Zéro rétention audio (`audio_retained_bytes = 0`) :** Même lors de l'ouverture de la fenêtre d'écoute locale post-chute ($15\text{ s}$), aucun échantillon sonore n'est écrit sur disque ni transmis sur le réseau. Cet invariant est contrôlé automatiquement par la suite de tests (`scripts/verify_pipeline.py`) sur l'ensemble des événements générés.
* **Purge nominative en RAM (`PatientRecord.to_ram_profile`) :** Lors de l'initialisation du boîtier depuis le DPI, les champs nominatifs et textes libres médicaux sont écartés. Seul un objet `PatientProfile` strictement pseudonymisé (`src/common/config.py`) est conservé en mémoire vive : `bed_id`, `patient_ref`, `risk_score`, `risk_level`, `night_window`, `lang`, `civility` (optionnelle) et le dictionnaire booléen/catégoriel `flags`.
* **Exécution *Edge-Only* & Immuabilité système :** L'intégralité de l'inférence et de la logique clinique s'exécute localement sur Raspberry Pi sans appel cloud. En déploiement cible, le système d'exploitation repose sur un montage en lecture seule (`OverlayFS` *read-only*), empêchant toute persistance non autorisée de données de santé sur le stockage local.

---

### 6.2 Conformité EU AI Act & Éthique Clinique (Systèmes à Haut Risque)
En tant que système d'IA destiné à la surveillance clinique et à la prévention des chutes en établissement de santé ou en HAD, la conception anticipe les exigences applicables aux **systèmes d'IA à haut risque** au titre du règlement européen *AI Act* (transparence, contrôle humain, robustesse et traçabilité) :
* **Zéro boîte noire décisionnelle & Explicabilité systématique :** Si la perception cinématique (Module 1) utilise un modèle TinyML entraîné sur des grandeurs physiques interprétables, la **prise de décision finale** (Module 2, `ClinicalOrchestrator`) est confiée à un moteur symbolique déterministe fermé — excluant tout modèle génératif (LLM) susceptible d'halluciner. Chaque changement d'état ou d'alerte émet un champ `decision_reason` explicite et auditable par l'équipe médicale.
* **Supervision humaine (*Human-in-the-Loop*) :** Le boîtier ne se substitue jamais au jugement clinique. Le personnel infirmier conserve à tout moment la maîtrise des seuils (`exit_policy`), l'édition directe des critères Hendrich II manquants, l'activation de la pause soins (`care_paused`) et la validation des alertes au poste soignant.
* **Sûreté de fonctionnement & Respect de l'autonomie :** La temporisation vocale ou visuelle reste strictement bienveillante, non punitive et non coercitive (catalogue fermé `VOICE_CATALOG`), tout en garantissant l'équité d'accès aux patients malentendants (`VISUAL_ONLY_DEAF`) ou non francophones (`fr`, `en`, `es`, `ar`). Enfin, la surveillance matérielle continue (*heartbeat* et inclinaison IMU $|\theta_{\text{IMU}}| < 5,0^\circ$) assure une détection immédiate de toute défaillance du capteur.

---

## 7. Limites Méthodologiques & Feuille de Route d'Industrialisation
### 7.1 Limites actuelles et biais identifiés
Malgré les performances élevées obtenues en validation *Leave-Subjects-Out* et sur la suite de scénarios cliniques, quatre limites méthodologiques ont été identifiées au stade prototype :
* **Écart démographique et biomécanique (`mm-ADL` vs population MCO/HAD) :** Le jeu de données `mm-ADL` repose sur 11 volontaires sains réalisant des protocoles standardisés dans un espace de $4\text{ m} \times 8\text{ m}$. Les patients âgés polypathologiques en MCO ou HAD présentent des cinématiques plus lentes, des postures asymétriques (cyphose, appui sur déambulateur) ainsi que des glissements lents hors du lit dont la signature Doppler diffère des chutes simulées.
* **Immobilité prolongée et literie hospitalière :** Le radar FMCW repose sur la réflexion de cibles en mouvement (effet Doppler) ; lorsqu'un patient dort totalement immobile sous une couette épaisse, le nombre d'échos instantanés diminue. Bien que le lissage temporel et la contextualisation lit de `ClinicalOrchestrator` compensent ce phénomène au niveau des épisodes, la précision trame à trame sur la classe `LYING` reste inférieure à celle des postures dynamiques.
* **Artefacts métalliques et multi-trajets (*multipath*) :** L'environnement hospitalier comporte de nombreuses surfaces métalliques (barrières de lit, potences à perfusion, lève-malade, lits motorisés) susceptibles de générer des échos parasites. Leur filtrage repose actuellement sur l'exclusion hors `BedZone` et le seuil de `target_id`.
* **Complétude partielle du DPI anonymisé :** Sur les données tabulaires du hackathon (`Hackathon_Chutes_30_patients.xlsx`), 6 des 8 critères Hendrich II sont extraits automatiquement, tandis que le sexe masculin (`+1`), la dépression symptomatique (`+2`) et le test *Get-Up-and-Go* clinique restent à confirmer par l'équipe soignante lors de l'admission.

---

### 7.2 Feuille de route d'industrialisation & Déploiement clinique (MCO & HAD)
L'évolution du prototype vers un dispositif médical industrialisable s'articule en trois paliers :
1. **Palier Capteur & IA ($> 95\text{ \%}$ trame à trame) :**
   * Exploitation du **canal micro-Doppler respiratoire et cardiaque** natif du TI IWR6843ISK-ODS afin de détecter les micro-mouvements thoraciques ($\approx 0,2\text{–}0,3\text{ Hz}$) et verrouiller la posture `LYING` même en immobilité complète.
   * Campagne d'acquisition et de *fine-tuning* sur **lit médicalisé réel** (couettes, barrières relevées/baissées, perfusions) et extension à la calibration multi-lits en chambre double.
2. **Validation clinique & Interopérabilité hospitalière (SIH) :**
   * Conduite d'une **étude observationnelle pilote** (en mode silencieux dans un service de gériatrie aiguë MCO et auprès d'une structure HAD) pour mesurer la sensibilité, la spécificité et la réduction de la fatigue d'alarme en conditions réelles.
   * Connexion bidirectionnelle **HL7 / FHIR** avec le DPI hospitalier pour automatiser l'alimentation complète des 8 items Hendrich II (y compris sexe, diagnostics et prescriptions en temps réel) et remonter les événements directement dans le dossier de soins.
3. **Industrialisation matérielle & Qualification réglementaire :**
   * Packaging du boîtier *Edge* (BOM cible **$150\text{–}250\text{ €}$**, amorti dès la première fracture du col du fémur évitée dont le coût moyen dépasse $10\,000\text{–}15\,000\text{ €}$) avec partition système `OverlayFS` *read-only* et mises à jour OTA signées.
   * Constitution du dossier réglementaire européen en vue du marquage **CE Dispositif Médical (MDR 2017/745)** et de la conformité **EU AI Act** pour les systèmes d'IA à haut risque en santé.