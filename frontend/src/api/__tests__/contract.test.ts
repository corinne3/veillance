import { describe, expect, it } from 'vitest';
import { normalizeRoom } from '../contract';

describe('normalizeRoom (contrat backend)', () => {
  it('accepte bed_id et risk_score 0..1 envoyés par un back Python', () => {
    const room = normalizeRoom({
      bed_id: '203',
      risk_score: 0.78,
      level: 2,
      reasons: ['Mouvement inhabituel'],
    });
    expect(room.room).toBe('203');
    expect(room.risk_index).toBe(78);
    expect(room.level).toBe(2);
    expect(room.device_state).toBe('prevenue');
  });

  it('retourne risk_index null quand le capteur est hors ligne', () => {
    const room = normalizeRoom({
      room: '208',
      sensor: 'offline',
    });
    expect(room.risk_index).toBeNull();
    expect(room.label).toBe('Capteur hors ligne');
  });
});
