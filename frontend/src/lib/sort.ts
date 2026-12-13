import type { RoomState } from '../types';

export type SortMode = 'priority' | 'number';

export function sortRooms(rooms: RoomState[], mode: SortMode): RoomState[] {
  const copy = [...rooms];
  if (mode === 'number') {
    return copy.sort((a, b) => a.room.localeCompare(b.room, 'fr', { numeric: true }));
  }

  // Tri par pourcentage décroissant (capteur hors ligne = -1 en fin de liste)
  return copy.sort((a, b) => {
    const pctA = a.risk_index === null ? -1 : a.risk_index;
    const pctB = b.risk_index === null ? -1 : b.risk_index;
    if (pctB !== pctA) return pctB - pctA;

    if (b.level !== a.level) return b.level - a.level;

    return a.room.localeCompare(b.room, 'fr', { numeric: true });
  });
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hours} h ${remMins}` : `${hours} h`;
}
