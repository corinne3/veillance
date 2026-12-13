import { useEffect, useMemo, useRef, useState } from 'react';
import { LevelIcon } from '../components/LevelIcon';
import { NeedPictogram } from '../components/NeedPictogram';
import { NurseSpaceSheet, type NurseTabId } from '../components/NurseSpaceSheet';
import { SmileyIcon } from '../components/SmileyIcon';
import {
  playSoftConfirmTone,
  triggerVibration,
} from '../lib/audioFeedback';
import {
  canRequestFullscreen,
  isFullscreenActive,
  isStandalonePwa,
  subscribeFullscreen,
  toggleBrowserFullscreen,
} from '../lib/fullscreen';
import {
  POSTURE_LABELS_FR,
  VOICE_ACTORS,
  type LedState,
} from '../lib/guardianEngine';
import { useGuardianStore } from '../lib/guardianStore';
import { DEVICE_MESSAGES } from '../lib/rules';
import { navigate } from '../lib/router';
import { PATIENT_NEED_META, useRoomStore } from '../lib/roomStore';
import { playStudioVoice, stopAllDeviceAudio } from '../lib/studioAudio';
import type { PatientFeeling, PatientNeedId } from '../types';
import '../styles/device.css';
import '../styles/nurse-space.css';

interface DeviceAppViewProps {
  roomNumber: string;
}

const NEED_ITEMS: PatientNeedId[] = [
  'toilettes',
  'boire',
  'douleur',
  'lever',
  'confort',
  'parler',
];

function formatNowTime(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatNowDate(): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }).format(new Date());
  } catch {
    return 'Aujourd’hui';
  }
}

function SpeakerGrille({
  className,
  cols,
  rows,
  active = false,
}: {
  className: string;
  cols: number;
  rows: number;
  active?: boolean;
}) {
  const dots: Array<{ cx: number; cy: number }> = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      dots.push({ cx: 3 + c * 5, cy: 3 + r * 5 });
    }
  }
  const w = cols * 5 + 1;
  const h = rows * 5 + 1;
  return (
    <svg
      className={`${className} ${active ? 'hw-grille-speaking' : ''}`}
      viewBox={`0 0 ${w} ${h}`}
      aria-hidden="true"
    >
      {dots.map((d, i) => (
        <circle key={i} cx={d.cx} cy={d.cy} r="1.4" fill="currentColor" />
      ))}
    </svg>
  );
}

function SoothingWallpaperSvg() {
  return (
    <svg
      className="device-wallpaper-svg device-wallpaper-wave-anim"
      viewBox="0 0 800 500"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="warmSilkA" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#F5C469" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#8C5E22" stopOpacity="0.1" />
        </linearGradient>
        <linearGradient id="warmSilkB" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0%" stopColor="#FCE7A8" stopOpacity="0.34" />
          <stop offset="100%" stopColor="#6B4718" stopOpacity="0.06" />
        </linearGradient>
      </defs>
      <path
        d="M-40 310 C 160 190, 320 390, 520 265 C 660 175, 760 245, 840 195 L 840 540 L -40 540 Z"
        fill="url(#warmSilkA)"
      />
      <path
        d="M-40 370 C 190 270, 380 420, 600 300 C 710 240, 790 290, 840 250 L 840 540 L -40 540 Z"
        fill="url(#warmSilkB)"
      />
      <path
        d="M-40 220 C 140 140, 340 270, 540 165 C 680 95, 770 155, 840 120 L 840 540 L -40 540 Z"
        fill="url(#warmSilkB)"
        opacity="0.55"
      />
    </svg>
  );
}

function ledClassName(led: LedState, roomLevel: number): string {
  if (led === 'ALERT_RED') return 'led-red';
  if (led === 'VISUAL_PULSE') return 'led-plum';
  if (led === 'SOFT_AMBER') return 'led-amber';
  if (led === 'SOFT_WHITE') return 'led-white';
  if (roomLevel >= 3) return 'led-red';
  if (roomLevel === 2) return 'led-amber';
  return 'led-off';
}

export function DeviceAppView({ roomNumber }: DeviceAppViewProps) {
  const {
    rooms,
    alertThresholdPct,
    triggerThresholdAlert,
    calmRoomFromPatient,
    reportPatientFeeling,
    reportPatientNeed,
    resetRoomToCheckIn,
  } = useRoomStore();

  const {
    activePatient,
    decision,
    activeAlert,
    posture,
    voiceTriageResult,
    lang,
    voiceGender,
    muted,
    speaker,
    nurseLockMode,
    toggleMuted,
    triggerScenario,
    toggleCarePause,
    recalibrateImu,
    acknowledgeAlert,
    submitVoiceTriage,
    playCurrentGuidance,
    recordPatientInteraction,
  } = useGuardianStore();

  const room = useMemo(
    () => rooms.find((r) => r.room === roomNumber) ?? rooms[0],
    [rooms, roomNumber]
  );

  const [fullscreen, setFullscreen] = useState(false);
  const [browserFs, setBrowserFs] = useState<boolean>(() => isFullscreenActive());
  const [manualCheckInOpen, setManualCheckInOpen] = useState(false);
  const [showNeedsPicker, setShowNeedsPicker] = useState(false);
  const [bienAck, setBienAck] = useState(false);
  const [clock, setClock] = useState<string>(formatNowTime);
  const [dateLabel, setDateLabel] = useState<string>(formatNowDate);

  // Espace Infirmier overlay + support appui long optionnel
  const [nurseOpen, setNurseOpen] = useState(false);
  const [nurseTab, setNurseTab] = useState<NurseTabId>('config');
  const [holdingNurse, setHoldingNurse] = useState(false);
  const holdTimerRef = useRef<number | null>(null);

  const isDeaf = activePatient.flags.hearing_impaired;
  const isRtl = lang === 'ar';
  const voiceActor = VOICE_ACTORS[lang].voices[voiceGender].name;
  const hasUnackedAlert = Boolean(activeAlert && !activeAlert.acknowledged);

  const guardianWakesScreen =
    decision.device_screen.mode !== 'DIM_CLOCK' ||
    decision.alert_level !== 'NONE';

  const isThresholdExceeded =
    room.risk_index !== null && room.risk_index >= alertThresholdPct;

  const isAwake =
    manualCheckInOpen ||
    isThresholdExceeded ||
    room.device_state !== 'calme' ||
    guardianWakesScreen ||
    showNeedsPicker ||
    bienAck;

  const prevThresholdRef = useRef(isThresholdExceeded);

  useEffect(() => {
    const id = window.setInterval(() => {
      setClock(formatNowTime());
      setDateLabel(formatNowDate());
    }, 15000);
    return () => window.clearInterval(id);
  }, []);

  // Retour haptique & tonalité douce uniquement lors d'un dépassement de seuil externe (zéro TTS robotique)
  useEffect(() => {
    const justCrossedThreshold = isThresholdExceeded && !prevThresholdRef.current;
    prevThresholdRef.current = isThresholdExceeded;

    if (justCrossedThreshold && !muted && !isDeaf) {
      triggerVibration(2);
    }
  }, [isDeaf, isThresholdExceeded, muted]);

  useEffect(() => {
    if (muted) stopAllDeviceAudio();
  }, [muted]);

  useEffect(() => subscribeFullscreen(setBrowserFs), []);

  // Une urgence critique (chute, maintenance IMU, alerte sourd) prend toujours le dessus sur le sélecteur de besoins
  useEffect(() => {
    const mode = decision.device_screen.mode;
    if (mode === 'FALL_TRIAGE' || mode === 'MAINTENANCE' || mode === 'DEAF_ALERT') {
      setShowNeedsPicker(false);
      setBienAck(false);
    }
  }, [decision.device_screen.mode]);

  const openNurseSpace = (tab: NurseTabId = 'config') => {
    setNurseTab(tab);
    setNurseOpen(true);
  };

  const handleNursePointerDown = () => {
    if (nurseLockMode !== 'hold') return;
    setHoldingNurse(true);
    holdTimerRef.current = window.setTimeout(() => {
      setHoldingNurse(false);
      openNurseSpace('config');
    }, 900);
  };

  const handleNursePointerUp = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setHoldingNurse(false);
  };

  const handleTriggerAlert78 = () => {
    triggerThresholdAlert(room.room, 78);
    triggerScenario('bed_edge');
  };

  const handleOpenHelp = () => {
    setManualCheckInOpen(true);
    setShowNeedsPicker(false);
    setBienAck(false);
    if (!isDeaf) {
      playStudioVoice({
        voiceId: 'VOICE_CHECK_DISTRESS',
        lang,
        gender: voiceGender,
        muted,
        deafMode: isDeaf,
      });
    }
  };

  const handleReturnToWallpaper = () => {
    setManualCheckInOpen(false);
    setShowNeedsPicker(false);
    setBienAck(false);
    resetRoomToCheckIn(room.room);
    triggerScenario('calm');
    stopAllDeviceAudio();
  };

  const handleFeeling = (feeling: PatientFeeling) => {
    if (feeling === 'bien') {
      calmRoomFromPatient(room.room);
      triggerScenario('calm');
      acknowledgeAlert();
      setShowNeedsPicker(false);
      setManualCheckInOpen(false);
      setBienAck(true);
      playSoftConfirmTone(muted || isDeaf);
      stopAllDeviceAudio();
      window.setTimeout(() => {
        setBienAck(false);
      }, 2200);
      return;
    }

    if (feeling === 'moyen') {
      reportPatientFeeling(room.room, 'moyen', 'touch');
      setShowNeedsPicker(true);
      playSoftConfirmTone(muted || isDeaf);
      return;
    }

    reportPatientFeeling(room.room, 'pas_bien', 'touch');
    recordPatientInteraction(
      'patient_not_well',
      'CRITICAL',
      'Le patient a indiqué « Pas bien » sur le boîtier tactile — intervention demandée.'
    );
    setShowNeedsPicker(false);
    setManualCheckInOpen(false);
    if (!isDeaf) {
      playStudioVoice({
        voiceId: 'VOICE_CHECK_DISTRESS',
        lang,
        gender: voiceGender,
        muted,
        deafMode: isDeaf,
      });
    }
  };

  const handleSelectNeed = (need: PatientNeedId) => {
    const label = PATIENT_NEED_META[need].label;
    reportPatientNeed(room.room, need, 'touch');
    recordPatientInteraction(
      `patient_need_${need}`,
      need === 'douleur' ? 'CRITICAL' : 'HIGH',
      `Besoin exprimé depuis le boîtier patient : ${label}.`
    );
    setShowNeedsPicker(false);
    setManualCheckInOpen(false);
    if (!isDeaf) {
      const needVoice =
        need === 'toilettes'
          ? 'VOICE_URGENCY_TOILET'
          : need === 'lever'
            ? 'VOICE_MOBILITY_AID'
            : need === 'douleur'
              ? 'VOICE_CHECK_DISTRESS'
              : 'VOICE_REORIENT_CALM';
      playStudioVoice({
        voiceId: needVoice,
        lang,
        gender: voiceGender,
        muted,
        deafMode: isDeaf,
      });
    }
  };

  const handleReplayAudio = () => {
    if (isDeaf) return;
    playCurrentGuidance();
  };

  const currentMessage = DEVICE_MESSAGES[room.device_state];
  const screenMode = decision.device_screen.mode;

  const isMaintenanceMode = screenMode === 'MAINTENANCE';
  const isCarePausedMode = screenMode === 'CARE_PAUSED' && !manualCheckInOpen && !showNeedsPicker;
  const isFallTriageMode = screenMode === 'FALL_TRIAGE' && !showNeedsPicker && !bienAck;
  const isDeafAlertMode = screenMode === 'DEAF_ALERT' && !showNeedsPicker && !bienAck && !room.patient_call;

  const showSmileys =
    !showNeedsPicker &&
    !bienAck &&
    !isMaintenanceMode &&
    !isCarePausedMode &&
    !isFallTriageMode &&
    !isDeafAlertMode &&
    ((isThresholdExceeded && room.device_state === 'prevenue' && !room.patient_call && !room.last_need) ||
      (room.device_state === 'calme' && manualCheckInOpen) ||
      (screenMode === 'PATIENT_MESSAGE' && !room.patient_call && !room.last_need));

  const statusClass =
    room.device_state === 'intervenue'
      ? 'device-status-intervenue'
      : room.device_state === 'ecartee'
        ? 'device-status-ecartee'
        : room.level <= 1
          ? 'device-status-prevenue-soft'
          : 'device-status-prevenue';

  const statusIcon =
    room.device_state === 'intervenue'
      ? 'confirmed'
      : room.device_state === 'ecartee'
        ? 'level-0'
        : room.level === 1
          ? 'level-1'
          : room.level === 2
            ? 'level-2'
            : 'level-3';

  const activeLedClass = ledClassName(decision.led_state, room.level);
  const showClinicalBanner =
    decision.voice_id !== 'SILENT_NO_ACTION' &&
    decision.device_screen.headline &&
    !isMaintenanceMode &&
    !isCarePausedMode;

  return (
    <div className={`device-stage ${fullscreen ? 'device-stage-fullscreen' : ''}`}>
      {/* Barre de contrôle desktop hors boîtier */}
      <div className="device-stage-bar" aria-label="Contrôles du boîtier">
        <div className="device-stage-group">
          <span className="device-stage-tag">
            {activePatient.bed_id} ({activePatient.patient_ref}) · Seuil : {alertThresholdPct} %
          </span>
          <button
            type="button"
            className="device-stage-btn device-stage-btn-alert"
            onClick={handleTriggerAlert78}
          >
            Alerte 78 %
          </button>
          <button
            type="button"
            className="device-stage-btn"
            onClick={() => triggerScenario('fall')}
          >
            Alerte Chute
          </button>
          <button
            type="button"
            className="device-stage-btn"
            onClick={handleReturnToWallpaper}
          >
            Retour veille
          </button>
        </div>

        <div className="device-stage-group">
          <button
            type="button"
            className="device-stage-btn device-stage-btn-nurse"
            onClick={() => openNurseSpace('config')}
          >
            Espace Infirmier
            {hasUnackedAlert && <span className="device-alert-dot" aria-hidden="true" />}
          </button>
          <button
            type="button"
            className="device-stage-btn"
            aria-pressed={muted}
            onClick={toggleMuted}
          >
            {muted ? 'Son coupé' : 'Son actif'}
          </button>
          <button
            type="button"
            className="device-stage-btn"
            onClick={() => {
              setFullscreen((f) => !f);
              void toggleBrowserFullscreen(false);
            }}
          >
            {fullscreen || browserFs ? 'Cadre boîtier' : 'Plein écran'}
          </button>
          <button
            type="button"
            className="device-stage-btn"
            onClick={() => navigate('/')}
          >
            Dashboard
          </button>
        </div>
      </div>

      <div className={`device-hardware-shell ${activeLedClass}`}>
        <span className="hw-sensor-lens" aria-hidden="true" />
        <SpeakerGrille className="hw-grille-left" cols={3} rows={10} active={speaker.speaking} />
        <SpeakerGrille className="hw-grille-right" cols={3} rows={10} active={speaker.speaking} />
        <SpeakerGrille className="hw-grille-bottom" cols={10} rows={3} active={speaker.speaking} />

        <div className="device-bezel">
          <div className={`device-screen ${activeLedClass}`} data-testid="device-kiosk">
            {/* Bandeau LED matériel réactif (haut de l'écran) */}
            <div className={`hw-led-strip ${activeLedClass}`} aria-hidden="true" />

            {/* Bandeau matériel & analytique embarqué (visible sur téléphone portrait/paysage et tablette) */}
            <header className={`hw-top-bar ${isAwake ? 'is-light' : 'is-dark'}`}>
              <button
                type="button"
                className="hw-telemetry-pill"
                onClick={() => openNurseSpace('analytics')}
                title="Ouvrir l'analytique radar 60 GHz"
              >
                <span className={`hw-radar-dot state-${posture.toLowerCase()}`} aria-hidden="true" />
                <span className="hw-telemetry-text">
                  <strong>{activePatient.bed_id}</strong> · {POSTURE_LABELS_FR[posture]}
                </span>
                <span
                  className={`hw-h2-mini ${activePatient.hendrich2.high_risk ? 'is-high' : ''}`}
                >
                  H-II {activePatient.hendrich2.score}/16
                </span>
              </button>

              <div className="hw-top-right">
                {/* Haut-parleur actif / Muet / Mode Sourd */}
                <button
                  type="button"
                  className={`hw-speaker-pill ${speaker.speaking ? 'is-speaking' : ''} ${
                    isDeaf ? 'is-deaf' : muted ? 'is-muted' : ''
                  }`}
                  onClick={toggleMuted}
                  aria-label={isDeaf ? 'Audio coupé mode sourd' : muted ? 'Activer le haut-parleur' : 'Couper le haut-parleur'}
                >
                  <span className="hw-eq-bars" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                  <span className="hw-speaker-label">
                    {isDeaf
                      ? 'Sourd · 0 dB'
                      : muted
                        ? 'Muet'
                        : speaker.speaking
                          ? `${voiceActor} · ${VOICE_ACTORS[lang].short}`
                          : `HP · ${VOICE_ACTORS[lang].short}`}
                  </span>
                </button>

                {/* Bouton plein écran natif mobile (masque la barre d'adresse navigateur + verrouille paysage) */}
                {!isStandalonePwa() && canRequestFullscreen() && (
                  <button
                    type="button"
                    className={`hw-fs-btn ${browserFs ? 'is-active' : ''}`}
                    onClick={() => void toggleBrowserFullscreen(true)}
                    aria-label={browserFs ? 'Quitter le plein écran' : 'Passer en plein écran'}
                    title={browserFs ? 'Quitter le plein écran' : 'Plein écran (masquer la barre d’adresse)'}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      {browserFs ? (
                        <path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3" />
                      ) : (
                        <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3" />
                      )}
                    </svg>
                  </button>
                )}

                {/* Bouton discret Espace Infirmier (accessible partout sur smartphone) */}
                <button
                  type="button"
                  className={`hw-nurse-btn ${holdingNurse ? 'is-holding' : ''}`}
                  onClick={() => {
                    if (nurseLockMode !== 'hold') openNurseSpace('config');
                  }}
                  onPointerDown={handleNursePointerDown}
                  onPointerUp={handleNursePointerUp}
                  onPointerLeave={handleNursePointerUp}
                  onPointerCancel={handleNursePointerUp}
                  aria-label="Ouvrir l'Espace Infirmier"
                >
                  <span>Infirmière</span>
                  {hasUnackedAlert && <span className="hw-nurse-badge" aria-hidden="true" />}
                </button>
              </div>
            </header>

            {!isAwake ? (
              /* ÉTAT A : Fond d'écran apaisant par défaut */
              <section className="device-wallpaper" aria-label="Écran de veille apaisant">
                <SoothingWallpaperSvg />

                <div className="device-wallpaper-top">
                  <span className="device-privacy-pill">
                    {decision.is_dark ? 'Veille nuit' : 'Veille jour'} · Sans caméra
                  </span>
                  <span className="device-rotate-hint" aria-hidden="true">
                    Tournez en paysage
                  </span>
                  <button
                    type="button"
                    className="device-mobile-alert-trigger"
                    onClick={handleTriggerAlert78}
                  >
                    Alerte 78 %
                  </button>
                </div>

                <div className="device-wallpaper-center">
                  <div className="device-wallpaper-clock">{clock}</div>
                  <div className="device-wallpaper-date">{dateLabel}</div>
                </div>

                <div className="device-wallpaper-bottom">
                  <button
                    type="button"
                    className="device-help-btn"
                    onClick={handleOpenHelp}
                  >
                    <LevelIcon kind="call" size={28} />
                    <span>Besoin d&apos;aide ?</span>
                  </button>
                </div>
              </section>
            ) : (
              /* ÉTAT B / C : Écran lumineux ultra-lisible pour personne âgée malvoyante */
              <div className="device-active-shell">
                <main className="device-main">
                  {bienAck ? (
                    <section className="device-status-card device-status-ecartee" aria-live="polite">
                      <div className="device-status-icon-circle">
                        <LevelIcon kind="level-0" size={40} />
                      </div>
                      <h1 className="device-status-title">Merci !</h1>
                      <p className="device-status-body">Tout va bien.</p>
                    </section>
                  ) : isMaintenanceMode ? (
                    <section className="device-status-card device-status-intervenue" aria-live="assertive">
                      <div className="device-status-icon-circle">
                        <LevelIcon kind="offline" size={38} />
                      </div>
                      <h1 className="device-status-title">{decision.device_screen.headline}</h1>
                      <p className="device-status-body">{decision.device_screen.message}</p>
                      <button
                        type="button"
                        className="device-inline-cta"
                        onClick={recalibrateImu}
                      >
                        Recalibrer le boîtier (0°)
                      </button>
                    </section>
                  ) : isCarePausedMode ? (
                    <section className="device-status-card device-status-ecartee" aria-live="polite">
                      <div className="device-status-icon-circle">
                        <LevelIcon kind="confirmed" size={38} />
                      </div>
                      <h1 className="device-status-title">{decision.device_screen.headline}</h1>
                      <p className="device-status-body">{decision.device_screen.message}</p>
                      <button
                        type="button"
                        className="device-inline-cta"
                        onClick={() => {
                          if (decision.care_paused) toggleCarePause();
                          else handleReturnToWallpaper();
                        }}
                      >
                        Reprendre la veille
                      </button>
                    </section>
                  ) : isFallTriageMode ? (
                    <section
                      className="device-triage-card"
                      aria-live="assertive"
                      dir={isRtl ? 'rtl' : 'ltr'}
                    >
                      <div className="device-triage-head">
                        <span className="device-mic-badge">
                          <span className="device-mic-dot is-live" />
                          {voiceTriageResult
                            ? `Réponse transmise · Priorité ${voiceTriageResult.priority}`
                            : 'Alerte chute · Répondez par bouton'}
                        </span>
                      </div>

                      <h1 className="device-triage-title">{decision.device_screen.headline}</h1>
                      <p className="device-triage-body">{decision.device_screen.message}</p>

                      {!voiceTriageResult ? (
                        <div className="device-triage-replies">
                          <button
                            type="button"
                            className="device-triage-btn is-pain"
                            onClick={() => submitVoiceTriage(true, 'Douleur hanche droite')}
                          >
                            J&apos;ai mal
                          </button>
                          <button
                            type="button"
                            className="device-triage-btn is-ok"
                            onClick={() => submitVoiceTriage(true, null)}
                          >
                            Je vais bien, aidez-moi
                          </button>
                          <button
                            type="button"
                            className="device-triage-btn is-critical"
                            onClick={() => submitVoiceTriage(false, null)}
                          >
                            Urgence immédiate
                          </button>
                        </div>
                      ) : (
                        <div className="device-triage-done">
                          <strong>Équipe soignante en route</strong>
                          <span>
                            {voiceTriageResult?.pain_reported
                              ? `Signalé : ${voiceTriageResult.pain_reported}`
                              : voiceTriageResult && !voiceTriageResult.conscious
                                ? 'Escalade Critique Niveau 1 envoyée au poste infirmier'
                                : 'Intervention prioritaire confirmée'}
                          </span>
                        </div>
                      )}
                    </section>
                  ) : isDeafAlertMode ? (
                    <section
                      className="device-deaf-card"
                      aria-live="assertive"
                      dir={isRtl ? 'rtl' : 'ltr'}
                    >
                      <span className="device-deaf-pill">AUDIO COUPÉ · ALERTE VISUELLE HAUTE VISIBILITÉ</span>
                      <h1 className="device-deaf-title">{decision.device_screen.headline}</h1>
                      <p className="device-deaf-body">{decision.device_screen.message}</p>
                      <div className="device-deaf-actions">
                        <button
                          type="button"
                          className="device-deaf-btn is-ok"
                          onClick={() => handleFeeling('bien')}
                        >
                          Je vais bien
                        </button>
                        <button
                          type="button"
                          className="device-deaf-btn is-need"
                          onClick={() => setShowNeedsPicker(true)}
                        >
                          J&apos;ai un besoin
                        </button>
                      </div>
                    </section>
                  ) : showNeedsPicker ? (
                    <section className="device-needs-wrap" aria-label="Choisir un besoin">
                      <div className="device-needs-head">
                        <h1 className="device-needs-title">De quoi avez-vous besoin ?</h1>
                        <button
                          type="button"
                          className="device-back-btn"
                          onClick={() => setShowNeedsPicker(false)}
                        >
                          Retour
                        </button>
                      </div>

                      <div className="device-needs-grid" role="group" aria-label="6 besoins">
                        {NEED_ITEMS.map((need) => (
                          <button
                            key={need}
                            type="button"
                            className="device-need-card"
                            onClick={() => handleSelectNeed(need)}
                          >
                            <NeedPictogram need={need} size={46} />
                            <span>{PATIENT_NEED_META[need].label}</span>
                          </button>
                        ))}
                      </div>
                    </section>
                  ) : showSmileys ? (
                    <section className="device-checkin-wrap" aria-label="Vérification patient">
                      {showClinicalBanner && (
                        <div
                          className={`device-clinical-guidance lvl-${decision.alert_level}`}
                          dir={isRtl ? 'rtl' : 'ltr'}
                        >
                          <strong>{decision.device_screen.headline}</strong>
                          <span>{decision.device_screen.message}</span>
                        </div>
                      )}

                      <div className="device-checkin-head">
                        <h1 className="device-question">Comment vous sentez-vous ?</h1>
                      </div>

                      <div
                        className="device-mood-grid"
                        role="group"
                        aria-label="Choisir comment vous vous sentez"
                      >
                        <button
                          type="button"
                          className="device-mood-card device-mood-bien"
                          onClick={() => handleFeeling('bien')}
                        >
                          <SmileyIcon feeling="bien" size={64} />
                          <span className="device-mood-label">Bien</span>
                        </button>

                        <button
                          type="button"
                          className="device-mood-card device-mood-moyen"
                          onClick={() => handleFeeling('moyen')}
                        >
                          <SmileyIcon feeling="moyen" size={64} />
                          <span className="device-mood-label">Moyen</span>
                        </button>

                        <button
                          type="button"
                          className="device-mood-card device-mood-pas-bien"
                          onClick={() => handleFeeling('pas_bien')}
                        >
                          <SmileyIcon feeling="pas_bien" size={64} />
                          <span className="device-mood-label">Pas bien</span>
                        </button>
                      </div>
                    </section>
                  ) : (
                    <section
                      className={`device-status-card ${statusClass}`}
                      aria-live={room.level >= 2 ? 'assertive' : 'polite'}
                    >
                      <div className="device-status-icon-circle">
                        <LevelIcon kind={statusIcon} size={40} />
                      </div>
                      <h1 className="device-status-title">{currentMessage.title}</h1>
                      <p className="device-status-body">{currentMessage.body}</p>
                      {room.last_need && (
                        <span className="device-need-pill">
                          {PATIENT_NEED_META[room.last_need].label}
                        </span>
                      )}
                    </section>
                  )}
                </main>

                <div className="device-actions">
                  {!showNeedsPicker && !bienAck && !isMaintenanceMode && !isCarePausedMode && (
                    <button
                      type="button"
                      className="device-big-btn"
                      onClick={() => setShowNeedsPicker(true)}
                    >
                      Préciser un besoin
                    </button>
                  )}

                  {!isDeaf && !isMaintenanceMode && !isCarePausedMode && (
                    <button
                      type="button"
                      className="device-big-btn device-big-btn-ink"
                      onClick={handleReplayAudio}
                    >
                      <LevelIcon kind="repeat" size={24} />
                      <span>Réécouter</span>
                    </button>
                  )}

                  <button
                    type="button"
                    className="device-big-btn"
                    onClick={handleReturnToWallpaper}
                  >
                    Fermer
                  </button>
                </div>
              </div>
            )}

            {/* Bandeau LED au sol simulé en bas de l'écran */}
            <div className={`hw-led-floor ${activeLedClass}`} aria-hidden="true" />
          </div>
        </div>
      </div>

      {/* Espace Infirmier complet (Config 30 patients + Hendrich II + Analytique Radar + Service) */}
      <NurseSpaceSheet
        open={nurseOpen}
        onClose={() => setNurseOpen(false)}
        initialTab={nurseTab}
      />
    </div>
  );
}
