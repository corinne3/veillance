import { useMemo, useRef, useState } from 'react';
import { DetailPanel } from '../components/DetailPanel';
import { RoomGrid } from '../components/RoomGrid';
import { TopBanner } from '../components/TopBanner';
import { useRoomStore } from '../lib/roomStore';
import { sortRooms, type SortMode } from '../lib/sort';
import type { RoomState } from '../types';
import '../styles/dashboard.css';

export function NurseDashboardView() {
  const {
    rooms,
    events,
    demoRoom,
    demoIsLive,
    connectionLost,
    confirmAlert,
    dismissAlert,
    markVisited,
  } = useRoomStore();

  const [sortMode, setSortMode] = useState<SortMode>('priority');
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [politeMsg, setPoliteMsg] = useState<string>('');
  const cellRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const lastFocusedRoomRef = useRef<string | null>(null);

  const sortedRooms = useMemo(() => sortRooms(rooms, sortMode), [rooms, sortMode]);

  const urgentCount = useMemo(
    () => rooms.filter((r) => r.level >= 2 && !r.confirmed).length,
    [rooms]
  );
  const offlineRooms = useMemo(
    () => rooms.filter((r) => r.sensor !== 'online'),
    [rooms]
  );
  const callCount = useMemo(
    () => rooms.filter((r) => r.patient_call && !r.confirmed).length,
    [rooms]
  );

  const assertiveSummary = useMemo(() => {
    const level3 = rooms.filter((r) => r.level === 3 && !r.confirmed);
    const parts: string[] = [];
    if (level3.length > 0) {
      parts.push(`Alerte niveau 3 en chambre ${level3.map((r) => r.room).join(', ')}`);
    }
    if (offlineRooms.length > 0) {
      parts.push(`Capteur hors ligne en chambre ${offlineRooms.map((r) => r.room).join(', ')}`);
    }
    return parts.join('. ');
  }, [rooms, offlineRooms]);

  const selectedRoom = useMemo(
    () => rooms.find((r) => r.room === selectedRoomId) ?? null,
    [rooms, selectedRoomId]
  );

  const handleOpenRoom = (room: RoomState) => {
    lastFocusedRoomRef.current = room.room;
    setSelectedRoomId(room.room);
  };

  const handleCloseDetail = () => {
    const roomToFocus = lastFocusedRoomRef.current;
    setSelectedRoomId(null);
    if (roomToFocus) {
      const idx = sortedRooms.findIndex((r) => r.room === roomToFocus);
      if (idx >= 0) {
        window.setTimeout(() => cellRefs.current[idx]?.focus(), 0);
      }
    }
  };

  const handleOpenOfflineRoom = () => {
    const target = offlineRooms[0];
    if (!target) return;
    const idx = sortedRooms.findIndex((r) => r.room === target.room);
    if (idx >= 0) {
      cellRefs.current[idx]?.focus();
    }
    handleOpenRoom(target);
  };

  return (
    <div className="dash-page">
      {connectionLost && (
        <div className="ws-drop-banner" role="alert">
          Connexion serveur perdue — affichage du dernier état connu
        </div>
      )}

      <TopBanner
        sortMode={sortMode}
        onSortChange={setSortMode}
        urgentCount={urgentCount}
        offlineCount={offlineRooms.length}
        callCount={callCount}
        onOpenOfflineRoom={handleOpenOfflineRoom}
      />

      <div className="sr-only" aria-live="assertive">
        {assertiveSummary}
      </div>
      <div className="sr-only" aria-live="polite">
        {politeMsg}
      </div>

      <main className="dash-container">
        <RoomGrid
          rooms={sortedRooms}
          demoRoom={demoRoom}
          demoIsLive={demoIsLive}
          onSelectRoom={handleOpenRoom}
          cellRefs={cellRefs}
        />
      </main>

      <DetailPanel
        room={selectedRoom}
        events={events}
        onClose={handleCloseDetail}
        onConfirm={(roomNum) => {
          confirmAlert(roomNum);
          setPoliteMsg(`Alerte chambre ${roomNum} confirmée par un soignant.`);
        }}
        onDismiss={(roomNum) => {
          dismissAlert(roomNum);
          setPoliteMsg(`Alerte chambre ${roomNum} écartée.`);
        }}
        onMarkVisited={(roomNum) => {
          markVisited(roomNum);
          setPoliteMsg(`Chambre ${roomNum} marquée comme vue.`);
        }}
      />
    </div>
  );
}
