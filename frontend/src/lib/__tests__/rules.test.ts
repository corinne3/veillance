import { describe, expect, it } from 'vitest';
import { evaluateFrames, generateScenarioFrames } from '../rules';

describe('evaluateFrames (moteur de règles pur)', () => {
  it('fall déclenche une alerte niveau 3 entre 4 s et 5 s, puis reste en niveau 3', () => {
    const frames = generateScenarioFrames('fall', '203');
    let firstLevel3Ts: number | null = null;

    for (let i = 1; i <= frames.length; i++) {
      const prefix = frames.slice(0, i);
      const res = evaluateFrames(prefix, { isNight: true });
      if (res.level === 3 && firstLevel3Ts === null) {
        firstLevel3Ts = prefix[prefix.length - 1].ts;
      }
    }

    expect(firstLevel3Ts).not.toBeNull();
    expect(firstLevel3Ts!).toBeGreaterThanOrEqual(4.0);
    expect(firstLevel3Ts!).toBeLessThanOrEqual(5.0);

    const finalEval = evaluateFrames(frames, { isNight: true });
    expect(finalEval.level).toBe(3);
    expect(finalEval.riskIndex).toBeGreaterThanOrEqual(85);
    expect(finalEval.reasons.join(' ')).toContain('Mouvement inhabituel');
    expect(finalEval.reasons.join(' ')).not.toMatch(/chute détectée/i);
  });

  it('bend, lie et normal ne déclenchent jamais de niveau 3', () => {
    for (const scenario of ['normal', 'bend', 'lie'] as const) {
      const frames = generateScenarioFrames(scenario, '203');
      for (let i = 1; i <= frames.length; i++) {
        const res = evaluateFrames(frames.slice(0, i), { isNight: true });
        expect(res.level).toBeLessThan(3);
      }
    }
    const normalFinal = evaluateFrames(generateScenarioFrames('normal', '203'), { isNight: true });
    expect(normalFinal.riskIndex).toBeLessThan(20);
  });

  it('bed_exit déclenche niveau 2 la nuit et niveau 1 le jour', () => {
    const frames = generateScenarioFrames('bed_exit', '203');
    const nightEval = evaluateFrames(frames, { isNight: true });
    const dayEval = evaluateFrames(frames, { isNight: false });

    expect(nightEval.level).toBe(2);
    expect(dayEval.level).toBe(1);
  });

  it('une trame isolée en position basse sans persistance ne déclenche aucune alerte', () => {
    const frames = generateScenarioFrames('normal', '203');
    frames[25] = { ...frames[25], height_m: 0.2, velocity_down_mps: 1.2 };
    const res = evaluateFrames(frames, { isNight: true });
    expect(res.level).toBe(0);
  });
});
