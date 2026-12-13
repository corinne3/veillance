import { describe, expect, it } from 'vitest';
import { createInitialRooms } from '../../data/mockRooms';
import { sortRooms } from '../sort';

describe('sortRooms', () => {
  it('trie strictement par pourcentage décroissant et place capteur hors ligne à la fin', () => {
    const rooms = createInitialRooms();
    const sorted = sortRooms(rooms, 'priority');

    expect(sorted[0].room).toBe('214'); // 92 %
    expect(sorted[1].room).toBe('205'); // 64 %
    expect(sorted[2].room).toBe('211'); // 42 %
    expect(sorted[sorted.length - 1].room).toBe('208'); // capteur hors ligne (null)

    for (let i = 0; i < sorted.length - 2; i++) {
      expect(sorted[i].risk_index ?? -1).toBeGreaterThanOrEqual(
        sorted[i + 1].risk_index ?? -1
      );
    }
  });

  it('trie par numéro croissant en mode number', () => {
    const rooms = createInitialRooms();
    const sorted = sortRooms(rooms, 'number');
    expect(sorted[0].room).toBe('201');
    expect(sorted[19].room).toBe('220');
  });
});
