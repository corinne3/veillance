export type GuardianLang = 'fr' | 'en' | 'es' | 'ar';
export type VoiceGender = 'female' | 'male';
export type PostureState = 'EMPTY' | 'LYING' | 'SITTING_IN_BED' | 'BED_EDGE' | 'STANDING' | 'FALL';
export type KinematicEvent = 'FAST_SIT_UP' | 'AGITATION' | null;
export type AlertLevel = 'NONE' | 'PRE_ALERT_ORANGE' | 'CRITICAL_RED' | 'MAINTENANCE';
export type ExitPolicy = 'strict_bed_rest' | 'bed_edge' | 'standing_only' | 'fall_only';
export type MobilityAid = 'deambulateur' | 'aide_humaine' | 'bequilles' | 'canne' | null;
export type LedState = 'OFF' | 'SOFT_AMBER' | 'SOFT_WHITE' | 'ALERT_RED' | 'VISUAL_PULSE';
export type DeviceScreenMode =
  | 'DIM_CLOCK'
  | 'PATIENT_MESSAGE'
  | 'DEAF_ALERT'
  | 'FALL_TRIAGE'
  | 'CARE_PAUSED'
  | 'MAINTENANCE';

export type VoiceId =
  | 'SILENT_NO_ACTION'
  | 'VISUAL_ONLY_DEAF'
  | 'LED_GUIDANCE_ONLY'
  | 'VOICE_REORIENT_CALM'
  | 'VOICE_ORTHO_SLOW'
  | 'VOICE_SEDATIVE_WAIT'
  | 'VOICE_URGENCY_TOILET'
  | 'VOICE_MOBILITY_AID'
  | 'VOICE_CHECK_DISTRESS';

export interface Hendrich2Items {
  confusion_disorientation: boolean;
  symptomatic_depression: boolean;
  altered_elimination: boolean;
  dizziness_vertigo: boolean;
  male_gender: boolean;
  antiepileptics: boolean;
  benzodiazepines: boolean;
  get_up_and_go: 0 | 1 | 3 | 4;
}

export interface Hendrich2Points {
  confusion_disorientation: number;
  symptomatic_depression: number;
  altered_elimination: number;
  dizziness_vertigo: number;
  male_gender: number;
  antiepileptics: number;
  benzodiazepines: number;
  get_up_and_go: number;
}

export interface Hendrich2Score {
  model: string;
  score: number;
  max_score: number;
  threshold: number;
  high_risk: boolean;
  items: Hendrich2Items;
  points: Hendrich2Points;
}

export interface GuardianFlags {
  cognitive_impairment: boolean;
  hearing_impaired: boolean;
  visual_impairment: boolean;
  ortho_hypotension: boolean;
  sedative_active: boolean;
  diuretic_active: boolean;
  insulin_risk: boolean;
  mobility_aid: MobilityAid;
  exit_policy: ExitPolicy;
  alert_dwell_sec: number;
  monitor_day_and_night: boolean;
  pager_enabled: boolean;
}

export interface GuardianPatient {
  patient_ref: string;
  bed_id: string;
  age: number;
  weight_kg: number;
  sector: string;
  stay_days: number;
  antecedents: string;
  lifestyle: string;
  treatments: string;
  medical_history: string;
  reason: string;
  mobility: string;
  caregiver_note: string;
  simulated_situation: string;
  risk_score: number;
  risk_score_max: number;
  risk_level: 1 | 2 | 3;
  hendrich2: Hendrich2Score;
  flags: GuardianFlags;
  risk_reasons: string[];
  is_customized?: boolean;
  lang?: GuardianLang;
  civility?: 'M' | 'F' | null;
}

export interface VoiceTriageResult {
  conscious: boolean;
  pain_reported: string | null;
  priority: 'CRITICAL' | 'HIGH' | 'MEDIUM';
}

export interface GuardianEvent {
  id: string;
  timestamp: string;
  bed_id: string;
  patient_ref: string;
  event: string;
  alert_level: AlertLevel;
  voice_id_triggered: VoiceId;
  confidence: number;
  priority: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'MAINTENANCE';
  details: string;
  voice_triage?: VoiceTriageResult | null;
  pager_enabled: boolean;
  acknowledged: boolean;
  audio_retained_bytes: 0;
}

export interface GuardianDeviceScreen {
  mode: DeviceScreenMode;
  brightness_pct: number;
  headline: string;
  message: string;
  audio_muted: boolean;
  icon: 'moon' | 'shield' | 'wrench' | 'visual_alert' | 'mic' | 'nurse' | 'hand';
}

export interface GuardianDecision {
  posture: PostureState;
  kinematic_event: KinematicEvent;
  confidence: number;
  ambient_lux: number;
  is_dark: boolean;
  num_targets: number;
  caregiver_present: boolean;
  care_paused: boolean;
  imu_tilt_deg: number;
  heartbeat_ok: boolean;
  alert_level: AlertLevel;
  voice_id: VoiceId;
  led_state: LedState;
  vocal_brake_active: boolean;
  vocal_prompt: string | null;
  device_screen: GuardianDeviceScreen;
  decision_reason: string;
  opens_mic: boolean;
  event_name: string | null;
  priority: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'MAINTENANCE' | null;
  risk_pct: number;
}

export const HENDRICH2_MAX_SCORE = 16;
export const HENDRICH2_HIGH_RISK_THRESHOLD = 5;
export const IMU_TILT_ALERT_DEG = 5.0;
export const DARK_LUX_THRESHOLD = 10.0;

export const VOICE_ACTORS: Record<
  GuardianLang,
  {
    label: string;
    short: string;
    rtl?: boolean;
    voices: Record<VoiceGender, { name: string; style: string }>;
  }
> = {
  fr: {
    label: 'Français',
    short: 'FR',
    voices: {
      female: { name: 'Lise', style: 'Douce et apaisante' },
      male: { name: 'Aymeric', style: 'Calme et posé' },
    },
  },
  en: {
    label: 'English',
    short: 'EN',
    voices: {
      female: { name: 'Melanie', style: 'Warm & soothing' },
      male: { name: 'Jerry', style: 'Calm bedside tone' },
    },
  },
  es: {
    label: 'Español',
    short: 'ES',
    voices: {
      female: { name: 'Daniela', style: 'Cálida y clara' },
      male: { name: 'Fernando', style: 'Cálida y pausada' },
    },
  },
  ar: {
    label: 'العربية',
    short: 'AR',
    rtl: true,
    voices: {
      female: { name: 'Leen', style: 'Douce (arabe standard)' },
      male: { name: 'Mohsen', style: 'Posée (arabe standard)' },
    },
  },
};

export const VOICE_CATALOG: Record<
  GuardianLang,
  Record<VoiceId, { headline: string; speech: string; screen: string }>
> = {
  fr: {
    SILENT_NO_ACTION: {
      headline: 'VEILLE CALME',
      speech: '',
      screen: 'Tout va bien · Veille nocturne active',
    },
    VISUAL_ONLY_DEAF: {
      headline: 'RESTEZ AU LIT — AIDE EN ROUTE',
      speech: '',
      screen: "Il fait nuit. Restez assis ou allongé, l'infirmière arrive immédiatement.",
    },
    LED_GUIDANCE_ONLY: {
      headline: 'ÉCLAIRAGE DE GUIDAGE ACTIF',
      speech: '',
      screen: 'Lumière douce au sol activée pour votre sécurité.',
    },
    VOICE_REORIENT_CALM: {
      headline: "VOUS ÊTES À L'HÔPITAL — NUIT",
      speech:
        "Vous êtes à l'hôpital, il fait nuit. Restez tranquillement au lit, quelqu'un arrive.",
      screen: "Vous êtes à l'hôpital, il fait nuit. Restez au lit, une soignante arrive.",
    },
    VOICE_ORTHO_SLOW: {
      headline: 'DOUCEMENT — RESTEZ ASSIS',
      speech:
        'Doucement, ne vous levez pas brusquement. Restez assis au bord du lit, une infirmière arrive.',
      screen:
        "Ne vous levez pas brusquement (risque de vertige). Restez assis, l'infirmière arrive.",
    },
    VOICE_SEDATIVE_WAIT: {
      headline: "ATTENDEZ DE L'AIDE",
      speech:
        "Vous avez pris un traitement qui peut provoquer des vertiges. Restez allongé, l'équipe arrive.",
      screen: 'Traitement sédatif actif. Restez allongé, une soignante arrive.',
    },
    VOICE_URGENCY_TOILET: {
      headline: "L'INFIRMIÈRE ARRIVE TOUT DE SUITE",
      speech:
        "Ne vous précipitez pas seul aux toilettes, l'infirmière a été prévenue et arrive tout de suite.",
      screen: "Ne vous levez pas seul pour les toilettes. L'infirmière arrive immédiatement.",
    },
    VOICE_MOBILITY_AID: {
      headline: 'ATTENDEZ VOTRE AIDE À LA MARCHE',
      speech:
        "Ne vous levez pas sans votre aide à la marche ou sans accompagnement. Restez assis, l'équipe arrive.",
      screen: "Attendez votre aide à la marche / l'équipe soignante avant de vous lever.",
    },
    VOICE_CHECK_DISTRESS: {
      headline: 'AVEZ-VOUS MAL ? BESOIN D’AIDE ?',
      speech:
        "Avez-vous mal quelque part ou un malaise ? Appuyez sur un bouton à l'écran, l'équipe a été alertée.",
      screen: "Appuyez sur un bouton ci-dessous — l'équipe soignante a été alertée.",
    },
  },
  en: {
    SILENT_NO_ACTION: {
      headline: 'CALM STANDBY',
      speech: '',
      screen: 'All clear · Night monitoring active',
    },
    VISUAL_ONLY_DEAF: {
      headline: 'STAY IN BED — NURSE ON THE WAY',
      speech: '',
      screen: 'It is nighttime. Please stay seated or lying down, a nurse is coming right away.',
    },
    LED_GUIDANCE_ONLY: {
      headline: 'FLOOR GUIDANCE LIGHT ON',
      speech: '',
      screen: 'Soft floor lighting turned on for your safety.',
    },
    VOICE_REORIENT_CALM: {
      headline: 'YOU ARE AT THE HOSPITAL — NIGHT',
      speech: 'You are at the hospital, it is nighttime. Stay in bed, someone is coming.',
      screen: 'You are at the hospital, it is nighttime. Stay in bed, help is coming.',
    },
    VOICE_ORTHO_SLOW: {
      headline: 'SLOWLY — STAY SEATED',
      speech:
        'Slowly, do not stand up suddenly. Stay seated on the edge of the bed, a nurse is on the way.',
      screen: 'Do not stand up suddenly (dizziness risk). Stay seated, a nurse is coming.',
    },
    VOICE_SEDATIVE_WAIT: {
      headline: 'PLEASE STAY LYING DOWN',
      speech:
        'You took medication that may cause dizziness. Please stay lying down, help is coming.',
      screen: 'Medication may cause dizziness. Stay lying down, help is on the way.',
    },
    VOICE_URGENCY_TOILET: {
      headline: 'NURSE COMING RIGHT AWAY',
      speech:
        'Please do not rush to the bathroom alone, the nurse has been notified and is coming right away.',
      screen: 'Do not walk to the bathroom alone. A nurse is coming right away.',
    },
    VOICE_MOBILITY_AID: {
      headline: 'WAIT FOR YOUR MOBILITY AID',
      speech:
        'Please do not get up without your mobility aid or assistance. Stay seated, the team is coming.',
      screen: 'Please wait for your mobility aid or staff assistance before standing.',
    },
    VOICE_CHECK_DISTRESS: {
      headline: 'ARE YOU IN PAIN? NEED HELP?',
      speech: 'Are you in pain or feeling unwell? Tap a button on the screen, help is on the way.',
      screen: 'Tap a button below — the care team has been alerted.',
    },
  },
  es: {
    SILENT_NO_ACTION: {
      headline: 'VIGILANCIA TRANQUILA',
      speech: '',
      screen: 'Todo en orden · Vigilancia nocturna activa',
    },
    VISUAL_ONLY_DEAF: {
      headline: 'QUÉDESE EN LA CAMA — AYUDA EN CAMINO',
      speech: '',
      screen: 'Es de noche. Quédese sentado o acostado, la enfermera llega enseguida.',
    },
    LED_GUIDANCE_ONLY: {
      headline: 'LUZ GUÍA ACTIVADA',
      speech: '',
      screen: 'Iluminación suave en el suelo activada para su seguridad.',
    },
    VOICE_REORIENT_CALM: {
      headline: 'ESTÁ EN EL HOSPITAL — NOCHE',
      speech:
        'Está en el hospital, es de noche. Quédese tranquilamente en la cama, alguien viene enseguida.',
      screen: 'Está en el hospital, es de noche. Quédese en la cama, la enfermera viene.',
    },
    VOICE_ORTHO_SLOW: {
      headline: 'DESPACIO — QUÉDESE SENTADO',
      speech:
        'Despacio, no se levante de golpe. Quédese sentado al borde de la cama, la enfermera está en camino.',
      screen: 'No se levante de golpe (riesgo de mareo). Quédese sentado, la enfermera llega.',
    },
    VOICE_SEDATIVE_WAIT: {
      headline: 'QUÉDESE ACOSTADO',
      speech:
        'Ha tomado un medicamento que puede causar mareos. Quédese acostado, el equipo viene a ayudarle.',
      screen: 'Tratamiento sedante activo. Quédese acostado, la enfermera llega.',
    },
    VOICE_URGENCY_TOILET: {
      headline: 'LA ENFERMERA LLEGA ENSEGUIDA',
      speech:
        'Por favor, no vaya solo al baño. La enfermera ya ha sido avisada y llega enseguida.',
      screen: 'No vaya solo al baño. La enfermera ya está en camino.',
    },
    VOICE_MOBILITY_AID: {
      headline: 'ESPERE SU APOYO PARA CAMINAR',
      speech:
        'No se levante sin su apoyo para caminar ni sin ayuda. Quédese sentado, el equipo llega pronto.',
      screen: 'Espere su andador o al equipo antes de levantarse.',
    },
    VOICE_CHECK_DISTRESS: {
      headline: '¿SIENTE DOLOR? ¿NECESITA AYUDA?',
      speech:
        '¿Siente algún dolor o malestar? Pulse un botón en la pantalla, el equipo médico ya está en camino.',
      screen: 'Pulse un botón abajo — equipo médico avisado.',
    },
  },
  ar: {
    SILENT_NO_ACTION: {
      headline: 'مراقبة هادئة',
      speech: '',
      screen: 'كل شيء على ما يرام · المراقبة الليلية نشطة',
    },
    VISUAL_ONLY_DEAF: {
      headline: 'ابقَ في السرير — المساعدة في الطريق',
      speech: '',
      screen: 'الوقت ليل. ابقَ جالساً أو مستلقياً، الممرضة قادمة فوراً.',
    },
    LED_GUIDANCE_ONLY: {
      headline: 'إضاءة الإرشاد مفعّلة',
      speech: '',
      screen: 'تم تشغيل إضاءة أرضية هادئة لسلامتك.',
    },
    VOICE_REORIENT_CALM: {
      headline: 'أنت في المستشفى — ليل',
      speech: 'أنت في المستشفى والوقت ليل الآن. ابقَ في السرير بهدوء، الممرضة في الطريق إليك.',
      screen: 'أنت في المستشفى، الوقت ليل. ابقَ في السرير، الممرضة في الطريق.',
    },
    VOICE_ORTHO_SLOW: {
      headline: 'تمهّل — ابقَ جالساً',
      speech: 'تمهّل، لا تنهض فجأة. ابقَ جالساً على طرف السرير، الممرضة قادمة الآن.',
      screen: 'لا تنهض فجأة (خطر الدوار). ابقَ جالساً، الممرضة قادمة.',
    },
    VOICE_SEDATIVE_WAIT: {
      headline: 'ابقَ مستلقياً — المساعدة قادمة',
      speech: 'لقد تناولت دواءً قد يسبب الدوار. ابقَ مستلقياً، الفريق الطبي في الطريق إليك.',
      screen: 'تم تناول دواء مهدئ. ابقَ مستلقياً، الفريق الطبي قادم.',
    },
    VOICE_URGENCY_TOILET: {
      headline: 'الممرضة قادمة فوراً',
      speech: 'من فضلك لا تذهب إلى الحمام وحدك. تم إبلاغ الممرضة وهي قادمة فوراً.',
      screen: 'لا تذهب إلى الحمام وحدك. الممرضة في الطريق فوراً.',
    },
    VOICE_MOBILITY_AID: {
      headline: 'انتظر وسيلة المساعدة',
      speech: 'لا تنهض بدون وسيلة المساعدة على المشي. ابقَ جالساً، الفريق قادم لمساعدتك.',
      screen: 'انتظر وسيلة المشي أو الفريق الطبي قبل النهوض.',
    },
    VOICE_CHECK_DISTRESS: {
      headline: 'هل تشعر بألم؟ هل تحتاج مساعدة؟',
      speech: 'هل تشعر بألم أو تعب؟ اضغط على أحد الأزرار على الشاشة، الفريق الطبي في الطريق.',
      screen: 'اضغط على أحد الأزرار أدناه — تم إبلاغ الفريق الطبي.',
    },
  },
};

export const POSTURE_LABELS_FR: Record<PostureState, string> = {
  EMPTY: 'Lit vide',
  LYING: 'Couché au lit',
  SITTING_IN_BED: 'Assis au lit',
  BED_EDGE: 'Bord du lit',
  STANDING: 'Debout',
  FALL: 'Chute détectée',
};

export const EXIT_POLICY_META: Record<
  ExitPolicy,
  { label: string; desc: string }
> = {
  strict_bed_rest: {
    label: 'Alitement strict',
    desc: 'Alerte dès le redressement assis au lit (post-op / haut risque)',
  },
  bed_edge: {
    label: 'Pré-alerte bord de lit',
    desc: 'Consigne vocale et alerte dès les jambes au bord du lit (recommandé)',
  },
  standing_only: {
    label: 'Lever debout seul',
    desc: 'Tolère la position assise au bord du lit ; alerte uniquement debout',
  },
  fall_only: {
    label: 'Autonome (chutes seules)',
    desc: 'Zéro alerte de lever ; veilleuse au sol la nuit et détection chute active',
  },
};

export function computeHendrich2(items: Partial<Hendrich2Items>): Hendrich2Score {
  const rawGug = Number(items.get_up_and_go ?? 0);
  const gug: 0 | 1 | 3 | 4 =
    rawGug >= 4 ? 4 : rawGug >= 2 ? 3 : rawGug === 1 ? 1 : 0;

  const clean: Hendrich2Items = {
    confusion_disorientation: Boolean(items.confusion_disorientation),
    symptomatic_depression: Boolean(items.symptomatic_depression),
    altered_elimination: Boolean(items.altered_elimination),
    dizziness_vertigo: Boolean(items.dizziness_vertigo),
    male_gender: Boolean(items.male_gender),
    antiepileptics: Boolean(items.antiepileptics),
    benzodiazepines: Boolean(items.benzodiazepines),
    get_up_and_go: gug,
  };

  const points: Hendrich2Points = {
    confusion_disorientation: clean.confusion_disorientation ? 4 : 0,
    symptomatic_depression: clean.symptomatic_depression ? 2 : 0,
    altered_elimination: clean.altered_elimination ? 1 : 0,
    dizziness_vertigo: clean.dizziness_vertigo ? 1 : 0,
    male_gender: clean.male_gender ? 1 : 0,
    antiepileptics: clean.antiepileptics ? 2 : 0,
    benzodiazepines: clean.benzodiazepines ? 1 : 0,
    get_up_and_go: gug,
  };

  const score = Object.values(points).reduce((acc, v) => acc + v, 0);
  return {
    model: 'Hendrich II',
    score,
    max_score: HENDRICH2_MAX_SCORE,
    threshold: HENDRICH2_HIGH_RISK_THRESHOLD,
    high_risk: score >= HENDRICH2_HIGH_RISK_THRESHOLD,
    items: clean,
    points,
  };
}

export function deriveRiskLevel(
  hendrich2: Hendrich2Score,
  flags: GuardianFlags,
  hasFallHistory = false
): 1 | 2 | 3 {
  const sc = hendrich2.score;
  if (sc >= HENDRICH2_HIGH_RISK_THRESHOLD) return 3;
  if (sc >= 4 && (hasFallHistory || flags.ortho_hypotension || flags.hearing_impaired)) return 3;
  if (flags.hearing_impaired || flags.cognitive_impairment) return 3;

  const hasModifier =
    flags.ortho_hypotension ||
    flags.sedative_active ||
    flags.diuretic_active ||
    flags.insulin_risk ||
    flags.visual_impairment ||
    Boolean(flags.mobility_aid);

  if (sc >= 2 || hasModifier || hasFallHistory) return 2;
  return 1;
}

export function buildHendrich2Reasons(hendrich2: Hendrich2Score): string[] {
  const p = hendrich2.points;
  const reasons: string[] = [];
  if (p.confusion_disorientation) reasons.push('Confusion / désorientation (+4)');
  if (p.symptomatic_depression) reasons.push('Dépression symptomatique (+2)');
  if (p.altered_elimination) reasons.push("Troubles d'élimination / diurétique (+1)");
  if (p.dizziness_vertigo) reasons.push('Vertiges / hypotension orthostatique (+1)');
  if (p.male_gender) reasons.push('Sexe masculin (+1)');
  if (p.antiepileptics) reasons.push('Antiépileptiques (+2)');
  if (p.benzodiazepines) reasons.push('Benzodiazépines / apparentés (+1)');
  if (p.get_up_and_go) reasons.push(`Get-Up-and-Go / mobilité (+${p.get_up_and_go})`);
  if (reasons.length === 0) reasons.push('Hendrich II : 0/16 (faible risque)');
  return reasons;
}

export function hasClinicalFlag(flags: GuardianFlags): boolean {
  return Boolean(
    flags.cognitive_impairment ||
      flags.hearing_impaired ||
      flags.visual_impairment ||
      flags.ortho_hypotension ||
      flags.sedative_active ||
      flags.diuretic_active ||
      flags.insulin_risk ||
      flags.mobility_aid
  );
}

export function selectPreExitVoice(
  flags: GuardianFlags,
  isFastSitUp: boolean,
  isDark: boolean
): { voiceId: VoiceId; reason: string } {
  if (flags.hearing_impaired) {
    return {
      voiceId: 'VISUAL_ONLY_DEAF',
      reason: 'Surdité détectée : audio coupé, écran haute visibilité et alerte infirmière.',
    };
  }
  if (flags.ortho_hypotension && isFastSitUp) {
    return {
      voiceId: 'VOICE_ORTHO_SLOW',
      reason: 'Redressement brusque avec risque de vertige : consigne vocale de ralentissement.',
    };
  }
  if (flags.cognitive_impairment) {
    return {
      voiceId: 'VOICE_REORIENT_CALM',
      reason: 'Désorientation nocturne et tentative de lever : réorientation vocale calme.',
    };
  }
  if (flags.ortho_hypotension) {
    return {
      voiceId: 'VOICE_ORTHO_SLOW',
      reason: 'Risque de vertige au bord du lit : consigne vocale de rester assis.',
    };
  }
  if (flags.sedative_active) {
    return {
      voiceId: 'VOICE_SEDATIVE_WAIT',
      reason: "Traitement sédatif actif : consigne vocale d'attente soignant.",
    };
  }
  if (flags.diuretic_active) {
    return {
      voiceId: 'VOICE_URGENCY_TOILET',
      reason: 'Traitement diurétique et tentative de lever : assistance toilettes proposée.',
    };
  }
  if (flags.mobility_aid) {
    const labels: Record<string, string> = {
      deambulateur: 'déambulateur',
      aide_humaine: 'aide humaine',
      bequilles: 'béquilles',
      canne: 'canne',
    };
    return {
      voiceId: 'VOICE_MOBILITY_AID',
      reason: `Aide à la marche requise (${labels[flags.mobility_aid] ?? flags.mobility_aid}) : rappel vocal avant le lever.`,
    };
  }
  if (flags.visual_impairment || isDark) {
    return {
      voiceId: 'LED_GUIDANCE_ONLY',
      reason: 'Obscurité ou vision réduite : guidage lumineux doux au sol sans alarme inutile.',
    };
  }
  return {
    voiceId: 'SILENT_NO_ACTION',
    reason: 'Patient autonome, aucun facteur de risque critique : veille silencieuse.',
  };
}

function applyCivility(text: string, lang: GuardianLang, civility?: 'M' | 'F' | null): string {
  if (!text || !civility) return text;
  let prefix = '';
  if (lang === 'fr') prefix = civility === 'M' ? 'Monsieur, ' : 'Madame, ';
  else if (lang === 'en') prefix = civility === 'M' ? 'Sir, ' : 'Madam, ';
  if (!prefix) return text;
  return prefix + text.charAt(0).toLowerCase() + text.slice(1);
}

export interface EvaluateInput {
  patient: GuardianPatient;
  posture: PostureState;
  kinematicEvent: KinematicEvent;
  ambientLux: number;
  numTargets: number;
  carePaused: boolean;
  imuTiltDeg: number;
  heartbeatOk?: boolean;
  confidence?: number;
  lang: GuardianLang;
}

/**
 * Moteur déterministe Tier 2 — strictement aligné sur `src/orchestrator/engine.py`.
 * Aucune hallucination : 9 actions VOICE_ID fermées.
 */
export function evaluateGuardianDecision(input: EvaluateInput): GuardianDecision {
  const {
    patient,
    posture,
    kinematicEvent,
    ambientLux,
    numTargets,
    carePaused,
    imuTiltDeg,
    lang,
  } = input;
  const heartbeatOk = input.heartbeatOk ?? true;
  const confidence = input.confidence ?? (posture === 'FALL' ? 0.96 : 0.93);
  const flags = patient.flags;
  const isDark = ambientLux < DARK_LUX_THRESHOLD;
  const caregiverPresent = numTargets >= 2;
  const cat = VOICE_CATALOG[lang] ?? VOICE_CATALOG.fr;

  const entry = (voiceId: VoiceId) => {
    const item = cat[voiceId] ?? cat.SILENT_NO_ACTION;
    const speech = item.speech ? applyCivility(item.speech, lang, patient.civility) : null;
    return { headline: item.headline, speech, screen: item.screen };
  };

  // Priority 1: Fail-safe IMU / Heartbeat Maintenance
  if (!heartbeatOk || Math.abs(imuTiltDeg) >= IMU_TILT_ALERT_DEG) {
    const reason = !heartbeatOk
      ? 'Perte du heartbeat capteur'
      : `Boîtier déplacé / heurté (${imuTiltDeg.toFixed(1)}°)`;
    return {
      posture,
      kinematic_event: kinematicEvent,
      confidence: 1,
      ambient_lux: ambientLux,
      is_dark: isDark,
      num_targets: numTargets,
      caregiver_present: caregiverPresent,
      care_paused: carePaused,
      imu_tilt_deg: imuTiltDeg,
      heartbeat_ok: heartbeatOk,
      alert_level: 'MAINTENANCE',
      voice_id: 'SILENT_NO_ACTION',
      led_state: 'VISUAL_PULSE',
      vocal_brake_active: false,
      vocal_prompt: null,
      device_screen: {
        mode: 'MAINTENANCE',
        brightness_pct: 90,
        headline: 'MAINTENANCE CAPTEUR',
        message: reason,
        audio_muted: true,
        icon: 'wrench',
      },
      decision_reason: reason,
      opens_mic: false,
      event_name: 'sensor_maintenance_alert',
      priority: 'MAINTENANCE',
      risk_pct: 0,
    };
  }

  // Priority 2: Confirmed FALL (day & night, all profiles)
  if (posture === 'FALL') {
    const isDeaf = Boolean(flags.hearing_impaired);
    const voiceId: VoiceId = isDeaf ? 'VISUAL_ONLY_DEAF' : 'VOICE_CHECK_DISTRESS';
    const e = entry(voiceId);
    return {
      posture,
      kinematic_event: kinematicEvent,
      confidence: Math.max(confidence, 0.94),
      ambient_lux: ambientLux,
      is_dark: isDark,
      num_targets: numTargets,
      caregiver_present: caregiverPresent,
      care_paused: carePaused,
      imu_tilt_deg: imuTiltDeg,
      heartbeat_ok: heartbeatOk,
      alert_level: 'CRITICAL_RED',
      voice_id: voiceId,
      led_state: isDeaf ? 'VISUAL_PULSE' : 'ALERT_RED',
      vocal_brake_active: !isDeaf,
      vocal_prompt: isDeaf ? null : e.speech,
      device_screen: {
        mode: isDeaf ? 'DEAF_ALERT' : 'FALL_TRIAGE',
        brightness_pct: 100,
        headline: e.headline,
        message: e.screen,
        audio_muted: isDeaf,
        icon: isDeaf ? 'visual_alert' : 'mic',
      },
      decision_reason: isDeaf
        ? 'Chute confirmée par radar 60 GHz (mode sourd : audio coupé, escalade directe).'
        : 'Chute confirmée par radar 60 GHz → alerte critique + réponse par bouton sur écran.',
      opens_mic: false,
      event_name: 'fall_confirmed',
      priority: isDeaf ? 'CRITICAL' : 'HIGH',
      risk_pct: 96,
    };
  }

  // Priority 3: Caregiver present (>= 2 targets) or Care Pause
  if (caregiverPresent || carePaused) {
    return {
      posture,
      kinematic_event: kinematicEvent,
      confidence,
      ambient_lux: ambientLux,
      is_dark: isDark,
      num_targets: numTargets,
      caregiver_present: caregiverPresent,
      care_paused: carePaused,
      imu_tilt_deg: imuTiltDeg,
      heartbeat_ok: heartbeatOk,
      alert_level: 'NONE',
      voice_id: 'SILENT_NO_ACTION',
      led_state: 'OFF',
      vocal_brake_active: false,
      vocal_prompt: null,
      device_screen: {
        mode: 'CARE_PAUSED',
        brightness_pct: 55,
        headline: caregiverPresent ? 'SOIGNANT PRÉSENT' : 'PAUSE SOINS',
        message: 'Alertes pré-lever inhibées automatiquement (0 fausse alarme).',
        audio_muted: true,
        icon: 'nurse',
      },
      decision_reason: caregiverPresent
        ? 'Soignant détecté dans la chambre (≥ 2 cibles radar) → alertes inhibées.'
        : "Soins en cours (pause activée par l'infirmière) → alertes inhibées.",
      opens_mic: false,
      event_name: null,
      priority: null,
      risk_pct: 8,
    };
  }

  // Priority 4: Prolonged AGITATION in bed
  if (kinematicEvent === 'AGITATION') {
    let voiceId: VoiceId = 'SILENT_NO_ACTION';
    let reason = 'Agitation nocturne sur patient autonome : veille silencieuse.';
    let led: LedState = 'OFF';
    if (flags.hearing_impaired) {
      voiceId = 'VISUAL_ONLY_DEAF';
      led = 'VISUAL_PULSE';
      reason = 'Agitation prolongée avec surdité : écran haute visibilité et alerte infirmière.';
    } else if (flags.insulin_risk) {
      voiceId = 'VOICE_CHECK_DISTRESS';
      led = 'SOFT_AMBER';
      reason =
        'Agitation inhabituelle (diabète sous insuline) : vérification vocale de malaise et pré-alerte.';
    } else if (flags.cognitive_impairment) {
      voiceId = 'VOICE_REORIENT_CALM';
      led = 'SOFT_AMBER';
      reason = 'Agitation nocturne avec désorientation : réorientation vocale calme.';
    }
    if (voiceId !== 'SILENT_NO_ACTION') {
      const e = entry(voiceId);
      const isDeaf = voiceId === 'VISUAL_ONLY_DEAF';
      return {
        posture,
        kinematic_event: kinematicEvent,
        confidence: Math.max(confidence, 0.89),
        ambient_lux: ambientLux,
        is_dark: isDark,
        num_targets: numTargets,
        caregiver_present: false,
        care_paused: false,
        imu_tilt_deg: imuTiltDeg,
        heartbeat_ok: heartbeatOk,
        alert_level: 'PRE_ALERT_ORANGE',
        voice_id: voiceId,
        led_state: led,
        vocal_brake_active: !isDeaf,
        vocal_prompt: isDeaf ? null : e.speech,
        device_screen: {
          mode: isDeaf ? 'DEAF_ALERT' : 'PATIENT_MESSAGE',
          brightness_pct: isDeaf ? 100 : 88,
          headline: e.headline,
          message: e.screen,
          audio_muted: isDeaf,
          icon: isDeaf ? 'visual_alert' : 'hand',
        },
        decision_reason: reason,
        opens_mic: false,
        event_name: 'distress_agitation_alert',
        priority: 'HIGH',
        risk_pct: 78,
      };
    }
  }

  // Priority 5: Pre-Exit / Strict Bed Rest / Fast Sit-Up / Bed-Edge / Standing
  const hasFlag = hasClinicalFlag(flags);
  const policy: ExitPolicy =
    flags.exit_policy || (patient.risk_level <= 1 && !hasFlag ? 'fall_only' : 'bed_edge');
  const effectiveDark = isDark || flags.monitor_day_and_night;
  const isFastSitUp = kinematicEvent === 'FAST_SIT_UP';
  const isAutonomous =
    policy === 'fall_only' || (policy === 'bed_edge' && patient.risk_level <= 1 && !hasFlag);

  if (isAutonomous) {
    if ((posture === 'BED_EDGE' || posture === 'STANDING') && isDark) {
      const e = entry('LED_GUIDANCE_ONLY');
      return {
        posture,
        kinematic_event: kinematicEvent,
        confidence,
        ambient_lux: ambientLux,
        is_dark: isDark,
        num_targets: numTargets,
        caregiver_present: false,
        care_paused: false,
        imu_tilt_deg: imuTiltDeg,
        heartbeat_ok: heartbeatOk,
        alert_level: 'NONE',
        voice_id: 'LED_GUIDANCE_ONLY',
        led_state: 'SOFT_WHITE',
        vocal_brake_active: false,
        vocal_prompt: null,
        device_screen: {
          mode: 'PATIENT_MESSAGE',
          brightness_pct: 42,
          headline: e.headline,
          message: e.screen,
          audio_muted: true,
          icon: 'moon',
        },
        decision_reason:
          "Patient autonome dans l'obscurité : éclairage doux au sol uniquement (0 alerte).",
        opens_mic: false,
        event_name: null,
        priority: null,
        risk_pct: 18,
      };
    }
  } else if (policy === 'strict_bed_rest') {
    if (posture === 'SITTING_IN_BED' || posture === 'BED_EDGE' || posture === 'STANDING') {
      let { voiceId } = selectPreExitVoice(flags, isFastSitUp, effectiveDark);
      if (voiceId === 'SILENT_NO_ACTION' || voiceId === 'LED_GUIDANCE_ONLY') {
        voiceId = flags.hearing_impaired ? 'VISUAL_ONLY_DEAF' : 'VOICE_MOBILITY_AID';
      }
      const isDeaf = voiceId === 'VISUAL_ONLY_DEAF';
      const e = entry(voiceId);
      return {
        posture,
        kinematic_event: kinematicEvent,
        confidence,
        ambient_lux: ambientLux,
        is_dark: isDark,
        num_targets: numTargets,
        caregiver_present: false,
        care_paused: false,
        imu_tilt_deg: imuTiltDeg,
        heartbeat_ok: heartbeatOk,
        alert_level: 'PRE_ALERT_ORANGE',
        voice_id: voiceId,
        led_state: isDeaf ? 'VISUAL_PULSE' : 'SOFT_AMBER',
        vocal_brake_active: !isDeaf,
        vocal_prompt: isDeaf ? null : e.speech,
        device_screen: {
          mode: isDeaf ? 'DEAF_ALERT' : 'PATIENT_MESSAGE',
          brightness_pct: isDeaf ? 100 : 92,
          headline: e.headline,
          message: e.screen,
          audio_muted: isDeaf,
          icon: isDeaf ? 'visual_alert' : 'hand',
        },
        decision_reason:
          'Alitement strict configuré : redressement au lit interdit — alerte infirmière et consigne immédiate.',
        opens_mic: false,
        event_name: posture === 'STANDING' ? 'bed_exit_unassisted' : 'sit_up_strict_alert',
        priority: 'HIGH',
        risk_pct: posture === 'STANDING' ? 88 : 82,
      };
    }
  } else {
    // bed_edge or standing_only
    if (posture === 'SITTING_IN_BED') {
      if (
        policy === 'bed_edge' &&
        isFastSitUp &&
        (flags.ortho_hypotension || flags.hearing_impaired)
      ) {
        const { voiceId, reason } = selectPreExitVoice(flags, true, effectiveDark);
        const isDeaf = voiceId === 'VISUAL_ONLY_DEAF';
        const e = entry(voiceId);
        return {
          posture,
          kinematic_event: kinematicEvent,
          confidence,
          ambient_lux: ambientLux,
          is_dark: isDark,
          num_targets: numTargets,
          caregiver_present: false,
          care_paused: false,
          imu_tilt_deg: imuTiltDeg,
          heartbeat_ok: heartbeatOk,
          alert_level: 'PRE_ALERT_ORANGE',
          voice_id: voiceId,
          led_state: isDeaf ? 'VISUAL_PULSE' : 'SOFT_AMBER',
          vocal_brake_active: !isDeaf,
          vocal_prompt: isDeaf ? null : e.speech,
          device_screen: {
            mode: isDeaf ? 'DEAF_ALERT' : 'PATIENT_MESSAGE',
            brightness_pct: isDeaf ? 100 : 88,
            headline: e.headline,
            message: e.screen,
            audio_muted: isDeaf,
            icon: isDeaf ? 'visual_alert' : 'hand',
          },
          decision_reason: reason,
          opens_mic: false,
          event_name: 'fast_sit_up_alert',
          priority: 'HIGH',
          risk_pct: 78,
        };
      }
      if (isDark || flags.visual_impairment) {
        const e = entry('LED_GUIDANCE_ONLY');
        return {
          posture,
          kinematic_event: kinematicEvent,
          confidence,
          ambient_lux: ambientLux,
          is_dark: isDark,
          num_targets: numTargets,
          caregiver_present: false,
          care_paused: false,
          imu_tilt_deg: imuTiltDeg,
          heartbeat_ok: heartbeatOk,
          alert_level: 'NONE',
          voice_id: 'LED_GUIDANCE_ONLY',
          led_state: 'SOFT_AMBER',
          vocal_brake_active: false,
          vocal_prompt: null,
          device_screen: {
            mode: 'PATIENT_MESSAGE',
            brightness_pct: 50,
            headline: e.headline,
            message: e.screen,
            audio_muted: true,
            icon: 'moon',
          },
          decision_reason: `Redressement au lit (${ambientLux.toFixed(0)} lux) → éclairage doux au sol, pas encore d'alerte.`,
          opens_mic: false,
          event_name: null,
          priority: null,
          risk_pct: 36,
        };
      }
    } else if (posture === 'BED_EDGE' || posture === 'STANDING') {
      if (policy === 'standing_only' && posture === 'BED_EDGE') {
        if (isDark || flags.visual_impairment) {
          const e = entry('LED_GUIDANCE_ONLY');
          return {
            posture,
            kinematic_event: kinematicEvent,
            confidence,
            ambient_lux: ambientLux,
            is_dark: isDark,
            num_targets: numTargets,
            caregiver_present: false,
            care_paused: false,
            imu_tilt_deg: imuTiltDeg,
            heartbeat_ok: heartbeatOk,
            alert_level: 'NONE',
            voice_id: 'LED_GUIDANCE_ONLY',
            led_state: 'SOFT_AMBER',
            vocal_brake_active: false,
            vocal_prompt: null,
            device_screen: {
              mode: 'PATIENT_MESSAGE',
              brightness_pct: 50,
              headline: e.headline,
              message: e.screen,
              audio_muted: true,
              icon: 'moon',
            },
            decision_reason:
              'Bord du lit toléré (politique lever debout seul) : guidage lumineux doux uniquement.',
            opens_mic: false,
            event_name: null,
            priority: null,
            risk_pct: 42,
          };
        }
      } else {
        const { voiceId, reason } = selectPreExitVoice(flags, isFastSitUp, effectiveDark);
        const isDeaf = voiceId === 'VISUAL_ONLY_DEAF';
        const isSilent = voiceId === 'SILENT_NO_ACTION' || voiceId === 'LED_GUIDANCE_ONLY';
        const e = entry(voiceId);
        return {
          posture,
          kinematic_event: kinematicEvent,
          confidence,
          ambient_lux: ambientLux,
          is_dark: isDark,
          num_targets: numTargets,
          caregiver_present: false,
          care_paused: false,
          imu_tilt_deg: imuTiltDeg,
          heartbeat_ok: heartbeatOk,
          alert_level: isSilent ? 'NONE' : 'PRE_ALERT_ORANGE',
          voice_id: voiceId,
          led_state: isDeaf ? 'VISUAL_PULSE' : isDark ? 'SOFT_AMBER' : 'SOFT_WHITE',
          vocal_brake_active: !isSilent && !isDeaf,
          vocal_prompt: isSilent || isDeaf ? null : e.speech,
          device_screen: {
            mode: isDeaf ? 'DEAF_ALERT' : 'PATIENT_MESSAGE',
            brightness_pct: isDeaf ? 100 : 88,
            headline: e.headline,
            message: e.screen,
            audio_muted: isSilent || isDeaf,
            icon: isDeaf ? 'visual_alert' : isSilent ? 'moon' : 'hand',
          },
          decision_reason: reason,
          opens_mic: false,
          event_name: isSilent
            ? null
            : posture === 'STANDING'
              ? 'bed_exit_unassisted'
              : isFastSitUp
                ? 'fast_sit_up_alert'
                : 'pre_exit_alert',
          priority: isSilent ? null : patient.risk_level >= 3 ? 'HIGH' : 'MEDIUM',
          risk_pct: isSilent ? 24 : posture === 'STANDING' ? 84 : 74,
        };
      }
    }
  }

  // Default calm standby
  const standby = entry('SILENT_NO_ACTION');
  return {
    posture,
    kinematic_event: kinematicEvent,
    confidence,
    ambient_lux: ambientLux,
    is_dark: isDark,
    num_targets: numTargets,
    caregiver_present: false,
    care_paused: false,
    imu_tilt_deg: imuTiltDeg,
    heartbeat_ok: heartbeatOk,
    alert_level: 'NONE',
    voice_id: 'SILENT_NO_ACTION',
    led_state: 'OFF',
    vocal_brake_active: false,
    vocal_prompt: null,
    device_screen: {
      mode: 'DIM_CLOCK',
      brightness_pct: isDark ? 8 : 45,
      headline: standby.headline,
      message: standby.screen,
      audio_muted: Boolean(flags.hearing_impaired),
      icon: isDark ? 'moon' : 'shield',
    },
    decision_reason: `Veille calme (${POSTURE_LABELS_FR[posture]}, ${ambientLux.toFixed(0)} lux) : aucune alerte.`,
    opens_mic: false,
    event_name: null,
    priority: null,
    risk_pct: Math.min(28, 6 + patient.risk_score),
  };
}
