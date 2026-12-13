export type FrameSourceKind = 'simulated' | 'camera' | 'replay' | 'hardware';

export type VigilanceLevel = 0 | 1 | 2 | 3;

export type SensorStatus = 'online' | 'offline' | 'fault';

export type NightLightStatus = 'on' | 'off';

export type DeviceState = 'calme' | 'prevenue' | 'intervenue' | 'ecartee';

export type PatientFeeling = 'bien' | 'moyen' | 'pas_bien';

export type PatientNeedId =
  | 'toilettes'
  | 'boire'
  | 'douleur'
  | 'lever'
  | 'confort'
  | 'parler';

export type ScenarioName = 'normal' | 'bend' | 'lie' | 'fall' | 'bed_exit';

export type ColorblindMode =
  | 'none'
  | 'deuteranopia'
  | 'protanopia'
  | 'tritanopia'
  | 'achromatopsia';

export interface SensorFrame {
  room: string;
  ts: number;
  height_m: number;
  velocity_down_mps: number;
  in_bed_zone: boolean;
  motion_level: number;
  zones: number[][];
  source: FrameSourceKind;
}

export interface LastVisit {
  by: string;
  at: string;
}

export interface RoomState {
  room: string;
  level: VigilanceLevel;
  label: string;
  reasons: string[];
  since_s: number;
  sensor: SensorStatus;
  night_light: NightLightStatus;
  patient_call: boolean;
  last_visit: LastVisit;
  source: FrameSourceKind;
  trend: number[];
  confirmed?: boolean;
  device_state: DeviceState;
  last_feeling?: PatientFeeling;
  last_need?: PatientNeedId;
  risk_index: number | null;
}

export type EventType =
  | 'chute_suspecte'
  | 'sortie_lit'
  | 'appel_patient'
  | 'capteur_hors_ligne';

export type EventStatus = 'en_attente' | 'confirmee' | 'ecartee';

export interface RoomEvent {
  id: string;
  room: string;
  time: string;
  type: EventType;
  title: string;
  reasons: string[];
  status: EventStatus;
  source: FrameSourceKind;
}
