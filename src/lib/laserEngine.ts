// Laser/knob scoring for SDVX-style gameplay

import { LaserSegment, LaserPoint } from './kshParser';

export interface LaserState {
  knobPositions: [number, number]; // Current knob positions 0-1
  laserScores: [number, number]; // Accumulated laser score per side
  laserActive: [boolean, boolean]; // Whether laser is currently active
  laserHit: [boolean, boolean]; // Whether player is tracking the laser
  ticksHit: number;
  ticksTotal: number;
}

export function createLaserState(): LaserState {
  return {
    knobPositions: [0.5, 0.5],
    laserScores: [0, 0],
    laserActive: [false, false],
    laserHit: [false, false],
    ticksHit: 0,
    ticksTotal: 0,
  };
}

// Find the expected laser position at a given time for a given side
export function getLaserValueAtTime(
  lasers: LaserSegment[],
  side: number,
  time: number
): number | null {
  for (const laser of lasers) {
    if (laser.side !== side) continue;
    if (laser.points.length < 2) continue;

    const first = laser.points[0];
    const last = laser.points[laser.points.length - 1];
    if (time < first.time || time > last.time) continue;

    // Find the two points we're between
    for (let i = 0; i < laser.points.length - 1; i++) {
      const a = laser.points[i];
      const b = laser.points[i + 1];
      if (time >= a.time && time <= b.time) {
        const t = (time - a.time) / (b.time - a.time);
        return a.value + (b.value - a.value) * t;
      }
    }
  }
  return null;
}

// Check if the player's knob position matches the laser
const LASER_TOLERANCE = 0.15; // How close the knob needs to be

export function processLaserInput(
  state: LaserState,
  lasers: LaserSegment[],
  time: number,
  knobPositions: [number, number]
): LaserState {
  const newState = { ...state, knobPositions: [...knobPositions] as [number, number] };
  newState.laserActive = [false, false];
  newState.laserHit = [false, false];

  for (let side = 0; side < 2; side++) {
    const expected = getLaserValueAtTime(lasers, side, time);
    if (expected !== null) {
      newState.laserActive[side] = true;
      newState.ticksTotal++;
      
      const diff = Math.abs(knobPositions[side] - expected);
      if (diff <= LASER_TOLERANCE) {
        newState.laserHit[side] = true;
        newState.ticksHit++;
        newState.laserScores[side] += 1;
      }
    }
  }

  return newState;
}
