import { describe, expect, it } from 'vitest';
import rawPatients from '../../data/patients30.json';
import {
  computeHendrich2,
  deriveRiskLevel,
  evaluateGuardianDecision,
  type GuardianPatient,
} from '../guardianEngine';

const PATIENTS = rawPatients as unknown as GuardianPatient[];

describe('Guardian 60 GHz Clinical Engine & Hendrich II', () => {
  it('charge bien les 30 patients Excel avec scores Hendrich II cohérents', () => {
    expect(PATIENTS).toHaveLength(30);
    const p017 = PATIENTS.find((p) => p.patient_ref === 'P017')!;
    const p024 = PATIENTS.find((p) => p.patient_ref === 'P024')!;
    const p012 = PATIENTS.find((p) => p.patient_ref === 'P012')!;

    expect(p017.flags.ortho_hypotension).toBe(true);
    expect(p024.flags.hearing_impaired).toBe(true);
    expect(p012.flags.insulin_risk).toBe(true);
  });

  it('recalcule Hendrich II (0-16, seuil haut risque >= 5) en direct', () => {
    const low = computeHendrich2({ dizziness_vertigo: true, get_up_and_go: 1 });
    expect(low.score).toBe(2);
    expect(low.high_risk).toBe(false);

    const high = computeHendrich2({
      confusion_disorientation: true,
      symptomatic_depression: true,
      male_gender: true,
      get_up_and_go: 3,
    });
    expect(high.score).toBe(10);
    expect(high.high_risk).toBe(true);
    expect(deriveRiskLevel(high, PATIENTS[0].flags, false)).toBe(3);
  });

  it('P024 (surdité) coupe strictement audio et déclenche VISUAL_ONLY_DEAF', () => {
    const p024 = PATIENTS.find((p) => p.patient_ref === 'P024')!;
    const res = evaluateGuardianDecision({
      patient: p024,
      posture: 'BED_EDGE',
      kinematicEvent: null,
      ambientLux: 3.0,
      numTargets: 1,
      carePaused: false,
      imuTiltDeg: 0,
      lang: 'fr',
    });
    expect(res.voice_id).toBe('VISUAL_ONLY_DEAF');
    expect(res.device_screen.mode).toBe('DEAF_ALERT');
    expect(res.device_screen.audio_muted).toBe(true);
    expect(res.vocal_prompt).toBeNull();
  });

  it('Alitement strict déclenche sit_up_strict_alert dès SITTING_IN_BED', () => {
    const p001 = PATIENTS.find((p) => p.patient_ref === 'P001')!;
    const strictPatient: GuardianPatient = {
      ...p001,
      flags: { ...p001.flags, exit_policy: 'strict_bed_rest' },
    };
    const res = evaluateGuardianDecision({
      patient: strictPatient,
      posture: 'SITTING_IN_BED',
      kinematicEvent: null,
      ambientLux: 3.0,
      numTargets: 1,
      carePaused: false,
      imuTiltDeg: 0,
      lang: 'fr',
    });
    expect(res.alert_level).toBe('PRE_ALERT_ORANGE');
    expect(res.event_name).toBe('sit_up_strict_alert');
  });

  it('Visite soignant (>= 2 cibles) inhibe toute fausse alarme pré-lever', () => {
    const p017 = PATIENTS.find((p) => p.patient_ref === 'P017')!;
    const res = evaluateGuardianDecision({
      patient: p017,
      posture: 'BED_EDGE',
      kinematicEvent: null,
      ambientLux: 2.5,
      numTargets: 2,
      carePaused: false,
      imuTiltDeg: 0,
      lang: 'fr',
    });
    expect(res.alert_level).toBe('NONE');
    expect(res.device_screen.mode).toBe('CARE_PAUSED');
    expect(res.voice_id).toBe('SILENT_NO_ACTION');
  });

  it('Choc IMU >= 5° passe en MAINTENANCE prioritaire', () => {
    const p017 = PATIENTS.find((p) => p.patient_ref === 'P017')!;
    const res = evaluateGuardianDecision({
      patient: p017,
      posture: 'LYING',
      kinematicEvent: null,
      ambientLux: 3.0,
      numTargets: 1,
      carePaused: false,
      imuTiltDeg: 14.5,
      lang: 'fr',
    });
    expect(res.alert_level).toBe('MAINTENANCE');
    expect(res.device_screen.mode).toBe('MAINTENANCE');
  });
});
