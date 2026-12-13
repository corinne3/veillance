import { playLevelTone, triggerVibration } from './audioFeedback';
import type { AlertLevel, GuardianLang, VoiceGender, VoiceId } from './guardianEngine';

const STUDIO_VOICE_IDS = new Set<VoiceId>([
  'VOICE_REORIENT_CALM',
  'VOICE_ORTHO_SLOW',
  'VOICE_SEDATIVE_WAIT',
  'VOICE_URGENCY_TOILET',
  'VOICE_MOBILITY_AID',
  'VOICE_CHECK_DISTRESS',
]);

let sharedAudioEl: HTMLAudioElement | null = null;
let fadeTimer: number | null = null;
const speakingListeners = new Set<(state: SpeakerState) => void>();

export interface SpeakerState {
  speaking: boolean;
  source: 'studio' | 'dect' | null;
  voiceId: VoiceId | null;
  lang: GuardianLang;
  gender: VoiceGender;
}

let currentSpeakerState: SpeakerState = {
  speaking: false,
  source: null,
  voiceId: null,
  lang: 'fr',
  gender: 'female',
};

function emitSpeaker(next: SpeakerState) {
  currentSpeakerState = next;
  speakingListeners.forEach((cb) => cb(next));
}

export function subscribeSpeaker(cb: (state: SpeakerState) => void): () => void {
  speakingListeners.add(cb);
  cb(currentSpeakerState);
  return () => {
    speakingListeners.delete(cb);
  };
}

export function stopAllDeviceAudio() {
  if (fadeTimer !== null) {
    window.clearInterval(fadeTimer);
    fadeTimer = null;
  }
  if (sharedAudioEl) {
    try {
      sharedAudioEl.pause();
      sharedAudioEl.currentTime = 0;
    } catch {
      // Ignore media pause error in jsdom
    }
  }
  emitSpeaker({
    ...currentSpeakerState,
    speaking: false,
    source: null,
    voiceId: null,
  });
}

/**
 * Joue uniquement les vraies voix humaines studio ElevenLabs offline
 * (`/audio/{lang}/{gender}/{VOICE_ID}.mp3`) avec fondu progressif de 700 ms.
 * Zéro synthèse robotique `speechSynthesis` navigateur.
 */
export function playStudioVoice(opts: {
  voiceId: VoiceId;
  lang: GuardianLang;
  gender: VoiceGender;
  fallbackText?: string | null;
  muted: boolean;
  deafMode?: boolean;
}) {
  const { voiceId, lang, gender, muted, deafMode } = opts;
  stopAllDeviceAudio();

  if (muted || deafMode) {
    return false;
  }
  if (!STUDIO_VOICE_IDS.has(voiceId)) {
    return false;
  }
  if (typeof window === 'undefined' || typeof Audio === 'undefined' || import.meta.env.MODE === 'test') {
    return false;
  }

  const url = `/audio/${lang}/${gender}/${voiceId}.mp3`;
  try {
    if (!sharedAudioEl) {
      sharedAudioEl = new Audio();
      sharedAudioEl.preload = 'auto';
    }
    const audio = sharedAudioEl;
    audio.src = url;
    audio.currentTime = 0;
    audio.volume = 0.08;
    emitSpeaker({ speaking: true, source: 'studio', voiceId, lang, gender });

    const onDone = () => {
      if (fadeTimer !== null) {
        window.clearInterval(fadeTimer);
        fadeTimer = null;
      }
      emitSpeaker({ speaking: false, source: null, voiceId: null, lang, gender });
    };

    audio.onended = onDone;
    audio.onerror = onDone;

    const startTime = performance.now();
    const fadeMs = 700;
    fadeTimer = window.setInterval(() => {
      const p = Math.min(1, (performance.now() - startTime) / fadeMs);
      try {
        audio.volume = Math.min(1, 0.08 + 0.92 * p);
      } catch {
        // Ignore read-only volume on iOS Safari (hardware volume controls output)
      }
      if (p >= 1 && fadeTimer !== null) {
        window.clearInterval(fadeTimer);
        fadeTimer = null;
      }
    }, 35);

    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        onDone();
      });
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Sonnerie médicale DECT du bipeur infirmier (100 % Web Audio hors-ligne).
 */
export function playDectPagerAlert(level: AlertLevel, muted: boolean, pagerEnabled = true) {
  if (muted || !pagerEnabled || level === 'NONE') return;
  if (level === 'CRITICAL_RED') {
    playLevelTone(3, false);
    triggerVibration(3);
  } else if (level === 'PRE_ALERT_ORANGE') {
    playLevelTone(2, false);
    triggerVibration(2);
  } else if (level === 'MAINTENANCE') {
    playLevelTone(1, false);
    triggerVibration(1);
  }
}
