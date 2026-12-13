import { useMemo, useState } from 'react';
import {
  EXIT_POLICY_META,
  POSTURE_LABELS_FR,
  VOICE_ACTORS,
  type ExitPolicy,
  type GuardianFlags,
  type GuardianLang,
  type MobilityAid,
  type VoiceGender,
} from '../lib/guardianEngine';
import {
  useGuardianStore,
  type GuardianScenarioId,
  type NurseLockMode,
} from '../lib/guardianStore';
import { navigate } from '../lib/router';
import { RadarRoomSvg, RiskTimelineChart } from './RadarRoomSvg';

interface NurseSpaceSheetProps {
  open: boolean;
  onClose: () => void;
  initialTab?: NurseTabId;
}

export type NurseTabId = 'config' | 'analytics' | 'service';

const QUICK_PATIENTS: Array<{ ref: string; tag: string }> = [
  { ref: 'P017', tag: 'Vertige' },
  { ref: 'P024', tag: 'Sourd' },
  { ref: 'P012', tag: 'Insuline' },
  { ref: 'P003', tag: 'Cognitif' },
  { ref: 'P004', tag: 'Autonome' },
];

const CLINICAL_PILLS: Array<{ key: keyof GuardianFlags; label: string }> = [
  { key: 'hearing_impaired', label: 'Sourd (visuel seul)' },
  { key: 'ortho_hypotension', label: 'Risque de vertige' },
  { key: 'cognitive_impairment', label: 'Désorienté' },
  { key: 'sedative_active', label: 'Sédatif actif' },
  { key: 'diuretic_active', label: 'Toilettes urgentes' },
  { key: 'insulin_risk', label: 'Diabète / Insuline' },
  { key: 'visual_impairment', label: 'Vision réduite' },
];

const SHORT_POLICY_LABELS: Record<ExitPolicy, { title: string; sub: string }> = {
  strict_bed_rest: { title: 'Dès qu’il s’assoit', sub: 'Alitement strict' },
  bed_edge: { title: 'Bord du lit', sub: 'Recommandé' },
  standing_only: { title: 'Une fois debout', sub: 'Lever surveillé' },
  fall_only: { title: 'Chute uniquement', sub: 'Autonome' },
};

const MOBILITY_OPTIONS: Array<{ value: MobilityAid; label: string }> = [
  { value: null, label: 'Aucune' },
  { value: 'canne', label: 'Canne' },
  { value: 'deambulateur', label: 'Déambulateur' },
  { value: 'bequilles', label: 'Béquilles' },
  { value: 'aide_humaine', label: 'Aide humaine' },
];

const SCENARIO_ACTIONS: Array<{
  id: GuardianScenarioId;
  label: string;
  sub: string;
  tone: 'neutral' | 'warn' | 'danger' | 'plum' | 'sage';
}> = [
  { id: 'fast_sit_up', label: 'Lever brusque', sub: 'Redressement rapide (vertige)', tone: 'warn' },
  { id: 'sit_up', label: 'Assis au lit', sub: 'Vérifie Alitement strict', tone: 'warn' },
  { id: 'bed_edge', label: 'Bord du lit', sub: 'Jambes hors matelas', tone: 'warn' },
  { id: 'fall', label: 'Chute confirmée', sub: 'Alerte rouge + boutons urgence', tone: 'danger' },
  { id: 'agitation', label: 'Agitation nocturne', sub: 'Mouvements prolongés au lit', tone: 'warn' },
  { id: 'caregiver_visit', label: 'Visite soignant', sub: '2 cibles → 0 fausse alarme', tone: 'sage' },
  { id: 'imu_shock', label: 'Choc boîtier IMU', sub: 'Inclinaison 14,5° (maintenance)', tone: 'plum' },
  { id: 'calm', label: 'Retour calme au lit', sub: 'Veille nocturne apaisée', tone: 'neutral' },
];

export function NurseSpaceSheet({
  open,
  onClose,
  initialTab = 'config',
}: NurseSpaceSheetProps) {
  const {
    patients,
    activePatient,
    decision,
    events,
    activeAlert,
    riskHistory,
    posture,
    ambientLux,
    numTargets,
    carePaused,
    imuTiltDeg,
    lang,
    voiceGender,
    muted,
    nurseLockMode,
    backendConnected,
    selectPatient,
    updatePatientConfig,
    resetPatientConfig,
    setAmbientLux,
    setLang,
    setVoiceGender,
    toggleMuted,
    setNurseLockMode,
    triggerScenario,
    toggleCarePause,
    recalibrateImu,
    acknowledgeAlert,
    previewVoiceSample,
  } = useGuardianStore();

  const [tab, setTab] = useState<NurseTabId>(initialTab);
  const [search, setSearch] = useState('');
  const [serviceFilter, setServiceFilter] = useState<'all' | 'high' | 'custom'>('all');
  const [pinEntry, setPinEntry] = useState('');
  const [pinUnlocked, setPinUnlocked] = useState(false);
  const [pinError, setPinError] = useState(false);

  const filteredPatients = useMemo(() => {
    const q = search.trim().toLowerCase();
    return patients.filter((p) => {
      if (serviceFilter === 'high' && !p.hendrich2.high_risk) return false;
      if (serviceFilter === 'custom' && !p.is_customized) return false;
      if (!q) return true;
      return (
        p.patient_ref.toLowerCase().includes(q) ||
        p.bed_id.toLowerCase().includes(q) ||
        p.sector.toLowerCase().includes(q) ||
        p.antecedents.toLowerCase().includes(q) ||
        p.treatments.toLowerCase().includes(q)
      );
    });
  }, [patients, search, serviceFilter]);

  if (!open) return null;

  const needsPin = nurseLockMode === 'pin' && !pinUnlocked;

  const handlePinDigit = (digit: string) => {
    setPinError(false);
    const next = (pinEntry + digit).slice(0, 4);
    setPinEntry(next);
    if (next.length === 4) {
      if (next === '1234') {
        setPinUnlocked(true);
        setPinEntry('');
      } else {
        setPinError(true);
        window.setTimeout(() => setPinEntry(''), 420);
      }
    }
  };

  const handleClose = () => {
    setPinUnlocked(false);
    setPinEntry('');
    setPinError(false);
    onClose();
  };

  const handleTriggerAndShow = (scenario: GuardianScenarioId) => {
    triggerScenario(scenario);
    handleClose();
  };

  const h2 = activePatient.hendrich2;

  return (
    <div
      className="nurse-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <section
        className="nurse-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Espace Infirmier Guardian 60 GHz"
      >
        {/* En-tête Atelier Médical · Deep Slate */}
        <header className="nurse-header">
          <div className="nurse-header-left">
            <div className="nurse-brand-row">
              <span className="nurse-brand-dot" aria-hidden="true" />
              <h2 className="nurse-title">Espace Infirmier · Guardian 60 GHz</h2>
            </div>
            <div className="nurse-subtitle-row">
              <span className="nurse-pill-dark">
                {activePatient.bed_id} · {activePatient.patient_ref}
              </span>
              <span
                className={`nurse-pill-h2 ${h2.high_risk ? 'is-high' : 'is-std'}`}
              >
                Hendrich II : {h2.score}/16 {h2.high_risk ? '· Haut risque' : ''}
              </span>
              <span className="nurse-pill-edge">
                {backendConnected ? 'Edge Live WS' : 'Edge Autonome'}
              </span>
            </div>
          </div>

          <button
            type="button"
            className="nurse-close-btn"
            onClick={handleClose}
          >
            Retour boîtier
          </button>
        </header>

        {/* Bandeau Bipeur DECT actif si alerte non acquittée */}
        {activeAlert && !activeAlert.acknowledged && (
          <div
            className={`nurse-dect-bar ${
              activeAlert.alert_level === 'CRITICAL_RED'
                ? 'is-critical'
                : activeAlert.alert_level === 'MAINTENANCE'
                  ? 'is-maint'
                  : 'is-pre'
            }`}
            role="status"
          >
            <div className="nurse-dect-copy">
              <strong>
                Bipeur DECT · {activeAlert.bed_id} ({activeAlert.patient_ref})
              </strong>
              <span>{activeAlert.details}</span>
            </div>
            <button
              type="button"
              className="nurse-dect-ack"
              onClick={acknowledgeAlert}
            >
              Acquitter
            </button>
          </div>
        )}

        {needsPin ? (
          <div className="nurse-pin-gate">
            <div className="nurse-pin-card">
              <h3>Accès soignant verrouillé</h3>
              <p>Saisissez le code PIN soignant (code par défaut : 1234)</p>
              <div className={`nurse-pin-dots ${pinError ? 'is-error' : ''}`} aria-live="polite">
                {[0, 1, 2, 3].map((i) => (
                  <span
                    key={i}
                    className={`nurse-pin-dot ${i < pinEntry.length ? 'is-filled' : ''}`}
                  />
                ))}
              </div>
              {pinError && <span className="nurse-pin-err">Code incorrect</span>}
              <div className="nurse-pin-pad">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '←'].map((k) => (
                  <button
                    key={k}
                    type="button"
                    className="nurse-pin-key"
                    onClick={() => {
                      if (k === 'C') setPinEntry('');
                      else if (k === '←') setPinEntry((p) => p.slice(0, -1));
                      else handlePinDigit(k);
                    }}
                  >
                    {k}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Navigation 3 onglets */}
            <nav className="nurse-tabs" role="tablist" aria-label="Sections Espace Infirmier">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'config'}
                className={`nurse-tab ${tab === 'config' ? 'is-active' : ''}`}
                onClick={() => setTab('config')}
              >
                Config patient
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'analytics'}
                className={`nurse-tab ${tab === 'analytics' ? 'is-active' : ''}`}
                onClick={() => setTab('analytics')}
              >
                Analytique & Radar
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'service'}
                className={`nurse-tab ${tab === 'service' ? 'is-active' : ''}`}
                onClick={() => setTab('service')}
              >
                Vue Service (30)
              </button>
            </nav>

            {/* Contenu scrollable */}
            <div className="nurse-body">
              {tab === 'config' && (
                <div className="nurse-stack">
                  {/* 1. Patient dans le lit + Actions rapides 1 clic */}
                  <section className="nurse-card">
                    <div className="nurse-card-head">
                      <h3>1. Patient dans la chambre</h3>
                      <div className="nurse-head-right">
                        <span className={`nurse-h2-score-tag ${h2.high_risk ? 'is-high' : ''}`}>
                          Risque {h2.score}/16 {h2.high_risk ? '· Élevé' : '· Modéré'}
                        </span>
                        {activePatient.is_customized && (
                          <button
                            type="button"
                            className="nurse-link-btn"
                            onClick={() => resetPatientConfig(activePatient.patient_ref)}
                          >
                            Réinitialiser
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="nurse-patient-bar">
                      <select
                        className="nurse-select"
                        aria-label="Choisir le patient"
                        value={activePatient.patient_ref}
                        onChange={(e) => selectPatient(e.target.value)}
                      >
                        {patients.map((p) => (
                          <option key={p.patient_ref} value={p.patient_ref}>
                            {p.bed_id} · {p.patient_ref} ({p.age} ans · {p.sector}) — Risque {p.hendrich2.score}/16
                          </option>
                        ))}
                      </select>

                      <div className="nurse-quick-chips" role="group" aria-label="Patients fréquents">
                        {QUICK_PATIENTS.map((qp) => (
                          <button
                            key={qp.ref}
                            type="button"
                            className={`nurse-chip ${activePatient.patient_ref === qp.ref ? 'is-active' : ''}`}
                            onClick={() => selectPatient(qp.ref)}
                          >
                            <strong>{qp.ref}</strong> {qp.tag}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="nurse-inline-actions">
                      <button
                        type="button"
                        className={`nurse-btn ${carePaused ? 'nurse-btn-sage' : ''}`}
                        onClick={toggleCarePause}
                      >
                        {carePaused ? 'Reprendre la surveillance' : 'Pause soins (10 min)'}
                      </button>
                      <button
                        type="button"
                        className="nurse-btn nurse-btn-sage"
                        onClick={() =>
                          handleTriggerAndShow(
                            activePatient.flags.exit_policy === 'strict_bed_rest' ? 'sit_up' : 'bed_edge'
                          )
                        }
                      >
                        Tester l’alerte sur l’écran
                      </button>
                      <button
                        type="button"
                        className="nurse-btn"
                        onClick={toggleMuted}
                      >
                        {muted ? 'Son : Coupé' : 'Son : Activé'}
                      </button>
                    </div>
                  </section>

                  {/* 2. Réglage rapide du boîtier (Quand alerter + Précautions + Aide à la marche) */}
                  <section className="nurse-card">
                    <div className="nurse-card-head">
                      <h3>2. Quand le boîtier doit-il alerter ?</h3>
                    </div>

                    <div className="nurse-policy-grid nurse-policy-4">
                      {(Object.keys(SHORT_POLICY_LABELS) as ExitPolicy[]).map((pol) => {
                        const meta = SHORT_POLICY_LABELS[pol];
                        const selected = activePatient.flags.exit_policy === pol;
                        return (
                          <button
                            key={pol}
                            type="button"
                            className={`nurse-policy-card ${selected ? 'is-selected' : ''}`}
                            aria-pressed={selected}
                            title={EXIT_POLICY_META[pol].desc}
                            onClick={() =>
                              updatePatientConfig(activePatient.patient_ref, {
                                flags: { exit_policy: pol },
                              })
                            }
                          >
                            <strong>{meta.title}</strong>
                            <span>{meta.sub}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="nurse-subblock">
                      <span className="nurse-sublabel">Précautions particulières (appuyer pour activer)</span>
                      <div className="nurse-pill-toggles" role="group" aria-label="Précautions patient">
                        {CLINICAL_PILLS.map((item) => {
                          const active = Boolean(activePatient.flags[item.key]);
                          return (
                            <button
                              key={item.key}
                              type="button"
                              aria-pressed={active}
                              className={`nurse-pill-toggle ${active ? 'is-on' : ''}`}
                              onClick={() =>
                                updatePatientConfig(activePatient.patient_ref, {
                                  flags: { [item.key]: !active },
                                })
                              }
                            >
                              <span className="nurse-pill-check" aria-hidden="true">
                                {active ? '✓' : '+'}
                              </span>
                              <span>{item.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="nurse-subblock">
                      <span className="nurse-sublabel">Aide à la marche</span>
                      <div className="nurse-pill-toggles" role="group" aria-label="Aide à la marche">
                        {MOBILITY_OPTIONS.map((opt) => {
                          const selected = activePatient.flags.mobility_aid === opt.value;
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              aria-pressed={selected}
                              className={`nurse-pill-toggle ${selected ? 'is-on' : ''}`}
                              onClick={() =>
                                updatePatientConfig(activePatient.patient_ref, {
                                  flags: { mobility_aid: opt.value },
                                })
                              }
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </section>

                  {/* 3. Langue, Voix & Alertes soignant (ultra-simple en 1 bloc) */}
                  <section className="nurse-card">
                    <div className="nurse-card-head">
                      <h3>3. Langue & voix du boîtier</h3>
                      <button
                        type="button"
                        className="nurse-btn nurse-btn-sm nurse-btn-sage"
                        onClick={previewVoiceSample}
                      >
                        ▶ Écouter la voix
                      </button>
                    </div>

                    <div className="nurse-voice-grid">
                      <div className="nurse-segmented" role="group" aria-label="Langue du boîtier">
                        {(['fr', 'en', 'es', 'ar'] as GuardianLang[]).map((l) => (
                          <button
                            key={l}
                            type="button"
                            className={`nurse-seg-btn ${lang === l ? 'is-active' : ''}`}
                            onClick={() => setLang(l)}
                          >
                            {VOICE_ACTORS[l].short}
                          </button>
                        ))}
                      </div>

                      <div className="nurse-segmented" role="group" aria-label="Voix studio">
                        {(['female', 'male'] as VoiceGender[]).map((g) => (
                          <button
                            key={g}
                            type="button"
                            className={`nurse-seg-btn ${voiceGender === g ? 'is-active' : ''}`}
                            onClick={() => setVoiceGender(g)}
                          >
                            {g === 'female' ? 'Femme' : 'Homme'} · {VOICE_ACTORS[lang].voices[g].name}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="nurse-pill-toggles" style={{ marginTop: 2 }}>
                      <button
                        type="button"
                        aria-pressed={activePatient.flags.pager_enabled}
                        className={`nurse-pill-toggle ${activePatient.flags.pager_enabled ? 'is-on' : ''}`}
                        onClick={() =>
                          updatePatientConfig(activePatient.patient_ref, {
                            flags: { pager_enabled: !activePatient.flags.pager_enabled },
                          })
                        }
                      >
                        <span className="nurse-pill-check" aria-hidden="true">
                          {activePatient.flags.pager_enabled ? '✓' : '+'}
                        </span>
                        <span>Bipeur DECT</span>
                      </button>

                      <button
                        type="button"
                        aria-pressed={activePatient.flags.monitor_day_and_night}
                        className={`nurse-pill-toggle ${activePatient.flags.monitor_day_and_night ? 'is-on' : ''}`}
                        onClick={() =>
                          updatePatientConfig(activePatient.patient_ref, {
                            flags: { monitor_day_and_night: !activePatient.flags.monitor_day_and_night },
                          })
                        }
                      >
                        <span className="nurse-pill-check" aria-hidden="true">
                          {activePatient.flags.monitor_day_and_night ? '✓' : '+'}
                        </span>
                        <span>Actif jour & nuit (24h)</span>
                      </button>
                    </div>
                  </section>

                  {/* Accordéon 1 : Grille officielle Hendrich II (repliée par défaut pour ne pas surcharger) */}
                  <details className="nurse-accordion">
                    <summary className="nurse-accordion-summary">
                      <div>
                        <strong>Score officiel Hendrich II (0–16 pts)</strong>
                        <span>Modifier les 8 critères cliniques en détail</span>
                      </div>
                      <span className={`nurse-h2-score-tag ${h2.high_risk ? 'is-high' : ''}`}>
                        {h2.score} / 16
                      </span>
                    </summary>

                    <div className="nurse-accordion-body">
                      <div className="nurse-toggle-grid">
                        {[
                          { key: 'confusion_disorientation' as const, label: 'Confusion / impulsivité', pts: '+4' },
                          { key: 'symptomatic_depression' as const, label: 'Dépression symptomatique', pts: '+2' },
                          { key: 'altered_elimination' as const, label: "Troubles d'élimination", pts: '+1' },
                          { key: 'dizziness_vertigo' as const, label: 'Vertiges / orthostatisme', pts: '+1' },
                          { key: 'male_gender' as const, label: 'Sexe masculin', pts: '+1' },
                          { key: 'antiepileptics' as const, label: 'Antiépileptiques', pts: '+2' },
                          { key: 'benzodiazepines' as const, label: 'Benzodiazépines', pts: '+1' },
                        ].map((item) => {
                          const checked = h2.items[item.key];
                          return (
                            <label key={item.key} className={`nurse-check-tile ${checked ? 'is-checked' : ''}`}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  updatePatientConfig(activePatient.patient_ref, {
                                    hendrich2Items: { [item.key]: e.target.checked },
                                  })
                                }
                              />
                              <span className="nurse-check-label">{item.label}</span>
                              <span className="nurse-check-pts">{item.pts}</span>
                            </label>
                          );
                        })}
                      </div>

                      <div className="nurse-gug-row">
                        <span>Test Get-Up-and-Go (mobilité au lever)</span>
                        <div className="nurse-segmented" role="group" aria-label="Score Get-Up-and-Go">
                          {([0, 1, 3, 4] as const).map((val) => (
                            <button
                              key={val}
                              type="button"
                              className={`nurse-seg-btn ${h2.items.get_up_and_go === val ? 'is-active' : ''}`}
                              onClick={() =>
                                updatePatientConfig(activePatient.patient_ref, {
                                  hendrich2Items: { get_up_and_go: val },
                                })
                              }
                            >
                              +{val}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </details>

                  {/* Accordéon 2 : Dossier médical & Verrouillage accès */}
                  <details className="nurse-accordion">
                    <summary className="nurse-accordion-summary">
                      <div>
                        <strong>Dossier patient & sécurité d’accès</strong>
                        <span>Antécédents, traitements et verrouillage PIN / appui long</span>
                      </div>
                      <span className="nurse-meta-note">Voir</span>
                    </summary>

                    <div className="nurse-accordion-body">
                      <div className="nurse-clinical-summary">
                        <div>
                          <span>Secteur & séjour</span>
                          <strong>
                            {activePatient.sector} · {activePatient.age} ans · {activePatient.weight_kg} kg · J{activePatient.stay_days}
                          </strong>
                        </div>
                        <div>
                          <span>Antécédents & motif</span>
                          <strong>
                            {activePatient.antecedents || '—'} — {activePatient.reason || '—'}
                          </strong>
                        </div>
                        <div>
                          <span>Traitements & mobilité</span>
                          <strong>
                            {activePatient.treatments || 'Aucun'} · {activePatient.mobility || 'Autonome'}
                          </strong>
                        </div>
                      </div>

                      <div className="nurse-field">
                        <span>Protection d&apos;accès Espace Infirmier</span>
                        <div className="nurse-segmented">
                          {(
                            [
                              { id: 'direct', label: 'Accès direct' },
                              { id: 'hold', label: 'Appui long' },
                              { id: 'pin', label: 'PIN (1234)' },
                            ] as Array<{ id: NurseLockMode; label: string }>
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              className={`nurse-seg-btn ${nurseLockMode === opt.id ? 'is-active' : ''}`}
                              onClick={() => setNurseLockMode(opt.id)}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </details>
                </div>
              )}

              {tab === 'analytics' && (
                <div className="nurse-stack">
                  {/* Plan Radar 60 GHz + Télémétrie temps réel */}
                  <section className="nurse-card">
                    <div className="nurse-card-head">
                      <h3>Télémétrie Radar 60 GHz (sans caméra)</h3>
                      <span className="nurse-mono-badge">{decision.voice_id}</span>
                    </div>

                    <div className="nurse-analytics-split">
                      <RadarRoomSvg
                        posture={posture}
                        caregiverPresent={decision.caregiver_present}
                        ledState={decision.led_state}
                        isDark={decision.is_dark}
                        imuTiltDeg={imuTiltDeg}
                      />

                      <div className="nurse-kpi-grid">
                        <div className="nurse-kpi">
                          <span>Posture TinyML</span>
                          <strong>{POSTURE_LABELS_FR[posture]}</strong>
                          <small className="tabular">{Math.round(decision.confidence * 100)} % conf.</small>
                        </div>
                        <div className="nurse-kpi">
                          <span>Indice vigilance</span>
                          <strong className="tabular">{decision.risk_pct} %</strong>
                          <small>H-II {h2.score}/16</small>
                        </div>
                        <div className="nurse-kpi">
                          <span>Cibles radar</span>
                          <strong className="tabular">{numTargets}</strong>
                          <small>{decision.caregiver_present ? 'Soignant détecté' : 'Patient seul'}</small>
                        </div>
                        <div className="nurse-kpi">
                          <span>IMU & Privacy</span>
                          <strong className="tabular">{imuTiltDeg.toFixed(1)}°</strong>
                          <small>Sans caméra · Tactile</small>
                        </div>
                      </div>
                    </div>

                    {/* Contrôle capteur BH1750 luminosité + recalibrage IMU */}
                    <div className="nurse-lux-control">
                      <div className="nurse-lux-head">
                        <span>Capteur BH1750 : <strong className="tabular">{ambientLux.toFixed(1)} lux</strong> ({decision.is_dark ? 'Nuit' : 'Jour'})</span>
                        <div className="nurse-lux-quick">
                          <button type="button" className="nurse-btn nurse-btn-xs" onClick={() => setAmbientLux(3.2)}>
                            Nuit
                          </button>
                          <button type="button" className="nurse-btn nurse-btn-xs" onClick={() => setAmbientLux(160)}>
                            Jour
                          </button>
                          {Math.abs(imuTiltDeg) >= 5 && (
                            <button type="button" className="nurse-btn nurse-btn-xs nurse-btn-sage" onClick={recalibrateImu}>
                              Recalibrer 0°
                            </button>
                          )}
                        </div>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={220}
                        step={1}
                        value={Math.round(ambientLux)}
                        onChange={(e) => setAmbientLux(Number(e.target.value))}
                        aria-label="Luminosité ambiante en lux"
                      />
                    </div>

                    <p className="nurse-decision-explain">
                      <strong>Décision moteur :</strong> {decision.decision_reason}
                    </p>
                  </section>

                  {/* Courbe de vigilance */}
                  <section className="nurse-card">
                    <div className="nurse-card-head">
                      <h3>Courbe d&apos;activité & seuil 60 %</h3>
                      <span className="nurse-meta-note">Temps réel · RAM uniquement</span>
                    </div>
                    <RiskTimelineChart samples={riskHistory} />
                  </section>

                  {/* Déclencheurs de situations cliniques */}
                  <section className="nurse-card">
                    <div className="nurse-card-head">
                      <h3>Tests capteur & situations cliniques</h3>
                      <span className="nurse-meta-note">Affiche la réaction sur le boîtier</span>
                    </div>
                    <div className="nurse-scenario-grid">
                      {SCENARIO_ACTIONS.map((sc) => (
                        <button
                          key={sc.id}
                          type="button"
                          className={`nurse-scenario-btn tone-${sc.tone}`}
                          onClick={() => handleTriggerAndShow(sc.id)}
                        >
                          <strong>{sc.label}</strong>
                          <span>{sc.sub}</span>
                        </button>
                      ))}
                    </div>
                  </section>

                  {/* Journal chronologique */}
                  <section className="nurse-card">
                    <div className="nurse-card-head">
                      <h3>Journal des alertes (session)</h3>
                      {events.some((e) => !e.acknowledged) && (
                        <button type="button" className="nurse-link-btn" onClick={acknowledgeAlert}>
                          Tout acquitter
                        </button>
                      )}
                    </div>
                    {events.length === 0 ? (
                      <p className="nurse-empty-note">Aucune alerte émise sur cette session.</p>
                    ) : (
                      <ul className="nurse-event-list">
                        {events.map((ev) => (
                          <li key={ev.id} className={`nurse-event-item lvl-${ev.alert_level}`}>
                            <div className="nurse-event-top">
                              <strong className="tabular">{ev.timestamp}</strong>
                              <span>{ev.bed_id} · {ev.patient_ref}</span>
                              <span className="nurse-event-status">
                                {ev.acknowledged ? '✓ Acquitté' : ev.priority}
                              </span>
                            </div>
                            <p>{ev.details}</p>
                            <div className="nurse-event-meta">
                              <code>{ev.voice_id_triggered}</code>
                              <span>Tactile · Sans micro</span>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>
              )}

              {tab === 'service' && (
                <div className="nurse-stack">
                  <section className="nurse-card">
                    <div className="nurse-card-head">
                      <h3>Service · 30 lits (Hendrich II)</h3>
                      <button
                        type="button"
                        className="nurse-btn nurse-btn-sm"
                        onClick={() => {
                          handleClose();
                          navigate('/');
                        }}
                      >
                        Tableau mural
                      </button>
                    </div>

                    <div className="nurse-service-tools">
                      <input
                        type="search"
                        className="nurse-search"
                        placeholder="Rechercher P017, LIT-24, surdité, insuline..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                      <div className="nurse-segmented">
                        <button
                          type="button"
                          className={`nurse-seg-btn ${serviceFilter === 'all' ? 'is-active' : ''}`}
                          onClick={() => setServiceFilter('all')}
                        >
                          Tous ({patients.length})
                        </button>
                        <button
                          type="button"
                          className={`nurse-seg-btn ${serviceFilter === 'high' ? 'is-active' : ''}`}
                          onClick={() => setServiceFilter('high')}
                        >
                          Haut risque (≥5)
                        </button>
                        <button
                          type="button"
                          className={`nurse-seg-btn ${serviceFilter === 'custom' ? 'is-active' : ''}`}
                          onClick={() => setServiceFilter('custom')}
                        >
                          Modifiés
                        </button>
                      </div>
                    </div>

                    <div className="nurse-bed-list">
                      {filteredPatients.map((p) => {
                        const isCurrent = p.patient_ref === activePatient.patient_ref;
                        return (
                          <button
                            key={p.patient_ref}
                            type="button"
                            className={`nurse-bed-row ${isCurrent ? 'is-current' : ''}`}
                            onClick={() => {
                              selectPatient(p.patient_ref);
                              setTab('config');
                            }}
                          >
                            <div className="nurse-bed-main">
                              <div className="nurse-bed-title">
                                <strong>{p.bed_id}</strong>
                                <span>{p.patient_ref} · {p.age} ans · {p.sector}</span>
                              </div>
                              <div className="nurse-bed-tags">
                                {p.flags.hearing_impaired && <span className="tag-plum">Sourd</span>}
                                {p.flags.ortho_hypotension && <span className="tag-amber">Vertige</span>}
                                {p.flags.cognitive_impairment && <span className="tag-amber">Cognitif</span>}
                                {p.flags.insulin_risk && <span className="tag-amber">Insuline</span>}
                                {p.flags.exit_policy === 'strict_bed_rest' && (
                                  <span className="tag-crimson">Alitement strict</span>
                                )}
                                {p.flags.mobility_aid && (
                                  <span className="tag-neutral">{p.flags.mobility_aid.replace('_', ' ')}</span>
                                )}
                              </div>
                            </div>
                            <span className={`nurse-bed-score ${p.hendrich2.high_risk ? 'is-high' : ''}`}>
                              {p.hendrich2.score}/16
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                </div>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
