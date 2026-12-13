import { useEffect, useRef } from 'react';
import { LevelIcon } from './LevelIcon';
import { getRoomPercentClass } from './RoomCell';
import { TrendChart } from './TrendChart';
import { PATIENT_NEED_META } from '../lib/roomStore';
import { navigate } from '../lib/router';
import { formatDuration } from '../lib/sort';
import type { RoomEvent, RoomState } from '../types';

interface DetailPanelProps {
  room: RoomState | null;
  events: RoomEvent[];
  onClose: () => void;
  onConfirm: (room: string) => void;
  onDismiss: (room: string) => void;
  onMarkVisited: (room: string) => void;
}

const FEELING_TEXT = {
  bien: 'Bien',
  moyen: 'Moyen',
  pas_bien: 'Pas bien',
} as const;

export function DetailPanel({
  room,
  events,
  onClose,
  onConfirm,
  onDismiss,
  onMarkVisited,
}: DetailPanelProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!room) return;
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [room, onClose]);

  if (!room) return null;

  const roomEvents = events.filter((e) => e.room === room.room);

  return (
    <div
      className="detail-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        className="detail-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="detail-room-title"
      >
        <div className="detail-header">
          <div>
            <h2 id="detail-room-title" style={{ margin: 0, fontSize: 30 }}>
              Chambre {room.room}
            </h2>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            className="btn"
            onClick={onClose}
          >
            Fermer (Échap)
          </button>
        </div>

        <div className="detail-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <LevelIcon
              kind={
                room.sensor !== 'online'
                  ? 'offline'
                  : room.confirmed
                    ? 'confirmed'
                    : (`level-${room.level}` as const)
              }
              size={28}
            />
            <strong style={{ fontSize: 22 }}>
              {room.sensor !== 'online'
                ? 'Capteur hors ligne'
                : room.confirmed
                  ? 'Alerte confirmée par un soignant'
                  : `Niveau ${room.level} — ${room.label}`}
            </strong>
          </div>
          <p style={{ margin: 0, fontSize: 17 }}>
            Indice de détection :{' '}
            <strong className={`tabular ${getRoomPercentClass(room)}`}>
              {room.risk_index === null ? 'Capteur hors ligne' : `${room.risk_index} %`}
            </strong>
          </p>
          <p style={{ margin: 0, fontSize: 17 }}>
            Durée : <strong className="tabular">{formatDuration(room.since_s)}</strong> · Veilleuse :{' '}
            <strong>{room.night_light === 'on' ? 'active' : 'inactive'}</strong>
          </p>
          <p style={{ margin: 0, fontSize: 17 }}>
            Dernière visite : <strong>{room.last_visit.by}</strong> à{' '}
            <strong className="tabular">{room.last_visit.at}</strong>
            {room.last_feeling ? ` · Ressenti : ${FEELING_TEXT[room.last_feeling]}` : ''}
            {room.last_need ? ` · Besoin : ${PATIENT_NEED_META[room.last_need].label}` : ''}
          </p>
        </div>

        <div className="detail-card">
          <h3 style={{ margin: 0, fontSize: 20 }}>Raisons observables</h3>
          <ul className="detail-event-list">
            {room.reasons.map((reason, i) => (
              <li key={i} className="detail-event-item">
                {reason}
              </li>
            ))}
          </ul>
        </div>

        <div className="detail-actions">
          <button
            type="button"
            className="btn detail-btn-confirm"
            onClick={() => onConfirm(room.room)}
          >
            Alerte confirmée
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => onDismiss(room.room)}
          >
            Écarter l'alerte
          </button>
          <button
            type="button"
            className="btn detail-btn-visit"
            onClick={() => onMarkVisited(room.room)}
          >
            Marquer comme vue
          </button>
        </div>

        <div className="detail-card">
          <h3 style={{ margin: 0, fontSize: 20 }}>Tendance sur 1 heure</h3>
          <TrendChart trend={room.trend} room={room.room} />
        </div>

        <div className="detail-card">
          <h3 style={{ margin: 0, fontSize: 20 }}>Événements récents (session)</h3>
          {roomEvents.length === 0 ? (
            <p style={{ margin: 0, color: 'var(--text-2)' }}>
              Aucun événement particulier enregistré dans la dernière heure.
            </p>
          ) : (
            <ul className="detail-event-list">
              {roomEvents.map((ev) => (
                <li key={ev.id} className="detail-event-item">
                  <strong className="tabular">{ev.time}</strong>
                  <span>
                    {ev.title} ({ev.status})
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <button
          type="button"
          className="btn"
          onClick={() => navigate(`/appareil/${room.room}`)}
        >
          Ouvrir l’écran appareil de la chambre {room.room}
        </button>
      </aside>
    </div>
  );
}
