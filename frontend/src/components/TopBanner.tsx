import { useEffect, useState } from 'react';
import { exitFullscreen, enterFullscreen } from '../lib/fullscreen';
import { navigate } from '../lib/router';
import { useRoomStore } from '../lib/roomStore';
import type { SortMode } from '../lib/sort';

interface TopBannerProps {
  sortMode: SortMode;
  onSortChange: (mode: SortMode) => void;
  urgentCount: number;
  offlineCount: number;
  callCount: number;
  onOpenOfflineRoom: () => void;
}

function formatClock(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function TopBanner({
  sortMode,
  onSortChange,
  urgentCount,
  offlineCount,
  callCount,
  onOpenOfflineRoom,
}: TopBannerProps) {
  const {
    theme,
    toggleTheme,
    connectionMode,
    demoIsLive,
    runScenario,
    triggerPatientCall,
    toggleSensorOffline,
    simulateConnectionDrop,
    resetDemo,
    activeScenario,
  } = useRoomStore();

  const [showDemoControls, setShowDemoControls] = useState(false);
  const [wallMode, setWallMode] = useState(false);
  const [clock, setClock] = useState<string>(formatClock);

  useEffect(() => {
    const id = window.setInterval(() => setClock(formatClock()), 15000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <header className="exec-topbar" aria-label="Barre de navigation poste de soins">
      <div className="exec-topbar-inner">
        <div className="exec-brand">
          <span className="exec-logo" aria-hidden="true">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
              <path
                d="M3 12h4l2.5-6 4 12 2.5-6H21"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <h1 className="exec-title">Vigilance Chutes</h1>
          <span className="exec-clock" aria-label={`Heure actuelle ${clock}`}>
            {clock}
          </span>
          {(demoIsLive || connectionMode === 'live') && (
            <span className="exec-source-pill exec-source-pill-live">
              {connectionMode === 'live' ? 'Connecté' : 'Direct · Ch. 203'}
            </span>
          )}
        </div>

        <div className="exec-metrics" aria-label="Synthèse temps réel">
          <span className="exec-metric-item">
            <span
              className={`exec-metric-val ${urgentCount > 0 ? 'exec-metric-val-alert' : ''}`}
            >
              {urgentCount}
            </span>
            <span>niv. 2–3</span>
          </span>

          {offlineCount > 0 ? (
            <button
              type="button"
              className="exec-offline-link"
              onClick={onOpenOfflineRoom}
              title="Ouvrir la chambre avec capteur hors ligne"
            >
              <span className="exec-metric-val">{offlineCount}</span>
              <span>hors ligne</span>
            </button>
          ) : (
            <span className="exec-metric-item">
              <span className="exec-metric-val">0</span>
              <span>hors ligne</span>
            </span>
          )}

          <span className="exec-metric-item">
            <span className="exec-metric-val">{callCount}</span>
            <span>appel</span>
          </span>
        </div>

        <div className="exec-controls">
          {!wallMode && (
            <>
              <div className="segmented" role="group" aria-label="Mode de tri">
                <button
                  type="button"
                  className="segmented-btn"
                  aria-pressed={sortMode === 'priority'}
                  onClick={() => onSortChange('priority')}
                >
                  Par %
                </button>
                <button
                  type="button"
                  className="segmented-btn"
                  aria-pressed={sortMode === 'number'}
                  onClick={() => onSortChange('number')}
                >
                  Numéro
                </button>
              </div>

              <button
                type="button"
                className="dash-btn"
                aria-expanded={showDemoControls}
                onClick={() => setShowDemoControls((v) => !v)}
              >
                Scénarios
              </button>

              <button
                type="button"
                className="dash-btn"
                onClick={() => navigate('/appareil/203')}
              >
                Appareil 203
              </button>

              <button type="button" className="dash-btn" onClick={toggleTheme}>
                {theme === 'light' ? 'Mode nuit' : 'Mode jour'}
              </button>
            </>
          )}

          <button
            type="button"
            className="dash-btn"
            aria-pressed={wallMode}
            onClick={() => {
              const next = !wallMode;
              setWallMode(next);
              setShowDemoControls(false);
              if (next) void enterFullscreen(true);
              else void exitFullscreen();
            }}
          >
            {wallMode ? 'Quitter mode mur' : 'Mode mur'}
          </button>
        </div>
      </div>

      {!wallMode && showDemoControls && (
        <div
          className="demo-drawer-bar"
          role="group"
          aria-label="Scénarios chambre 203"
        >
          <span className="demo-bar-label">Ch. 203 :</span>
          <button
            type="button"
            className="btn-sm"
            aria-pressed={activeScenario === 'normal'}
            onClick={() => runScenario('normal', '203')}
          >
            Normal
          </button>
          <button
            type="button"
            className="btn-sm"
            aria-pressed={activeScenario === 'bend'}
            onClick={() => runScenario('bend', '203')}
          >
            Se baisser (0 alerte)
          </button>
          <button
            type="button"
            className="btn-sm"
            aria-pressed={activeScenario === 'lie'}
            onClick={() => runScenario('lie', '203')}
          >
            Allongement lent (Niv. 2)
          </button>
          <button
            type="button"
            className="btn-sm"
            aria-pressed={activeScenario === 'bed_exit'}
            onClick={() => runScenario('bed_exit', '203')}
          >
            Sortie de lit nuit
          </button>
          <button
            type="button"
            className="btn-sm btn-sm-danger"
            aria-pressed={activeScenario === 'fall'}
            onClick={() => runScenario('fall', '203')}
          >
            Chute (Niv. 3)
          </button>
          <button
            type="button"
            className="btn-sm"
            onClick={() => triggerPatientCall('203')}
          >
            Appel patient 203
          </button>
          <button
            type="button"
            className="btn-sm"
            onClick={() => toggleSensorOffline('208')}
          >
            Capteur 208
          </button>
          <button
            type="button"
            className="btn-sm"
            onClick={simulateConnectionDrop}
          >
            Perte WS
          </button>
          <button type="button" className="btn-sm" onClick={resetDemo}>
            Réinitialiser
          </button>
        </div>
      )}
    </header>
  );
}
