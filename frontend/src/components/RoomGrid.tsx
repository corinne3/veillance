import { useEffect, useState, type RefObject } from 'react';
import { RoomCell } from './RoomCell';
import type { RoomState } from '../types';

interface RoomGridProps {
  rooms: RoomState[];
  demoRoom: string;
  demoIsLive: boolean;
  onSelectRoom: (room: RoomState) => void;
  cellRefs: RefObject<Array<HTMLButtonElement | null>>;
}

function getGridColumns(): number {
  if (typeof window === 'undefined') return 5;
  if (window.innerWidth < 441) return 1;
  if (window.innerWidth <= 780) return 2;
  if (window.innerWidth <= 1179) return 4;
  return 5;
}

export function RoomGrid({
  rooms,
  demoRoom,
  demoIsLive,
  onSelectRoom,
  cellRefs,
}: RoomGridProps) {
  const [cols, setCols] = useState<number>(getGridColumns);

  useEffect(() => {
    const onResize = () => setCols(getGridColumns());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleKeyDown = (idx: number, e: React.KeyboardEvent<HTMLButtonElement>) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = Math.min(rooms.length - 1, idx + 1);
    else if (e.key === 'ArrowLeft') nextIdx = Math.max(0, idx - 1);
    else if (e.key === 'ArrowDown') nextIdx = Math.min(rooms.length - 1, idx + cols);
    else if (e.key === 'ArrowUp') nextIdx = Math.max(0, idx - cols);
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = rooms.length - 1;

    if (nextIdx !== null && nextIdx !== idx) {
      e.preventDefault();
      cellRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <section
      className="room-grid"
      aria-label="Grille des 20 chambres"
      role="region"
    >
      {rooms.map((room, idx) => (
        <RoomCell
          key={room.room}
          room={room}
          isLiveRoom={demoIsLive && room.room === demoRoom}
          onSelect={onSelectRoom}
          buttonRef={(el) => {
            cellRefs.current[idx] = el;
          }}
          onKeyDown={(e) => handleKeyDown(idx, e)}
        />
      ))}
    </section>
  );
}
