import { motion } from 'motion/react';
import { LevelIcon, type IconKind } from './LevelIcon';
import { formatDuration } from '../lib/sort';
import type { RoomState } from '../types';

interface RoomCellProps {
  room: RoomState;
  isLiveRoom: boolean;
  onSelect: (room: RoomState) => void;
  buttonRef: (el: HTMLButtonElement | null) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => void;
}

export function getRoomPercentClass(room: RoomState): string {
  const isOffline = room.sensor !== 'online' || room.risk_index === null;
  if (isOffline) return 'room-percent-offline';
  if (room.confirmed) return 'room-percent-confirmed';
  if (room.level === 3 || room.patient_call || (room.risk_index !== null && room.risk_index >= 75)) {
    return 'room-percent-alert';
  }
  if (room.level === 2 || (room.risk_index !== null && room.risk_index >= 55)) {
    return 'room-percent-lvl-2';
  }
  if (room.level === 1 || (room.risk_index !== null && room.risk_index >= 30)) {
    return 'room-percent-lvl-1';
  }
  return 'room-percent-lvl-0';
}

export function RoomCell({
  room,
  isLiveRoom,
  onSelect,
  buttonRef,
  onKeyDown,
}: RoomCellProps) {
  const isOffline = room.sensor !== 'online' || room.risk_index === null;
  const isConfirmed = Boolean(room.confirmed && !isOffline);
  const isAlert = !isOffline && !isConfirmed && (room.level === 3 || room.patient_call);
  const isCalm = !isOffline && !isConfirmed && room.level === 0 && !room.patient_call;

  let cellClass = 'room-cell';
  let meterClass = 'room-meter-fill room-meter-fill-calm';
  let statusText = room.label;
  let iconKind: IconKind = 'level-0';
  const percentClass = getRoomPercentClass(room);

  if (isOffline) {
    cellClass = 'room-cell room-cell-offline';
    meterClass = 'room-meter-fill';
    statusText = 'Hors ligne';
    iconKind = 'offline';
  } else if (isConfirmed) {
    cellClass = 'room-cell room-cell-confirmed';
    meterClass = 'room-meter-fill room-meter-fill-confirmed';
    statusText = 'Confirmé';
    iconKind = 'confirmed';
  } else if (isAlert || (room.risk_index !== null && room.risk_index >= 75)) {
    cellClass = 'room-cell room-cell-lvl-3';
    meterClass = 'room-meter-fill room-meter-fill-alert';
    statusText = room.patient_call ? 'Appel' : 'Alerte';
    iconKind = room.patient_call ? 'call' : 'level-3';
  } else if (room.level === 2 || (room.risk_index !== null && room.risk_index >= 55)) {
    cellClass = 'room-cell room-cell-lvl-2';
    meterClass = 'room-meter-fill room-meter-fill-lvl-2';
    statusText = 'Attention';
    iconKind = 'level-2';
  } else if (room.level === 1 || (room.risk_index !== null && room.risk_index >= 30)) {
    cellClass = 'room-cell room-cell-lvl-1';
    meterClass = 'room-meter-fill room-meter-fill-lvl-1';
    statusText = 'À surveiller';
    iconKind = 'level-1';
  }

  const primaryReason = room.reasons[0] ?? 'Activité habituelle';
  const displayReason = isOffline ? 'Chambre non surveillée' : primaryReason;
  const durationText = formatDuration(room.since_s);
  const ariaLabel = `Chambre ${room.room}, ${statusText}, ${
    room.risk_index === null ? 'capteur hors ligne' : `${room.risk_index} pour cent`
  }, ${primaryReason}, depuis ${durationText}`;

  return (
    <motion.button
      ref={buttonRef}
      type="button"
      layout
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className={cellClass}
      aria-label={ariaLabel}
      onClick={() => onSelect(room)}
      onKeyDown={onKeyDown}
    >
      {/* 1. Ligne principale : Pourcentage en gros à gauche + Numéro de chambre à droite */}
      <div className="room-hero-row">
        <div className={`room-percent-big ${percentClass}`}>
          {room.risk_index === null ? (
            <span>—</span>
          ) : (
            <>
              <span>{room.risk_index}</span>
              <span className="room-percent-unit">%</span>
            </>
          )}
        </div>

        <div className="room-num-group">
          {isLiveRoom && <span className="room-live-tag">LIVE</span>}
          <span className="room-num-big">{room.room}</span>
        </div>
      </div>

      {/* 2. Barre de jauge fine */}
      {!isOffline && room.risk_index !== null ? (
        <div className="room-meter-track" aria-hidden="true">
          <div
            className={meterClass}
            style={{ width: `${Math.min(100, Math.max(0, room.risk_index))}%` }}
          />
        </div>
      ) : (
        <div className="room-meter-track" aria-hidden="true" />
      )}

      {/* 3. Pied de carte épuré : ultra-discret si Calme, explicite si Attention/Alerte/Hors ligne */}
      {isCalm ? (
        <div className="room-calm-footer">
          <span className="status-dot status-dot-0" aria-hidden="true" />
          <span>Calme</span>
        </div>
      ) : (
        <div className="room-active-footer">
          <div className="room-active-status-row">
            {isOffline ? (
              <span className="status-pill-offline">
                <LevelIcon kind={iconKind} size={13} />
                <span>{statusText}</span>
              </span>
            ) : isConfirmed ? (
              <span className="status-pill-confirmed">
                <LevelIcon kind={iconKind} size={13} />
                <span>{statusText}</span>
              </span>
            ) : isAlert ? (
              <span className="status-pill-alert">
                <LevelIcon kind={iconKind} size={14} />
                <span>{statusText}</span>
              </span>
            ) : (
              <span className="status-inline status-inline-warn">
                <span className={`status-dot status-dot-${room.level}`} aria-hidden="true" />
                <span>{statusText}</span>
              </span>
            )}
            <span className="room-active-duration">{durationText}</span>
          </div>
          <p className="room-active-reason">{displayReason}</p>
        </div>
      )}
    </motion.button>
  );
}
