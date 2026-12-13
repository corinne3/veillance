// Seuils centralisés — tous commentés comme hypothèses de réglage (doc 12 §5.1)

export const HEIGHT_DOWN_M = 0.5; // hypothèse de réglage : seuil "position basse / au sol" (m)
export const DESCENT_FAST_MPS = 0.8; // hypothèse de réglage : vitesse de descente rapide (m/s)
export const DESCENT_WINDOW_S = 3.0; // hypothèse de réglage : fenêtre de recherche d'une descente rapide (s)
export const DOWN_PERSIST_S = 1.5; // hypothèse de réglage : persistance en position basse (s)
export const BED_EXIT_DEBOUNCE_S = 1.0; // hypothèse de réglage : durée minimale hors lit confirmée (s)
export const IMMOBILE_WARN_S = 600; // hypothèse de réglage : immobilité prolongée (10 min)
export const DT = 0.1; // pas de temps nominal (10 Hz)

const rawThreshold = Number(import.meta.env.VITE_ALERT_THRESHOLD_PCT ?? 60);
export const ALERT_THRESHOLD_PCT = Number.isFinite(rawThreshold)
  ? Math.min(95, Math.max(20, rawThreshold))
  : 60; // seuil (%) déclenchant le réveil vocal + smileys sur la tablette patient
