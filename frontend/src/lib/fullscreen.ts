type FullscreenDoc = Document & {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type FullscreenEl = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

type LockableOrientation = ScreenOrientation & {
  lock?: (orientation: 'landscape' | 'portrait' | 'any') => Promise<void>;
  unlock?: () => void;
};

export function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia?.('(display-mode: fullscreen)').matches ||
    window.matchMedia?.('(display-mode: standalone)').matches ||
    Boolean(nav.standalone)
  );
}

export function isFullscreenActive(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as FullscreenDoc;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

export function canRequestFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as FullscreenDoc;
  const root = document.documentElement as FullscreenEl;
  return Boolean(
    (doc.fullscreenEnabled || doc.webkitFullscreenEnabled) &&
      (root.requestFullscreen || root.webkitRequestFullscreen)
  );
}

export async function enterFullscreen(lockLandscape = true): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  const root = document.documentElement as FullscreenEl;
  try {
    if (root.requestFullscreen) {
      await root.requestFullscreen({ navigationUI: 'hide' });
    } else if (root.webkitRequestFullscreen) {
      await root.webkitRequestFullscreen();
    } else {
      return false;
    }
    if (lockLandscape && typeof screen !== 'undefined') {
      const orientation = screen.orientation as LockableOrientation | undefined;
      try {
        await orientation?.lock?.('landscape');
      } catch {
        // Orientation lock is optional and unsupported on desktop/iOS
      }
    }
    return true;
  } catch {
    return false;
  }
}

export async function exitFullscreen(): Promise<void> {
  if (typeof document === 'undefined') return;
  const doc = document as FullscreenDoc;
  try {
    if (doc.fullscreenElement && doc.exitFullscreen) {
      await doc.exitFullscreen();
    } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
      await doc.webkitExitFullscreen();
    }
    if (typeof screen !== 'undefined') {
      const orientation = screen.orientation as LockableOrientation | undefined;
      try {
        orientation?.unlock?.();
      } catch {
        // Ignore unlock errors
      }
    }
  } catch {
    // Ignore exit errors
  }
}

export async function toggleBrowserFullscreen(lockLandscape = true): Promise<boolean> {
  if (isFullscreenActive()) {
    await exitFullscreen();
    return false;
  }
  return enterFullscreen(lockLandscape);
}

export function subscribeFullscreen(cb: (active: boolean) => void): () => void {
  if (typeof document === 'undefined') return () => {};
  const handler = () => cb(isFullscreenActive());
  document.addEventListener('fullscreenchange', handler);
  document.addEventListener('webkitfullscreenchange', handler);
  return () => {
    document.removeEventListener('fullscreenchange', handler);
    document.removeEventListener('webkitfullscreenchange', handler);
  };
}
