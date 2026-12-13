import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import rawPatients from '../data/patients30.json';
import {
  buildHendrich2Reasons,
  computeHendrich2,
  deriveRiskLevel,
  evaluateGuardianDecision,
  type AlertLevel,
  type GuardianDecision,
  type GuardianEvent,
  type GuardianFlags,
  type GuardianLang,
  type GuardianPatient,
  type Hendrich2Items,
  type KinematicEvent,
  type PostureState,
  type VoiceGender,
  type VoiceTriageResult,
} from './guardianEngine';
import {
  playDectPagerAlert,
  playStudioVoice,
  stopAllDeviceAudio,
  subscribeSpeaker,
  type SpeakerState,
} from './studioAudio';

export type GuardianScenarioId =
  | 'calm'
  | 'sit_up'
  | 'fast_sit_up'
  | 'bed_edge'
  | 'standing'
  | 'fall'
  | 'agitation'
  | 'caregiver_visit'
  | 'imu_shock';

export type NurseLockMode = 'direct' | 'pin' | 'hold';

export interface RiskSample {
  time: string;
  risk: number;
  posture: PostureState;
  alert: AlertLevel;
}

interface GuardianStoreValue {
  patients: GuardianPatient[];
  activePatient: GuardianPatient;
  activePatientRef: string;
  decision: GuardianDecision;
  events: GuardianEvent[];
  activeAlert: GuardianEvent | null;
  riskHistory: RiskSample[];
  posture: PostureState;
  kinematicEvent: KinematicEvent;
  ambientLux: number;
  numTargets: number;
  carePaused: boolean;
  imuTiltDeg: number;
  micActive: boolean;
  micRemainingS: number;
  voiceTriageResult: VoiceTriageResult | null;
  lang: GuardianLang;
  voiceGender: VoiceGender;
  muted: boolean;
  speaker: SpeakerState;
  nurseLockMode: NurseLockMode;
  backendConnected: boolean;
  selectPatient: (ref: string) => void;
  updatePatientConfig: (
    ref: string,
    patch: {
      flags?: Partial<GuardianFlags>;
      hendrich2Items?: Partial<Hendrich2Items>;
      lang?: GuardianLang;
      civility?: 'M' | 'F' | null;
    }
  ) => void;
  resetPatientConfig: (ref: string) => void;
  setAmbientLux: (lux: number) => void;
  setLang: (lang: GuardianLang) => void;
  setVoiceGender: (gender: VoiceGender) => void;
  setMuted: (muted: boolean) => void;
  toggleMuted: () => void;
  setNurseLockMode: (mode: NurseLockMode) => void;
  triggerScenario: (scenario: GuardianScenarioId, targetPatientRef?: string) => void;
  toggleCarePause: () => void;
  recalibrateImu: () => void;
  acknowledgeAlert: () => void;
  submitVoiceTriage: (conscious: boolean, painReported: string | null) => void;
  playCurrentGuidance: () => void;
  previewVoiceSample: () => void;
  recordPatientInteraction: (title: string, priority: 'HIGH' | 'MEDIUM' | 'CRITICAL', details: string) => void;
}

const GuardianStoreContext = createContext<GuardianStoreValue | null>(null);

const BASE_PATIENTS: GuardianPatient[] = (rawPatients as unknown as GuardianPatient[]).map((p) => ({
  ...p,
  lang: 'fr',
  civility: null,
  is_customized: false,
}));

function formatClock(): string {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

function formatShortClock(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function hasFallHistoryText(history: string): boolean {
  const norm = (history || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  return (
    (norm.includes('chute') && !norm.includes('aucune chute') && !norm.includes('sans chute')) ||
    norm.includes('fracture')
  );
}

const GUARDIAN_API_BASE =
  (import.meta.env.VITE_GUARDIAN_API_URL as string | undefined)?.replace(/\/+$/, '') ?? '';

export function GuardianStoreProvider({ children }: { children: ReactNode }) {
  const [patients, setPatients] = useState<GuardianPatient[]>(() => BASE_PATIENTS);
  const [activePatientRef, setActivePatientRef] = useState<string>('P017');

  const [posture, setPosture] = useState<PostureState>('LYING');
  const [kinematicEvent, setKinematicEvent] = useState<KinematicEvent>(null);
  const [confidence, setConfidence] = useState<number>(0.94);
  const [ambientLux, setAmbientLuxState] = useState<number>(3.2);
  const [numTargets, setNumTargets] = useState<number>(1);
  const [carePaused, setCarePaused] = useState<boolean>(false);
  const [imuTiltDeg, setImuTiltDeg] = useState<number>(0);

  const [micActive, setMicActive] = useState<boolean>(false);
  const [micRemainingS, setMicRemainingS] = useState<number>(0);
  const [voiceTriageResult, setVoiceTriageResult] = useState<VoiceTriageResult | null>(null);

  const [lang, setLangState] = useState<GuardianLang>('fr');
  const [voiceGender, setVoiceGender] = useState<VoiceGender>('female');
  const [muted, setMutedState] = useState<boolean>(false);
  const [speaker, setSpeaker] = useState<SpeakerState>({
    speaking: false,
    source: null,
    voiceId: null,
    lang: 'fr',
    gender: 'female',
  });
  const [nurseLockMode, setNurseLockMode] = useState<NurseLockMode>('direct');
  const [backendConnected, setBackendConnected] = useState<boolean>(false);

  const [events, setEvents] = useState<GuardianEvent[]>([]);
  const [activeAlert, setActiveAlert] = useState<GuardianEvent | null>(null);
  const [riskHistory, setRiskHistory] = useState<RiskSample[]>([
    { time: formatShortClock(), risk: 12, posture: 'LYING', alert: 'NONE' },
    { time: formatShortClock(), risk: 14, posture: 'LYING', alert: 'NONE' },
    { time: formatShortClock(), risk: 13, posture: 'LYING', alert: 'NONE' },
    { time: formatShortClock(), risk: 12, posture: 'LYING', alert: 'NONE' },
  ]);

  const eventSeqRef = useRef(1);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => subscribeSpeaker(setSpeaker), []);

  const activePatient = useMemo(
    () => patients.find((p) => p.patient_ref === activePatientRef) ?? patients[0],
    [patients, activePatientRef]
  );

  const decision = useMemo(
    () =>
      evaluateGuardianDecision({
        patient: activePatient,
        posture,
        kinematicEvent,
        ambientLux,
        numTargets,
        carePaused,
        imuTiltDeg,
        heartbeatOk: true,
        confidence,
        lang,
      }),
    [activePatient, posture, kinematicEvent, ambientLux, numTargets, carePaused, imuTiltDeg, confidence, lang]
  );

  // Sync speaker mute
  const setMuted = useCallback((next: boolean) => {
    setMutedState(next);
    if (next) stopAllDeviceAudio();
  }, []);

  const toggleMuted = useCallback(() => {
    setMutedState((prev) => {
      const next = !prev;
      if (next) stopAllDeviceAudio();
      return next;
    });
  }, []);

  // Optional hybrid connection to Guardian 60 GHz FastAPI backend (/ws/stream)
  useEffect(() => {
    if (typeof window === 'undefined' || import.meta.env.MODE === 'test') return;
    if ((import.meta.env.VITE_DATA_MODE as string | undefined) === 'mock') return;

    let cancelled = false;

    const tryProbe = async () => {
      try {
        const res = await fetch(`${GUARDIAN_API_BASE}/api/patients`);
        if (!res.ok || cancelled) return;
        const payload = (await res.json()) as { patients?: GuardianPatient[] };
        if (Array.isArray(payload.patients) && payload.patients.length > 0 && !cancelled) {
          setPatients((prev) =>
            payload.patients!.map((remote) => {
              const local = prev.find((p) => p.patient_ref === remote.patient_ref);
              return {
                ...remote,
                lang: (remote.lang as GuardianLang) ?? local?.lang ?? 'fr',
                civility: remote.civility ?? local?.civility ?? null,
              };
            })
          );
          const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
          const wsUrl = GUARDIAN_API_BASE.startsWith('http')
            ? `${GUARDIAN_API_BASE.replace(/^http/, 'ws')}/ws/stream`
            : `${proto}//${window.location.host}/ws/stream`;
          const ws = new WebSocket(wsUrl);
          wsRef.current = ws;
          ws.onopen = () => {
            if (!cancelled) setBackendConnected(true);
          };
          ws.onclose = () => {
            if (!cancelled) setBackendConnected(false);
          };
          ws.onmessage = (evt) => {
            try {
              const pkt = JSON.parse(evt.data) as {
                type?: string;
                orchestrator?: {
                  patient_ref?: string;
                  confirmed_state?: PostureState;
                  kinematic_event?: KinematicEvent;
                  ambient_lux?: number;
                  num_targets?: number;
                  care_paused?: boolean;
                  imu_tilt_deg?: number;
                  confidence?: number;
                  mic_active?: boolean;
                  mic_remaining_s?: number;
                };
              };
              if (pkt.type === 'frame' && pkt.orchestrator) {
                const o = pkt.orchestrator;
                if (o.patient_ref) setActivePatientRef(o.patient_ref);
                if (o.confirmed_state) setPosture(o.confirmed_state);
                setKinematicEvent(o.kinematic_event ?? null);
                if (typeof o.ambient_lux === 'number') setAmbientLuxState(o.ambient_lux);
                if (typeof o.num_targets === 'number') setNumTargets(o.num_targets);
                if (typeof o.care_paused === 'boolean') setCarePaused(o.care_paused);
                if (typeof o.imu_tilt_deg === 'number') setImuTiltDeg(o.imu_tilt_deg);
                if (typeof o.confidence === 'number') setConfidence(o.confidence);
                if (typeof o.mic_active === 'boolean') setMicActive(o.mic_active);
                if (typeof o.mic_remaining_s === 'number') setMicRemainingS(o.mic_remaining_s);
              }
            } catch {
              // Ignore malformed WS frame
            }
          };
        }
      } catch {
        // Standalone mobile mode — zero console noise
      }
    };

    void tryProbe();
    return () => {
      cancelled = true;
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, []);

  const pushEvent = useCallback(
    (evt: Omit<GuardianEvent, 'id' | 'timestamp' | 'audio_retained_bytes'>) => {
      const id = `g_evt_${String(eventSeqRef.current++).padStart(4, '0')}`;
      const full: GuardianEvent = {
        ...evt,
        id,
        timestamp: formatClock(),
        audio_retained_bytes: 0,
      };
      setEvents((prev) => [full, ...prev].slice(0, 35));
      setActiveAlert(full);
      return full;
    },
    []
  );

  // Pas d'écoute micro automatique : les réponses patient se font uniquement par bouton tactile.

  const selectPatient = useCallback(
    (ref: string) => {
      const target = patients.find((p) => p.patient_ref === ref);
      if (!target) return;
      setActivePatientRef(ref);
      if (target.lang) setLangState(target.lang);
      setPosture('LYING');
      setKinematicEvent(null);
      setNumTargets(1);
      setImuTiltDeg(0);
      setCarePaused(false);
      setMicActive(false);
      setMicRemainingS(0);
      setVoiceTriageResult(null);
      setActiveAlert(null);
      stopAllDeviceAudio();

      if (backendConnected) {
        void fetch(`${GUARDIAN_API_BASE}/api/patients/${encodeURIComponent(ref)}/select`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lang: target.lang ?? lang, civility: target.civility ?? null }),
        }).catch(() => {});
      }
    },
    [backendConnected, lang, patients]
  );

  const updatePatientConfig = useCallback(
    (
      ref: string,
      patch: {
        flags?: Partial<GuardianFlags>;
        hendrich2Items?: Partial<Hendrich2Items>;
        lang?: GuardianLang;
        civility?: 'M' | 'F' | null;
      }
    ) => {
      setPatients((prev) =>
        prev.map((p) => {
          if (p.patient_ref !== ref) return p;
          const nextFlags: GuardianFlags = { ...p.flags, ...(patch.flags ?? {}) };
          // Keep Hendrich II items synchronized with matching clinical flags when edited
          const nextItems: Hendrich2Items = {
            ...p.hendrich2.items,
            ...(patch.hendrich2Items ?? {}),
          };
          if (patch.flags?.cognitive_impairment !== undefined && patch.hendrich2Items?.confusion_disorientation === undefined) {
            nextItems.confusion_disorientation = patch.flags.cognitive_impairment;
          }
          if (patch.flags?.diuretic_active !== undefined && patch.hendrich2Items?.altered_elimination === undefined) {
            nextItems.altered_elimination = patch.flags.diuretic_active;
          }
          if (patch.flags?.ortho_hypotension !== undefined && patch.hendrich2Items?.dizziness_vertigo === undefined) {
            nextItems.dizziness_vertigo = patch.flags.ortho_hypotension;
          }
          if (patch.hendrich2Items?.confusion_disorientation !== undefined && patch.flags?.cognitive_impairment === undefined) {
            nextFlags.cognitive_impairment = patch.hendrich2Items.confusion_disorientation;
          }
          if (patch.hendrich2Items?.altered_elimination !== undefined && patch.flags?.diuretic_active === undefined) {
            nextFlags.diuretic_active = patch.hendrich2Items.altered_elimination;
          }
          if (patch.hendrich2Items?.dizziness_vertigo !== undefined && patch.flags?.ortho_hypotension === undefined) {
            nextFlags.ortho_hypotension = patch.hendrich2Items.dizziness_vertigo;
          }

          const nextH2 = computeHendrich2(nextItems);
          const fallHist = hasFallHistoryText(p.medical_history);
          const nextRiskLevel = deriveRiskLevel(nextH2, nextFlags, fallHist);
          return {
            ...p,
            flags: nextFlags,
            hendrich2: nextH2,
            risk_score: nextH2.score,
            risk_level: nextRiskLevel,
            risk_reasons: buildHendrich2Reasons(nextH2),
            lang: patch.lang ?? p.lang ?? 'fr',
            civility: patch.civility !== undefined ? patch.civility : p.civility,
            is_customized: true,
          };
        })
      );

      if (patch.lang && ref === activePatientRef) {
        setLangState(patch.lang);
      }

      if (backendConnected) {
        void fetch(`${GUARDIAN_API_BASE}/api/patients/${encodeURIComponent(ref)}/config`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            flags: patch.flags ?? {},
            hendrich2_items: patch.hendrich2Items,
            lang: patch.lang,
            civility: patch.civility,
            select: ref === activePatientRef,
          }),
        }).catch(() => {});
      }
    },
    [activePatientRef, backendConnected]
  );

  const resetPatientConfig = useCallback(
    (ref: string) => {
      const original = BASE_PATIENTS.find((p) => p.patient_ref === ref);
      if (!original) return;
      setPatients((prev) => prev.map((p) => (p.patient_ref === ref ? { ...original } : p)));
      if (backendConnected) {
        void fetch(`${GUARDIAN_API_BASE}/api/patients/${encodeURIComponent(ref)}/reset-config`, {
          method: 'POST',
        }).catch(() => {});
      }
    },
    [backendConnected]
  );

  const setAmbientLux = useCallback(
    (lux: number) => {
      const clamped = Math.max(0, Math.min(300, lux));
      setAmbientLuxState(clamped);
      if (backendConnected) {
        void fetch(`${GUARDIAN_API_BASE}/api/lux`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ambient_lux: clamped }),
        }).catch(() => {});
      }
    },
    [backendConnected]
  );

  const setLang = useCallback(
    (nextLang: GuardianLang) => {
      setLangState(nextLang);
      updatePatientConfig(activePatientRef, { lang: nextLang });
    },
    [activePatientRef, updatePatientConfig]
  );

  const triggerScenario = useCallback(
    (scenario: GuardianScenarioId, targetPatientRef?: string) => {
      const patient =
        (targetPatientRef ? patients.find((p) => p.patient_ref === targetPatientRef) : activePatient) ??
        activePatient;
      if (targetPatientRef && targetPatientRef !== activePatientRef) {
        setActivePatientRef(targetPatientRef);
      }

      let nextPosture: PostureState = 'LYING';
      let nextKin: KinematicEvent = null;
      let nextTargets = 1;
      let nextImu = 0;
      let nextConf = 0.94;
      let nextCarePaused = false;

      switch (scenario) {
        case 'calm':
          nextPosture = 'LYING';
          nextKin = null;
          nextConf = 0.96;
          break;
        case 'sit_up':
          nextPosture = 'SITTING_IN_BED';
          nextKin = null;
          nextConf = 0.91;
          break;
        case 'fast_sit_up':
          nextPosture = 'SITTING_IN_BED';
          nextKin = 'FAST_SIT_UP';
          nextConf = 0.93;
          break;
        case 'bed_edge':
          nextPosture = 'BED_EDGE';
          nextKin = null;
          nextConf = 0.92;
          break;
        case 'standing':
          nextPosture = 'STANDING';
          nextKin = null;
          nextConf = 0.95;
          break;
        case 'fall':
          nextPosture = 'FALL';
          nextKin = null;
          nextConf = 0.97;
          break;
        case 'agitation':
          nextPosture = 'LYING';
          nextKin = 'AGITATION';
          nextConf = 0.89;
          break;
        case 'caregiver_visit':
          nextPosture = 'BED_EDGE';
          nextTargets = 2;
          nextConf = 0.94;
          break;
        case 'imu_shock':
          nextPosture = 'LYING';
          nextImu = 14.5;
          nextConf = 1.0;
          break;
      }

      setPosture(nextPosture);
      setKinematicEvent(nextKin);
      setNumTargets(nextTargets);
      setImuTiltDeg(nextImu);
      setConfidence(nextConf);
      setCarePaused(nextCarePaused);
      setVoiceTriageResult(null);

      const nextDecision = evaluateGuardianDecision({
        patient,
        posture: nextPosture,
        kinematicEvent: nextKin,
        ambientLux,
        numTargets: nextTargets,
        carePaused: nextCarePaused,
        imuTiltDeg: nextImu,
        heartbeatOk: true,
        confidence: nextConf,
        lang: patient.lang ?? lang,
      });

      setRiskHistory((prev) => [
        ...prev.slice(-11),
        {
          time: formatShortClock(),
          risk: nextDecision.risk_pct,
          posture: nextPosture,
          alert: nextDecision.alert_level,
        },
      ]);

      if (nextDecision.opens_mic) {
        setMicActive(true);
        setMicRemainingS(15);
      } else {
        setMicActive(false);
        setMicRemainingS(0);
      }

      if (nextDecision.alert_level === 'NONE') {
        if (scenario === 'calm' || scenario === 'caregiver_visit') {
          setActiveAlert(null);
          stopAllDeviceAudio();
        }
      } else if (nextDecision.event_name && nextDecision.priority) {
        pushEvent({
          bed_id: patient.bed_id,
          patient_ref: patient.patient_ref,
          event: nextDecision.event_name,
          alert_level: nextDecision.alert_level,
          voice_id_triggered: nextDecision.voice_id,
          confidence: nextDecision.confidence,
          priority: nextDecision.priority,
          details: nextDecision.decision_reason,
          pager_enabled: patient.flags.pager_enabled,
          acknowledged: false,
        });
        playDectPagerAlert(nextDecision.alert_level, muted, patient.flags.pager_enabled);
      }

      if (nextDecision.vocal_brake_active && !nextDecision.device_screen.audio_muted) {
        playStudioVoice({
          voiceId: nextDecision.voice_id,
          lang: patient.lang ?? lang,
          gender: voiceGender,
          fallbackText: nextDecision.vocal_prompt,
          muted,
          deafMode: patient.flags.hearing_impaired,
        });
      } else if (scenario === 'calm' || scenario === 'caregiver_visit') {
        stopAllDeviceAudio();
      }
    },
    [activePatient, activePatientRef, ambientLux, lang, muted, patients, pushEvent, voiceGender]
  );

  const toggleCarePause = useCallback(() => {
    setCarePaused((prev) => {
      const next = !prev;
      if (next) {
        setActiveAlert(null);
        setMicActive(false);
        stopAllDeviceAudio();
      }
      if (backendConnected) {
        void fetch(`${GUARDIAN_API_BASE}${next ? '/api/pause-care' : '/api/resume-care'}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: next ? JSON.stringify({ duration_sec: 600 }) : undefined,
        }).catch(() => {});
      }
      return next;
    });
  }, [backendConnected]);

  const recalibrateImu = useCallback(() => {
    setImuTiltDeg(0);
    setActiveAlert(null);
    if (backendConnected) {
      void fetch(`${GUARDIAN_API_BASE}/api/imu-tilt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tilt_deg: 0, heartbeat_ok: true }),
      }).catch(() => {});
    }
  }, [backendConnected]);

  const acknowledgeAlert = useCallback(() => {
    setActiveAlert(null);
    setMicActive(false);
    setMicRemainingS(0);
    stopAllDeviceAudio();
    setEvents((prev) => prev.map((e) => ({ ...e, acknowledged: true })));
    if (backendConnected) {
      void fetch(`${GUARDIAN_API_BASE}/api/acknowledge`, { method: 'POST' }).catch(() => {});
    }
  }, [backendConnected]);

  const submitVoiceTriage = useCallback(
    (conscious: boolean, painReported: string | null) => {
      setMicActive(false);
      setMicRemainingS(0);
      const priority: 'CRITICAL' | 'HIGH' | 'MEDIUM' = !conscious
        ? 'CRITICAL'
        : painReported
          ? 'HIGH'
          : 'MEDIUM';
      const triage: VoiceTriageResult = {
        conscious,
        pain_reported: painReported,
        priority,
      };
      setVoiceTriageResult(triage);
      pushEvent({
        bed_id: activePatient.bed_id,
        patient_ref: activePatient.patient_ref,
        event: 'voice_triage_completed',
        alert_level: priority === 'MEDIUM' ? 'PRE_ALERT_ORANGE' : 'CRITICAL_RED',
        voice_id_triggered: 'VOICE_CHECK_DISTRESS',
        confidence: 0.97,
        priority,
        details: !conscious
          ? 'Urgence immédiate signalée par bouton — Escalade Critique.'
          : painReported
            ? `Patient conscient · Douleur signalée : ${painReported}.`
            : 'Patient conscient sans douleur aiguë — aide au relevage demandée.',
        voice_triage: triage,
        pager_enabled: activePatient.flags.pager_enabled,
        acknowledged: false,
      });

      if (backendConnected) {
        void fetch(`${GUARDIAN_API_BASE}/api/voice-triage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(triage),
        }).catch(() => {});
      }
    },
    [activePatient, backendConnected, pushEvent]
  );

  const playCurrentGuidance = useCallback(() => {
    if (activePatient.flags.hearing_impaired) return;
    playStudioVoice({
      voiceId:
        decision.voice_id !== 'SILENT_NO_ACTION' && decision.voice_id !== 'LED_GUIDANCE_ONLY'
          ? decision.voice_id
          : 'VOICE_ORTHO_SLOW',
      lang,
      gender: voiceGender,
      fallbackText: decision.vocal_prompt ?? decision.device_screen.message,
      muted,
      deafMode: activePatient.flags.hearing_impaired,
    });
  }, [activePatient.flags.hearing_impaired, decision, lang, muted, voiceGender]);

  const previewVoiceSample = useCallback(() => {
    const sampleId = activePatient.flags.cognitive_impairment
      ? 'VOICE_REORIENT_CALM'
      : activePatient.flags.sedative_active
        ? 'VOICE_SEDATIVE_WAIT'
        : activePatient.flags.diuretic_active
          ? 'VOICE_URGENCY_TOILET'
          : activePatient.flags.mobility_aid
            ? 'VOICE_MOBILITY_AID'
            : 'VOICE_ORTHO_SLOW';
    playStudioVoice({
      voiceId: sampleId,
      lang,
      gender: voiceGender,
      muted: false,
      deafMode: false,
    });
  }, [activePatient.flags, lang, voiceGender]);

  const recordPatientInteraction = useCallback(
    (title: string, priority: 'HIGH' | 'MEDIUM' | 'CRITICAL', details: string) => {
      pushEvent({
        bed_id: activePatient.bed_id,
        patient_ref: activePatient.patient_ref,
        event: title,
        alert_level: priority === 'CRITICAL' ? 'CRITICAL_RED' : 'PRE_ALERT_ORANGE',
        voice_id_triggered: activePatient.flags.hearing_impaired
          ? 'VISUAL_ONLY_DEAF'
          : 'VOICE_CHECK_DISTRESS',
        confidence: 1.0,
        priority,
        details,
        pager_enabled: activePatient.flags.pager_enabled,
        acknowledged: false,
      });
      playDectPagerAlert(
        priority === 'CRITICAL' ? 'CRITICAL_RED' : 'PRE_ALERT_ORANGE',
        muted,
        activePatient.flags.pager_enabled
      );
    },
    [activePatient, muted, pushEvent]
  );

  const value = useMemo<GuardianStoreValue>(
    () => ({
      patients,
      activePatient,
      activePatientRef,
      decision,
      events,
      activeAlert,
      riskHistory,
      posture,
      kinematicEvent,
      ambientLux,
      numTargets,
      carePaused,
      imuTiltDeg,
      micActive,
      micRemainingS,
      voiceTriageResult,
      lang,
      voiceGender,
      muted,
      speaker,
      nurseLockMode,
      backendConnected,
      selectPatient,
      updatePatientConfig,
      resetPatientConfig,
      setAmbientLux,
      setLang,
      setVoiceGender,
      setMuted,
      toggleMuted,
      setNurseLockMode,
      triggerScenario,
      toggleCarePause,
      recalibrateImu,
      acknowledgeAlert,
      submitVoiceTriage,
      playCurrentGuidance,
      previewVoiceSample,
      recordPatientInteraction,
    }),
    [
      patients,
      activePatient,
      activePatientRef,
      decision,
      events,
      activeAlert,
      riskHistory,
      posture,
      kinematicEvent,
      ambientLux,
      numTargets,
      carePaused,
      imuTiltDeg,
      micActive,
      micRemainingS,
      voiceTriageResult,
      lang,
      voiceGender,
      muted,
      speaker,
      nurseLockMode,
      backendConnected,
      selectPatient,
      updatePatientConfig,
      resetPatientConfig,
      setAmbientLux,
      setLang,
      setVoiceGender,
      setMuted,
      toggleMuted,
      triggerScenario,
      toggleCarePause,
      recalibrateImu,
      acknowledgeAlert,
      submitVoiceTriage,
      playCurrentGuidance,
      previewVoiceSample,
      recordPatientInteraction,
    ]
  );

  return <GuardianStoreContext.Provider value={value}>{children}</GuardianStoreContext.Provider>;
}

export function useGuardianStore(): GuardianStoreValue {
  const ctx = useContext(GuardianStoreContext);
  if (!ctx) {
    throw new Error('useGuardianStore doit être utilisé dans GuardianStoreProvider');
  }
  return ctx;
}
