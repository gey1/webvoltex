import { describe, expect, it } from 'vitest';
import {
  beamAlpha, cursorAlpha, egLaserBodyAlpha, laserPhase, lifeRate, ratingScale,
} from '@/lib/egEffects';

describe('exceed gear effect timings', () => {
  it('holds a BT beam for 4 frames then fades over 4 frames', () => {
    const hold = (4 / 60) * 1000;
    const fade = hold;
    expect(beamAlpha(16, hold, fade)).toBe(1);
    expect(beamAlpha(hold - 1, hold, fade)).toBe(1);
    expect(beamAlpha(hold + fade / 2, hold, fade)).toBeCloseTo(0.5, 5);
    expect(beamAlpha(hold + fade + 1, hold, fade)).toBe(0);
  });

  it('keeps an FX beam shorter than a BT beam', () => {
    const bt = (4 / 60) * 1000;
    const fx = (3 / 60) * 1000;
    expect(beamAlpha(fx + 1, fx, fx)).toBeLessThan(1);
    expect(beamAlpha(fx + 1, bt, bt)).toBe(1);
  });

  it('shrinks the rating mark from 1.4 to 1', () => {
    expect(ratingScale(0, 300)).toBeCloseTo(1.4, 5);
    expect(ratingScale(300, 300)).toBeCloseTo(1, 5);
    expect(lifeRate(0, 300)).toBe(1);
    expect(lifeRate(300, 300)).toBe(0);
  });

  it('pulses a held laser and strobes a missed one', () => {
    const held = [0, 25, 50, 75, 100].map((t) => egLaserBodyAlpha('held', t));
    expect(Math.max(...held)).toBeGreaterThan(Math.min(...held));
    expect(egLaserBodyAlpha('held', 0)).toBeGreaterThan(egLaserBodyAlpha('miss', 0));
    expect(egLaserBodyAlpha('miss', 0)).not.toBe(egLaserBodyAlpha('miss', 25));
    expect(egLaserBodyAlpha('upcoming', 0)).toBeGreaterThan(egLaserBodyAlpha('miss', 25));
  });

  it('fades the cursor only after half a second off the laser', () => {
    expect(cursorAlpha(0, false, false, 0)).toBe(1);
    expect(cursorAlpha(400, false, false, 0)).toBe(1);
    expect(cursorAlpha(1000, false, false, 0)).toBe(0);
    expect(laserPhase(0, 100, 500, true)).toBe('upcoming');
    expect(laserPhase(200, 100, 500, true)).toBe('held');
    expect(laserPhase(200, 100, 500, false)).toBe('miss');
  });
});
