import { useEffect, useState } from 'react';

export type AppRoute =
  | { view: 'dashboard' }
  | { view: 'device'; room: string }
  | { view: 'pitch' }
  | { view: 'tokens' };

export function parseRoute(pathname: string): AppRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/dashboard') {
    return { view: 'dashboard' };
  }
  if (clean === '/pitch') {
    return { view: 'pitch' };
  }
  if (clean === '/tokens') {
    return { view: 'tokens' };
  }
  const deviceMatch = clean.match(/^\/appareil\/([^/]+)$/);
  if (deviceMatch) {
    return { view: 'device', room: decodeURIComponent(deviceMatch[1]) };
  }
  if (clean === '/appareil' || clean === '/boitier' || clean === '/mobile') {
    return { view: 'device', room: '203' };
  }
  return { view: 'dashboard' };
}

export function navigate(to: string) {
  if (window.location.pathname === to) return;
  window.history.pushState({}, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo({ top: 0, behavior: 'auto' });
}

export function useRoute(): AppRoute {
  const [route, setRoute] = useState<AppRoute>(() => parseRoute(window.location.pathname));

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  return route;
}
