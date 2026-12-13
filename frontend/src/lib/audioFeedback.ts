import type { VigilanceLevel } from '../types';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function scheduleTone(ctx: AudioContext, startOffsetS: number, freq: number, durationS: number) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;

  const t0 = ctx.currentTime + startOffsetS;
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(0.18, t0 + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + durationS);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + durationS + 0.02);
}

/**
 * Synthèse WebAudio pure (aucun fichier audio externe) :
 * niveau 0 = silence, niveau 1 = 1 bip, niveau 2 = 2 bips, niveau 3 = double bip urgent.
 */
export function playLevelTone(level: VigilanceLevel, muted: boolean): boolean {
  if (muted || level === 0) return false;
  const ctx = getAudioContext();
  if (!ctx) return false;

  if (level === 1) {
    scheduleTone(ctx, 0, 520, 0.16);
  } else if (level === 2) {
    scheduleTone(ctx, 0, 620, 0.14);
    scheduleTone(ctx, 0.22, 620, 0.14);
  } else {
    scheduleTone(ctx, 0, 740, 0.18);
    scheduleTone(ctx, 0.24, 880, 0.22);
  }
  return true;
}

export function playSoftConfirmTone(muted: boolean) {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  scheduleTone(ctx, 0, 523.25, 0.12);
  scheduleTone(ctx, 0.14, 659.25, 0.16);
}

export function triggerVibration(level: VigilanceLevel) {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  const navWithActivation = navigator as Navigator & {
    userActivation?: { hasBeenActive: boolean };
  };
  if (navWithActivation.userActivation && !navWithActivation.userActivation.hasBeenActive) {
    return;
  }
  if (level === 0) return;
  if (level === 1) {
    navigator.vibrate([120]);
  } else if (level === 2) {
    navigator.vibrate([120, 90, 120]);
  } else {
    navigator.vibrate([320, 120, 320]);
  }
}

/**
 * Lit un message à voix haute en fr-FR via speechSynthesis,
 * avec repli automatique par bip WebAudio si la voix hors ligne est absente.
 */
export function speakMessage(text: string, muted: boolean, fallbackLevel: VigilanceLevel = 1): 'speech' | 'beep' | 'muted' {
  if (muted) return 'muted';
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'fr-FR';
      utterance.rate = 0.92;
      utterance.pitch = 1.0;
      window.speechSynthesis.speak(utterance);
      return 'speech';
    } catch {
      playLevelTone(fallbackLevel, false);
      return 'beep';
    }
  }
  playLevelTone(fallbackLevel, false);
  return 'beep';
}

export function cancelSpeech() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore
    }
  }
}
