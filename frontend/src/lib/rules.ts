import {
  BED_EXIT_DEBOUNCE_S,
  DESCENT_FAST_MPS,
  DESCENT_WINDOW_S,
  DOWN_PERSIST_S,
  DT,
  HEIGHT_DOWN_M,
  IMMOBILE_WARN_S,
} from './config';
import type {
  DeviceState,
  EventType,
  ScenarioName,
  SensorFrame,
  VigilanceLevel,
} from '../types';

export const LEVEL_LABELS: Record<VigilanceLevel, string> = {
  0: 'Calme',
  1: 'À surveiller',
  2: 'Attention',
  3: 'Alerte',
};

/** Liste fermée de messages affichés et lus sur l'écran de l'appareil patient (jamais générés par LLM). */
export const DEVICE_MESSAGES: Record<DeviceState, { title: string; body: string }> = {
  calme: {
    title: 'Calme',
    body: 'Tout est calme.',
  },
  prevenue: {
    title: 'Équipe prévenue',
    body: "Quelqu'un de l'équipe a été prévenu.",
  },
  intervenue: {
    title: 'Équipe intervenue',
    body: "L'équipe est intervenue.",
  },
  ecartee: {
    title: 'Alerte écartée',
    body: "L'alerte a été écartée.",
  },
};

export interface EvaluationContext {
  isNight?: boolean;
  immobileS?: number;
  patientCall?: boolean;
}

export interface RuleEvaluation {
  level: VigilanceLevel;
  label: string;
  reasons: string[];
  eventType: EventType | null;
  eventTitle: string | null;
  nightLight: 'on' | 'off';
  riskIndex: number;
}

function formatNumber(n: number): string {
  return n.toFixed(1).replace('.', ',');
}

/**
 * Moteur de règles pur et déterministe :
 * évalue une séquence chronologique de trames 10 Hz sans aucun I/O ni diagnostic médical.
 */
export function evaluateFrames(
  frames: SensorFrame[],
  context: EvaluationContext = {}
): RuleEvaluation {
  const isNight = context.isNight ?? true;
  const immobileS = context.immobileS ?? 0;
  const patientCall = context.patientCall ?? false;

  if (frames.length === 0) {
    if (patientCall) {
      return {
        level: 3,
        label: LEVEL_LABELS[3],
        reasons: ['Appel patient déclenché'],
        eventType: 'appel_patient',
        eventTitle: 'Appel patient',
        nightLight: 'off',
        riskIndex: 92,
      };
    }
    return {
      level: 0,
      label: LEVEL_LABELS[0],
      reasons: ['Activité habituelle'],
      eventType: null,
      eventTitle: null,
      nightLight: 'off',
      riskIndex: 8,
    };
  }

  const latest = frames[frames.length - 1];

  // Calculer la persistance continue en position basse à la fin de la fenêtre
  let downDurationS = 0;
  for (let i = frames.length - 1; i >= 0; i--) {
    if (frames[i].height_m < HEIGHT_DOWN_M) {
      const step = i > 0 ? Math.max(DT, frames[i].ts - frames[i - 1].ts) : DT;
      downDurationS += step;
    } else {
      break;
    }
  }

  // Vérifier une descente rapide dans la fenêtre récente précédant/couvrant l'état actuel
  let maxDescentInWindow = 0;
  for (let i = frames.length - 1; i >= 0; i--) {
    if (latest.ts - frames[i].ts > DESCENT_WINDOW_S + downDurationS) {
      break;
    }
    if (frames[i].velocity_down_mps > maxDescentInWindow) {
      maxDescentInWindow = frames[i].velocity_down_mps;
    }
  }

  // Calculer la durée continue hors zone lit (debounced)
  let outOfBedDurationS = 0;
  let hadBedInHistory = false;
  for (let i = 0; i < frames.length; i++) {
    if (frames[i].in_bed_zone) {
      hadBedInHistory = true;
    }
  }
  for (let i = frames.length - 1; i >= 0; i--) {
    if (!frames[i].in_bed_zone && frames[i].height_m >= HEIGHT_DOWN_M) {
      const step = i > 0 ? Math.max(DT, frames[i].ts - frames[i - 1].ts) : DT;
      outOfBedDurationS += step;
    } else {
      break;
    }
  }

  const bedExitConfirmed = hadBedInHistory && outOfBedDurationS >= BED_EXIT_DEBOUNCE_S;
  const nightLight: 'on' | 'off' = !latest.in_bed_zone ? 'on' : 'off';

  // Niveau 3 — Alerte (formulation non diagnostique : "Mouvement inhabituel. À vérifier par un soignant.")
  if (patientCall) {
    return {
      level: 3,
      label: LEVEL_LABELS[3],
      reasons: ['Appel patient déclenché', 'Présence à vérifier en chambre'],
      eventType: 'appel_patient',
      eventTitle: 'Appel patient',
      nightLight,
      riskIndex: 92,
    };
  }

  if (downDurationS >= DOWN_PERSIST_S - 1e-6 && maxDescentInWindow >= DESCENT_FAST_MPS) {
    const riskIndex = Math.min(98, Math.round(82 + maxDescentInWindow * 8 + downDurationS * 2));
    return {
      level: 3,
      label: LEVEL_LABELS[3],
      reasons: [
        `Mouvement inhabituel. À vérifier par un soignant.`,
        `Descente rapide (≈ ${formatNumber(maxDescentInWindow)} m/s) et position basse depuis ${formatNumber(downDurationS)} s`,
      ],
      eventType: 'chute_suspecte',
      eventTitle: 'Mouvement inhabituel — à vérifier',
      nightLight: 'on',
      riskIndex,
    };
  }

  // Niveau 2 — Attention
  if (downDurationS >= DOWN_PERSIST_S - 1e-6) {
    return {
      level: 2,
      label: LEVEL_LABELS[2],
      reasons: [
        `Position basse sans descente rapide (${formatNumber(downDurationS)} s)`,
      ],
      eventType: null,
      eventTitle: null,
      nightLight: 'on',
      riskIndex: 68,
    };
  }

  if (bedExitConfirmed && isNight) {
    return {
      level: 2,
      label: LEVEL_LABELS[2],
      reasons: ['Sortie de lit confirmée la nuit'],
      eventType: 'sortie_lit',
      eventTitle: 'Sortie de lit nocturne',
      nightLight: 'on',
      riskIndex: 64,
    };
  }

  // Niveau 1 — À surveiller
  if (bedExitConfirmed && !isNight) {
    return {
      level: 1,
      label: LEVEL_LABELS[1],
      reasons: ['Sortie de lit en journée'],
      eventType: 'sortie_lit',
      eventTitle: 'Sortie de lit de jour',
      nightLight: 'on',
      riskIndex: 38,
    };
  }

  if (immobileS >= IMMOBILE_WARN_S) {
    return {
      level: 1,
      label: LEVEL_LABELS[1],
      reasons: [`Immobilité prolongée (${Math.round(immobileS / 60)} min)`],
      eventType: null,
      eventTitle: null,
      nightLight,
      riskIndex: 42,
    };
  }

  const calmIndex = Math.min(18, Math.max(4, Math.round(6 + latest.motion_level * 12)));
  return {
    level: 0,
    label: LEVEL_LABELS[0],
    reasons: ['Activité habituelle'],
    eventType: null,
    eventTitle: null,
    nightLight,
    riskIndex: calmIndex,
  };
}

function buildZones(heightM: number, inBed: boolean): number[][] {
  const grid = Array.from({ length: 8 }, () => Array<number>(8).fill(0.05));
  const row = Math.max(0, Math.min(7, Math.round((1 - Math.min(1.4, heightM) / 1.4) * 6)));
  const col = inBed ? 2 : 5;
  grid[row][col] = 0.92;
  if (row + 1 < 8) grid[row + 1][col] = 0.58;
  if (col + 1 < 8) grid[row][col + 1] = 0.42;
  return grid;
}

/**
 * Génère une séquence déterministe de trames 10 Hz pour les 5 scénarios de test et de démo.
 */
export function generateScenarioFrames(
  scenario: ScenarioName,
  room = '203',
  source: SensorFrame['source'] = 'simulated'
): SensorFrame[] {
  const frames: SensorFrame[] = [];
  const durationS = scenario === 'fall' ? 6.0 : scenario === 'lie' ? 6.5 : 5.0;
  const totalSteps = Math.round(durationS / DT);

  for (let i = 0; i <= totalSteps; i++) {
    const ts = Number((i * DT).toFixed(1));
    let heightM = 1.0;
    let velocityDown = 0;
    let inBed = false;
    let motion = 0.2;

    if (scenario === 'normal') {
      heightM = Number((1.0 + Math.sin(ts * 2.1) * 0.025).toFixed(3));
      velocityDown = Math.max(0, Number((-Math.cos(ts * 2.1) * 0.05).toFixed(3)));
      inBed = false;
      motion = 0.35;
    } else if (scenario === 'bend') {
      // Se baisser : 1.0 -> 0.55 m en 0.8 s (t=1.2..2.0), remonte 0.55 -> 1.0 en 0.8 s (t=2.4..3.2)
      if (ts >= 1.2 && ts <= 2.0) {
        const p = (ts - 1.2) / 0.8;
        heightM = Number((1.0 - 0.45 * p).toFixed(3));
        velocityDown = 0.56;
        motion = 0.6;
      } else if (ts > 2.0 && ts < 2.4) {
        heightM = 0.55;
        velocityDown = 0;
        motion = 0.2;
      } else if (ts >= 2.4 && ts <= 3.2) {
        const p = (ts - 2.4) / 0.8;
        heightM = Number((0.55 + 0.45 * p).toFixed(3));
        velocityDown = 0;
        motion = 0.55;
      }
    } else if (scenario === 'lie') {
      // Allongement lent : 1.0 -> 0.2 m sur 4.0 s (t=0.5..4.5) => vitesse 0.2 m/s (< 0.8)
      inBed = ts >= 2.0;
      if (ts >= 0.5 && ts <= 4.5) {
        const p = (ts - 0.5) / 4.0;
        heightM = Number((1.0 - 0.8 * p).toFixed(3));
        velocityDown = 0.2;
        motion = 0.25;
      } else if (ts > 4.5) {
        heightM = 0.2;
        velocityDown = 0;
        motion = 0.05;
      }
    } else if (scenario === 'fall') {
      // Chute jouée : 1.0 m jusqu'à 2.5 s, puis 0.15 m en 0.8 s (2.5..3.3), immobile ensuite.
      // Passe sous 0.5 m vers 3.0 s -> alerte niveau 3 entre 4.0 s et 5.0 s (à 4.5 s).
      if (ts <= 2.5) {
        heightM = 1.0;
        velocityDown = 0.02;
        motion = 0.3;
      } else if (ts <= 3.3) {
        const p = (ts - 2.5) / 0.8;
        heightM = Number((1.0 - 0.85 * p).toFixed(3));
        velocityDown = 1.06;
        motion = 0.95;
      } else {
        heightM = 0.15;
        velocityDown = 0;
        motion = 0.02;
      }
    } else if (scenario === 'bed_exit') {
      // Sortie du lit : au lit 0..2.0 s, debout hors lit 2.1..5.0 s
      if (ts <= 2.0) {
        heightM = 0.65;
        inBed = true;
        motion = 0.15;
      } else {
        heightM = 1.05;
        inBed = false;
        motion = 0.5;
      }
    }

    frames.push({
      room,
      ts,
      height_m: heightM,
      velocity_down_mps: velocityDown,
      in_bed_zone: inBed,
      motion_level: motion,
      zones: buildZones(heightM, inBed),
      source,
    });
  }

  return frames;
}
