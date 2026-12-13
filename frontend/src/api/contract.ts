import { LEVEL_LABELS } from '../lib/rules';
import type {
  DeviceState,
  FrameSourceKind,
  NightLightStatus,
  PatientFeeling,
  PatientNeedId,
  RoomEvent,
  RoomState,
  SensorStatus,
  VigilanceLevel,
} from '../types';

export interface BackendRoomPayload {
  room?: string;
  bed_id?: string;
  level?: number;
  label?: string;
  reasons?: string[];
  since_s?: number;
  sensor?: SensorStatus;
  night_light?: NightLightStatus;
  patient_call?: boolean;
  last_visit?: { by: string; at: string };
  source?: FrameSourceKind;
  trend?: number[];
  confirmed?: boolean;
  device_state?: DeviceState;
  last_feeling?: PatientFeeling;
  last_need?: PatientNeedId;
  /** Pourcentage 0..100 */
  risk_index?: number | null;
  /** Alternative normalisée 0..1 si le back envoie un score flottant */
  risk_score?: number | null;
}

export interface BackendEventPayload {
  id: string;
  room?: string;
  bed_id?: string;
  time: string;
  type: RoomEvent['type'];
  title: string;
  reasons: string[];
  status: RoomEvent['status'];
  source: FrameSourceKind;
}

export interface WsServerMessage {
  type?: 'snapshot' | 'room_update' | 'event';
  rooms?: BackendRoomPayload[];
  room?: BackendRoomPayload;
  events?: BackendEventPayload[];
  event?: BackendEventPayload;
}

export interface PatientResponsePayload {
  feeling?: PatientFeeling;
  need?: PatientNeedId;
  channel: 'touch' | 'voice';
  transcript?: string;
}

function clampLevel(val: unknown): VigilanceLevel {
  const num = Number(val);
  if (num >= 3) return 3;
  if (num === 2) return 2;
  if (num === 1) return 1;
  return 0;
}

/**
 * Normalise de façon défensive tout payload envoyé par le backend Python/FastAPI
 * vers le contrat strict `RoomState` consommé par le Dashboard et la Tablette.
 */
export function normalizeRoom(raw: BackendRoomPayload): RoomState {
  const roomId = String(raw.room ?? raw.bed_id ?? '000');
  const sensor: SensorStatus = raw.sensor ?? 'online';

  let riskIndex: number | null = null;
  if (sensor === 'online') {
    if (typeof raw.risk_index === 'number') {
      riskIndex = Math.round(Math.min(100, Math.max(0, raw.risk_index)));
    } else if (typeof raw.risk_score === 'number') {
      const scaled = raw.risk_score <= 1 ? raw.risk_score * 100 : raw.risk_score;
      riskIndex = Math.round(Math.min(100, Math.max(0, scaled)));
    } else {
      const lvl = clampLevel(raw.level);
      riskIndex = lvl === 3 ? 90 : lvl === 2 ? 65 : lvl === 1 ? 40 : 8;
    }
  }

  const level = clampLevel(raw.level);
  const defaultDeviceState: DeviceState =
    raw.confirmed
      ? 'intervenue'
      : level >= 2 || raw.patient_call
        ? 'prevenue'
        : 'calme';

  return {
    room: roomId,
    level,
    label:
      raw.label ??
      (sensor !== 'online' ? 'Capteur hors ligne' : LEVEL_LABELS[level]),
    reasons:
      Array.isArray(raw.reasons) && raw.reasons.length > 0
        ? raw.reasons
        : [sensor !== 'online' ? 'Chambre non surveillée' : 'Activité habituelle'],
    since_s: typeof raw.since_s === 'number' ? Math.max(0, raw.since_s) : 0,
    sensor,
    night_light: raw.night_light ?? (level >= 2 ? 'on' : 'off'),
    patient_call: Boolean(raw.patient_call),
    last_visit: raw.last_visit ?? { by: 'Équipe', at: '--:--' },
    source: raw.source ?? 'hardware',
    trend:
      Array.isArray(raw.trend) && raw.trend.length > 0
        ? raw.trend
        : [0, 0, 0, 0, 0, level],
    confirmed: Boolean(raw.confirmed),
    device_state: raw.device_state ?? defaultDeviceState,
    last_feeling: raw.last_feeling,
    last_need: raw.last_need,
    risk_index: riskIndex,
  };
}

export function normalizeEvent(raw: BackendEventPayload): RoomEvent {
  return {
    id: raw.id,
    room: String(raw.room ?? raw.bed_id ?? '000'),
    time: raw.time,
    type: raw.type,
    title: raw.title,
    reasons: Array.isArray(raw.reasons) ? raw.reasons : [],
    status: raw.status,
    source: raw.source ?? 'hardware',
  };
}
