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
import { VigilanceApiClient, type ConnectionMode } from '../api/client';
import { createInitialEvents, createInitialRooms } from '../data/mockRooms';
import { ALERT_THRESHOLD_PCT } from './config';
import { evaluateFrames, generateScenarioFrames, LEVEL_LABELS } from './rules';
import type {
  ColorblindMode,
  PatientFeeling,
  PatientNeedId,
  RoomEvent,
  RoomState,
  ScenarioName,
  SensorFrame,
  VigilanceLevel,
} from '../types';

export const PATIENT_NEED_META: Record<
  PatientNeedId,
  { label: string; reason: string; level: VigilanceLevel; riskIndex: number }
> = {
  toilettes: {
    label: 'Toilettes',
    reason: 'Besoin exprimé : aller aux toilettes',
    level: 2,
    riskIndex: 74,
  },
  boire: {
    label: 'Boire',
    reason: 'Besoin exprimé : boire de l’eau',
    level: 1,
    riskIndex: 48,
  },
  douleur: {
    label: "J'ai mal",
    reason: 'Besoin exprimé : douleur signalée',
    level: 3,
    riskIndex: 90,
  },
  lever: {
    label: 'Me lever',
    reason: 'Besoin exprimé : aide pour se lever',
    level: 2,
    riskIndex: 76,
  },
  confort: {
    label: 'Confort',
    reason: 'Besoin exprimé : ajuster le confort',
    level: 1,
    riskIndex: 50,
  },
  parler: {
    label: 'Parler',
    reason: 'Besoin exprimé : parler à un soignant',
    level: 2,
    riskIndex: 62,
  },
};

export type ThemeMode = 'light' | 'dark';

interface RoomStoreValue {
  rooms: RoomState[];
  events: RoomEvent[];
  activeFrames: SensorFrame[];
  activeScenario: ScenarioName;
  demoRoom: string;
  demoIsLive: boolean;
  alertThresholdPct: number;
  connectionMode: ConnectionMode;
  connectionLost: boolean;
  theme: ThemeMode;
  cvdMode: ColorblindMode;
  reducedMotionOverride: boolean;
  setTheme: (t: ThemeMode) => void;
  toggleTheme: () => void;
  setCvdMode: (m: ColorblindMode) => void;
  setReducedMotionOverride: (v: boolean) => void;
  setDemoIsLive: (v: boolean) => void;
  runScenario: (scenario: ScenarioName, room?: string) => void;
  triggerThresholdAlert: (room?: string, pct?: number) => void;
  calmRoomFromPatient: (room: string) => void;
  confirmAlert: (room: string) => void;
  dismissAlert: (room: string) => void;
  markVisited: (room: string, caregiver?: string) => void;
  triggerPatientCall: (room: string) => void;
  reportPatientFeeling: (
    room: string,
    feeling: PatientFeeling,
    channel?: 'touch' | 'voice'
  ) => void;
  reportPatientNeed: (
    room: string,
    need: PatientNeedId,
    channel?: 'touch' | 'voice'
  ) => void;
  resetRoomToCheckIn: (room: string) => void;
  toggleSensorOffline: (room: string) => void;
  tryConnectBackend: () => void;
  simulateConnectionDrop: () => void;
  resetDemo: () => void;
}

const RoomStoreContext = createContext<RoomStoreValue | null>(null);

const SYNC_CHANNEL = 'vigilance-chutes-sync';

function nowClock(): string {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

function nowShortClock(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function RoomStoreProvider({ children }: { children: ReactNode }) {
  const [rooms, setRooms] = useState<RoomState[]>(() => createInitialRooms());
  const [events, setEvents] = useState<RoomEvent[]>(() => createInitialEvents());
  const [activeScenario, setActiveScenario] = useState<ScenarioName>('normal');
  const [activeFrames, setActiveFrames] = useState<SensorFrame[]>(() =>
    generateScenarioFrames('normal', '203', 'simulated')
  );
  const [demoIsLive, setDemoIsLive] = useState<boolean>(false);
  const [connectionMode, setConnectionMode] = useState<ConnectionMode>('simulated');
  const [connectionLost, setConnectionLost] = useState<boolean>(false);
  const [theme, setTheme] = useState<ThemeMode>('dark');
  const [cvdMode, setCvdMode] = useState<ColorblindMode>('none');
  const [reducedMotionOverride, setReducedMotionOverride] = useState<boolean>(false);

  const eventCounterRef = useRef(10);
  const autoCycleSecondsRef = useRef(0);
  const autoCyclePausedRef = useRef(false);
  const apiRef = useRef<VigilanceApiClient | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (cvdMode === 'none') {
      document.documentElement.removeAttribute('data-cvd');
    } else {
      document.documentElement.setAttribute('data-cvd', cvdMode);
    }
  }, [cvdMode]);

  useEffect(() => {
    if (reducedMotionOverride) {
      document.documentElement.setAttribute('data-reduced-motion', 'true');
    } else {
      document.documentElement.removeAttribute('data-reduced-motion');
    }
  }, [reducedMotionOverride]);

  const broadcastState = useCallback((nextRooms: RoomState[], nextEvents?: RoomEvent[]) => {
    try {
      channelRef.current?.postMessage({
        type: 'sync',
        rooms: nextRooms,
        events: nextEvents,
      });
    } catch {
      // Ignore BroadcastChannel errors
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(SYNC_CHANNEL);
    channelRef.current = ch;
    ch.onmessage = (evt) => {
      const payload = evt.data as { type?: string; rooms?: RoomState[]; events?: RoomEvent[] };
      if (payload?.type === 'sync') {
        autoCyclePausedRef.current = true;
        if (Array.isArray(payload.rooms)) setRooms(payload.rooms);
        if (Array.isArray(payload.events)) setEvents(payload.events);
      }
    };
    return () => {
      ch.close();
      channelRef.current = null;
    };
  }, []);

  const appendEvent = useCallback(
    (
      room: string,
      type: RoomEvent['type'],
      title: string,
      reasons: string[],
      source: RoomEvent['source']
    ) => {
      eventCounterRef.current += 1;
      const evt: RoomEvent = {
        id: `evt_${String(eventCounterRef.current).padStart(4, '0')}`,
        room,
        time: nowClock(),
        type,
        title,
        reasons,
        status: 'en_attente',
        source,
      };
      setEvents((prev) => [evt, ...prev].slice(0, 40));
    },
    []
  );

  // Incrémente uniquement la durée écoulée (aucune escalade ni alerte automatique sans bouton)
  useEffect(() => {
    const timer = window.setInterval(() => {
      setRooms((prev) => prev.map((r) => ({ ...r, since_s: r.since_s + 1 })));
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  // Client backend REST + WebSocket (mode auto : se branche si présent, sinon reste en simulé)
  useEffect(() => {
    const client = new VigilanceApiClient(
      (update) => {
        if (update.rooms && update.rooms.length > 0) {
          autoCyclePausedRef.current = true;
          setRooms(update.rooms);
        } else if (update.room) {
          autoCyclePausedRef.current = true;
          const incoming = update.room;
          setRooms((prev) => {
            const exists = prev.some((r) => r.room === incoming.room);
            return exists
              ? prev.map((r) => (r.room === incoming.room ? incoming : r))
              : [...prev, incoming];
          });
        }
        if (update.events) {
          setEvents(update.events);
        } else if (update.event) {
          const ev = update.event;
          setEvents((prev) => [ev, ...prev].slice(0, 40));
        }
      },
      (connected, lost) => {
        if (connected) {
          setConnectionMode('live');
          setConnectionLost(false);
        } else if (lost) {
          setConnectionMode('rejeu_degrade');
          setConnectionLost(true);
        } else {
          setConnectionMode('simulated');
          setConnectionLost(false);
        }
      }
    );
    apiRef.current = client;
    void client.init();
    return () => client.dispose();
  }, []);

  const updateRoomsAndSync = useCallback(
    (updater: (prev: RoomState[]) => RoomState[]) => {
      setRooms((prev) => {
        const next = updater(prev);
        broadcastState(next);
        return next;
      });
    },
    [broadcastState]
  );

  const runScenario = useCallback(
    (scenario: ScenarioName, room = '203') => {
      autoCyclePausedRef.current = true;
      const source = demoIsLive ? 'camera' : 'simulated';
      const frames = generateScenarioFrames(scenario, room, source);
      const evaluation = evaluateFrames(frames, { isNight: true });

      setActiveScenario(scenario);
      setActiveFrames(frames);

      updateRoomsAndSync((prev) =>
        prev.map((r) => {
          if (r.room !== room) return r;
          const wakesTablet = evaluation.riskIndex >= ALERT_THRESHOLD_PCT;
          return {
            ...r,
            level: evaluation.level,
            label: evaluation.label,
            reasons: evaluation.reasons,
            since_s: 1,
            sensor: 'online',
            night_light: evaluation.nightLight,
            patient_call: false,
            confirmed: false,
            source,
            trend: [...r.trend.slice(1), evaluation.level],
            device_state: wakesTablet ? 'prevenue' : 'calme',
            risk_index: evaluation.riskIndex,
          };
        })
      );

      if (evaluation.eventType && evaluation.eventTitle) {
        appendEvent(room, evaluation.eventType, evaluation.eventTitle, evaluation.reasons, source);
      }

      if (connectionMode === 'live') {
        void apiRef.current?.triggerScenario(scenario);
      }
    },
    [appendEvent, connectionMode, demoIsLive, updateRoomsAndSync]
  );

  const triggerThresholdAlert = useCallback(
    (room = '203', pct = 78) => {
      autoCyclePausedRef.current = true;
      const clampedPct = Math.max(ALERT_THRESHOLD_PCT, Math.min(99, pct));
      const level: VigilanceLevel = clampedPct >= 85 ? 3 : 2;
      const source = demoIsLive && room === '203' ? 'camera' : 'simulated';

      updateRoomsAndSync((prev) =>
        prev.map((r) =>
          r.room === room
            ? {
                ...r,
                level,
                label: LEVEL_LABELS[level],
                reasons: ['Mouvement inhabituel — vérification patient'],
                since_s: 1,
                sensor: 'online',
                night_light: 'on',
                patient_call: false,
                confirmed: false,
                device_state: 'prevenue',
                trend: [...r.trend.slice(1), level],
                risk_index: clampedPct,
              }
            : r
        )
      );

      appendEvent(
        room,
        'sortie_lit',
        'Seuil de vigilance dépassé',
        [`Indice à ${clampedPct} % — vérification demandée sur tablette`],
        source
      );
    },
    [appendEvent, demoIsLive, updateRoomsAndSync]
  );

  const calmRoomFromPatient = useCallback(
    (room: string) => {
      autoCyclePausedRef.current = true;
      updateRoomsAndSync((prev) =>
        prev.map((r) =>
          r.room === room
            ? {
                ...r,
                level: 0,
                label: LEVEL_LABELS[0],
                reasons: ['Patient rassuré : Bien'],
                since_s: 1,
                patient_call: false,
                confirmed: false,
                device_state: 'calme',
                last_feeling: 'bien',
                last_need: undefined,
                trend: [...r.trend.slice(1), 0],
                risk_index: 8,
              }
            : r
        )
      );
    },
    [updateRoomsAndSync]
  );

  const confirmAlert = useCallback(
    (room: string) => {
      autoCyclePausedRef.current = true;
      updateRoomsAndSync((prev) =>
        prev.map((r) =>
          r.room === room
            ? {
                ...r,
                confirmed: true,
                device_state: 'intervenue',
                last_visit: { by: 'Léa', at: nowShortClock() },
              }
            : r
        )
      );

      setEvents((prev) => {
        const target = prev.find((e) => e.room === room && e.status === 'en_attente');
        if (connectionMode === 'live') {
          void apiRef.current?.confirmAlert(room, target?.id);
        }
        return prev.map((e) =>
          e.room === room && e.status === 'en_attente' ? { ...e, status: 'confirmee' } : e
        );
      });
    },
    [connectionMode, updateRoomsAndSync]
  );

  const dismissAlert = useCallback(
    (room: string) => {
      autoCyclePausedRef.current = true;
      updateRoomsAndSync((prev) =>
        prev.map((r) =>
          r.room === room
            ? {
                ...r,
                level: 0,
                label: LEVEL_LABELS[0],
                reasons: ['Alerte écartée par un soignant'],
                since_s: 1,
                patient_call: false,
                confirmed: false,
                device_state: 'ecartee',
                last_need: undefined,
                trend: [...r.trend.slice(1), 0],
                risk_index: 8,
              }
            : r
        )
      );

      setEvents((prev) => {
        const target = prev.find((e) => e.room === room && e.status === 'en_attente');
        if (connectionMode === 'live') {
          void apiRef.current?.dismissAlert(room, target?.id);
        }
        return prev.map((e) =>
          e.room === room && e.status === 'en_attente' ? { ...e, status: 'ecartee' } : e
        );
      });
    },
    [connectionMode, updateRoomsAndSync]
  );

  const markVisited = useCallback(
    (room: string, caregiver = 'Léa') => {
      autoCyclePausedRef.current = true;
      updateRoomsAndSync((prev) =>
        prev.map((r) =>
          r.room === room
            ? {
                ...r,
                level: 0,
                label: LEVEL_LABELS[0],
                reasons: ['Visite effectuée — activité habituelle'],
                since_s: 1,
                patient_call: false,
                confirmed: false,
                device_state: 'intervenue',
                last_need: undefined,
                last_visit: { by: caregiver, at: nowShortClock() },
                trend: [...r.trend.slice(1), 0],
                risk_index: 8,
              }
            : r
        )
      );
      if (connectionMode === 'live') {
        void apiRef.current?.markVisited(room);
      }
    },
    [connectionMode, updateRoomsAndSync]
  );

  const triggerPatientCall = useCallback(
    (room: string) => {
      autoCyclePausedRef.current = true;
      updateRoomsAndSync((prev) =>
        prev.map((r) =>
          r.room === room
            ? {
                ...r,
                level: 3,
                label: LEVEL_LABELS[3],
                reasons: ['Appel patient déclenché', 'Présence à vérifier en chambre'],
                since_s: 1,
                patient_call: true,
                confirmed: false,
                device_state: 'prevenue',
                trend: [...r.trend.slice(1), 3],
                risk_index: 92,
              }
            : r
        )
      );
      appendEvent(
        room,
        'appel_patient',
        'Appel patient',
        ['Appel patient déclenché depuis la tablette'],
        demoIsLive && room === '203' ? 'camera' : 'simulated'
      );
      if (connectionMode === 'live') {
        void apiRef.current?.triggerCall(room);
      }
    },
    [appendEvent, connectionMode, demoIsLive, updateRoomsAndSync]
  );

  const reportPatientFeeling = useCallback(
    (room: string, feeling: PatientFeeling, channel: 'touch' | 'voice' = 'touch') => {
      autoCyclePausedRef.current = true;
      const source = demoIsLive && room === '203' ? 'camera' : 'simulated';

      updateRoomsAndSync((prev) =>
        prev.map((r) => {
          if (r.room !== room) return r;
          if (feeling === 'bien') {
            return {
              ...r,
              level: 0,
              label: LEVEL_LABELS[0],
              reasons: ['Ressenti patient : Bien'],
              since_s: 1,
              patient_call: false,
              confirmed: false,
              device_state: 'calme',
              last_feeling: 'bien',
              last_need: undefined,
              trend: [...r.trend.slice(1), 0],
              risk_index: 6,
            };
          }
          if (feeling === 'moyen') {
            return {
              ...r,
              level: 1,
              label: LEVEL_LABELS[1],
              reasons: ['Ressenti patient : Moyen — à vérifier'],
              since_s: 1,
              patient_call: false,
              confirmed: false,
              device_state: 'prevenue',
              last_feeling: 'moyen',
              trend: [...r.trend.slice(1), 1],
              risk_index: 42,
            };
          }
          return {
            ...r,
            level: 3,
            label: LEVEL_LABELS[3],
            reasons: ['Ressenti patient : Pas bien — présence à vérifier'],
            since_s: 1,
            patient_call: true,
            confirmed: false,
            device_state: 'prevenue',
            last_feeling: 'pas_bien',
            trend: [...r.trend.slice(1), 3],
            risk_index: 92,
          };
        })
      );

      if (feeling === 'moyen') {
        appendEvent(
          room,
          'sortie_lit',
          'Ressenti patient : Moyen',
          ['Le patient a indiqué « Moyen » sur la tablette'],
          source
        );
      } else if (feeling === 'pas_bien') {
        appendEvent(
          room,
          'appel_patient',
          'Ressenti patient : Pas bien',
          ['Le patient a indiqué « Pas bien » sur la tablette'],
          source
        );
      }

      if (connectionMode === 'live') {
        void apiRef.current?.sendPatientResponse(room, { feeling, channel });
      }
    },
    [appendEvent, connectionMode, demoIsLive, updateRoomsAndSync]
  );

  const reportPatientNeed = useCallback(
    (room: string, need: PatientNeedId, channel: 'touch' | 'voice' = 'touch') => {
      autoCyclePausedRef.current = true;
      const meta = PATIENT_NEED_META[need];
      const source = demoIsLive && room === '203' ? 'camera' : 'simulated';

      updateRoomsAndSync((prev) =>
        prev.map((r) =>
          r.room === room
            ? {
                ...r,
                level: meta.level,
                label: LEVEL_LABELS[meta.level],
                reasons: [meta.reason, 'Présence ou accompagnement demandé'],
                since_s: 1,
                patient_call: true,
                confirmed: false,
                device_state: 'prevenue',
                last_need: need,
                trend: [...r.trend.slice(1), meta.level],
                risk_index: meta.riskIndex,
              }
            : r
        )
      );

      appendEvent(
        room,
        'appel_patient',
        `Besoin patient : ${meta.label}`,
        [meta.reason],
        source
      );

      if (connectionMode === 'live') {
        void apiRef.current?.sendPatientResponse(room, { need, channel });
      }
    },
    [appendEvent, connectionMode, demoIsLive, updateRoomsAndSync]
  );

  const resetRoomToCheckIn = useCallback(
    (room: string) => {
      updateRoomsAndSync((prev) =>
        prev.map((r) =>
          r.room === room
            ? {
                ...r,
                level: 0,
                label: LEVEL_LABELS[0],
                reasons: ['Activité habituelle'],
                since_s: 1,
                patient_call: false,
                confirmed: false,
                device_state: 'calme',
                last_need: undefined,
                risk_index: 8,
              }
            : r
        )
      );
    },
    [updateRoomsAndSync]
  );

  const toggleSensorOffline = useCallback(
    (room: string) => {
      autoCyclePausedRef.current = true;
      updateRoomsAndSync((prev) =>
        prev.map((r) => {
          if (r.room !== room) return r;
          const goingOffline = r.sensor === 'online';
          if (goingOffline) {
            appendEvent(
              room,
              'capteur_hors_ligne',
              'Capteur hors ligne',
              ['Perte de signal capteur — chambre non surveillée'],
              r.source
            );
          }
          return {
            ...r,
            sensor: goingOffline ? 'offline' : 'online',
            label: goingOffline ? 'Capteur hors ligne' : LEVEL_LABELS[r.level],
            reasons: goingOffline
              ? ['Capteur hors ligne — chambre non surveillée']
              : ['Capteur rétabli'],
            since_s: 1,
            risk_index: goingOffline
              ? null
              : r.level === 3
                ? 92
                : r.level === 2
                  ? 64
                  : r.level === 1
                    ? 40
                    : 10,
          };
        })
      );
    },
    [appendEvent, updateRoomsAndSync]
  );

  const tryConnectBackend = useCallback(() => {
    void apiRef.current?.init();
  }, []);

  const simulateConnectionDrop = useCallback(() => {
    setConnectionMode('rejeu_degrade');
    setConnectionLost(true);
  }, []);

  const resetDemo = useCallback(() => {
    autoCyclePausedRef.current = false;
    autoCycleSecondsRef.current = 0;
    const freshRooms = createInitialRooms();
    const freshEvents = createInitialEvents();
    setRooms(freshRooms);
    setEvents(freshEvents);
    broadcastState(freshRooms, freshEvents);
    setActiveScenario('normal');
    setActiveFrames(generateScenarioFrames('normal', '203', 'simulated'));
    setConnectionLost(false);
    setConnectionMode('simulated');
  }, [broadcastState]);

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'light' ? 'dark' : 'light'));
  }, []);

  const value = useMemo<RoomStoreValue>(
    () => ({
      rooms,
      events,
      activeFrames,
      activeScenario,
      demoRoom: '203',
      demoIsLive,
      alertThresholdPct: ALERT_THRESHOLD_PCT,
      connectionMode,
      connectionLost,
      theme,
      cvdMode,
      reducedMotionOverride,
      setTheme,
      toggleTheme,
      setCvdMode,
      setReducedMotionOverride,
      setDemoIsLive,
      runScenario,
      triggerThresholdAlert,
      calmRoomFromPatient,
      confirmAlert,
      dismissAlert,
      markVisited,
      triggerPatientCall,
      reportPatientFeeling,
      reportPatientNeed,
      resetRoomToCheckIn,
      toggleSensorOffline,
      tryConnectBackend,
      simulateConnectionDrop,
      resetDemo,
    }),
    [
      rooms,
      events,
      activeFrames,
      activeScenario,
      demoIsLive,
      connectionMode,
      connectionLost,
      theme,
      cvdMode,
      reducedMotionOverride,
      toggleTheme,
      runScenario,
      triggerThresholdAlert,
      calmRoomFromPatient,
      confirmAlert,
      dismissAlert,
      markVisited,
      triggerPatientCall,
      reportPatientFeeling,
      reportPatientNeed,
      resetRoomToCheckIn,
      toggleSensorOffline,
      tryConnectBackend,
      simulateConnectionDrop,
      resetDemo,
    ]
  );

  return <RoomStoreContext.Provider value={value}>{children}</RoomStoreContext.Provider>;
}

export function useRoomStore(): RoomStoreValue {
  const ctx = useContext(RoomStoreContext);
  if (!ctx) {
    throw new Error('useRoomStore must be used inside RoomStoreProvider');
  }
  return ctx;
}
