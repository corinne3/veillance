# Branchement Backend — Guide rapide

Le front est déjà prêt pour se brancher sur FastAPI / Python (ou tout autre back REST + WebSocket) **sans modifier les composants React**.

## 1. Configuration (`.env` dans `frontend/`)

```env
VITE_DATA_MODE=auto          # auto | mock | live
VITE_API_BASE_URL=           # vide = proxy Vite (/api -> localhost:8000), ou http://IP:8000
VITE_WS_URL=                 # vide = ws://<host>/ws
VITE_ALERT_THRESHOLD_PCT=60  # seuil (%) qui réveille la tablette patient
```

En mode `auto`, le front interroge `GET /api/rooms` au démarrage :
- si le backend répond, le WebSocket `/ws` se connecte en direct ;
- sinon, il reste proprement en simulation locale (et synchronise même `/` et `/appareil/203` entre onglets via `BroadcastChannel`).

## 2. Endpoints attendus côté Backend

### Lecture & WebSocket
- `GET /api/rooms` → retourne un tableau JSON de chambres
- `GET /api/events` → retourne un tableau JSON d'événements
- `WS /ws` → diffuse au fil de l'eau :
  - soit un snapshot complet : `{"rooms": [...], "events": [...]}`
  - soit une mise à jour unitaire : `{"room": {...}}` ou `{"event": {...}}`

Format minimal d'une chambre (le mapper `normalizeRoom` dans `src/api/contract.ts` accepte `room` ou `bed_id`, et `risk_index` 0..100 ou `risk_score` 0..1) :

```json
{
  "room": "203",
  "risk_index": 78,
  "level": 2,
  "label": "Attention",
  "reasons": ["Mouvement inhabituel — vérification patient"],
  "since_s": 4,
  "sensor": "online",
  "patient_call": false,
  "device_state": "prevenue"
}
```

> Dès que `risk_index >= 60` (ou `device_state === "prevenue"`), la tablette `/appareil/203` quitte son fond d'écran apaisant, diffuse le message vocal et affiche les 3 smileys (**Bien / Moyen / Pas bien**).

### Actions envoyées par le Front
- `POST /api/rooms/{room}/patient-response` — réponse du patient depuis la tablette (tactile ou vocale) :
  ```json
  { "feeling": "bien" | "moyen" | "pas_bien", "need": "toilettes", "channel": "touch" | "voice" }
  ```
- `POST /api/rooms/{room}/call` — appel direct (`Appeler l'équipe`)
- `POST /api/events/{id}/confirm` (ou `POST /api/rooms/{room}/confirm`) — validation infirmière (`Confirmé`)
- `POST /api/events/{id}/dismiss` (ou `POST /api/rooms/{room}/dismiss`) — écarter l'alerte
- `POST /api/rooms/{room}/visit` — marquer la chambre comme vue
- `POST /api/demo/scenario/{name}` — `normal | bend | lie | fall | bed_exit`
