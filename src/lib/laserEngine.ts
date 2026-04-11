// USC-style position-based laser scoring
// The knob directly controls cursor position. Scoring is based on
// distance between cursor and chart target position.
// laserDistanceLeniency ≈ 0.286 (1/3.5) of the full 0-1 range.

import { LaserSegment } from './kshParser';

export interface LaserState {
  // Player cursor positions directly driven by knob input (0-1)
  cursorPositions: [number, number];
  knobDeltas: [number, number];
  // Chart target positions (null = no laser active)
  targetPositions: [number | null, number | null];
  // Whether a laser segment is active for each side
  laserActive: [boolean, boolean];
  // Whether cursor is within hit window of target
  laserHit: [boolean, boolean];
  // On laser entry, assist snaps cursor toward target
  laserAssistActive: [boolean, boolean];
  laserScores: [number, number];
  ticksHit: number;
  ticksTotal: number;
}

export function createLaserState(): LaserState {
  return {
    cursorPositions: [0.5, 0.5],
    knobDeltas: [0, 0],
    targetPositions: [null, null],
    laserActive: [false, false],
    laserHit: [false, false],
    laserAssistActive: [false, false],
    laserScores: [0, 0],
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

    for (let i = 0; i < laser.points.length - 1; i++) {
      const a = laser.points[i];
      const b = laser.points[i + 1];
      if (time >= a.time && time <= b.time) {
        const dt = b.time - a.time;
        if (dt < 0.001) return b.value; // slam — snap to end
        const t = (time - a.time) / dt;
        return a.value + (b.value - a.value) * t;
      }
    }
  }
  return null;
}

// ── USC-matching constants ──
// Distance leniency: cursor within this range of target = hit (~28.6% of lane)
const LASER_DISTANCE_LENIENCY = 1.0 / 3.5; // ≈ 0.286
// How much the assist pulls cursor toward target on laser entry (0-1)
const LASER_ASSIST_AMOUNT = 0.4;
// How fast the assist interpolates cursor toward target each tick (lerp factor)
const LASER_ASSIST_LERP = 0.12;

export function processLaserTick(
  state: LaserState,
  lasers: LaserSegment[],
  time: number,
  _dt: number,
  knobDeltas: [number, number]
): LaserState {
  const newState: LaserState = {
    cursorPositions: [...state.cursorPositions] as [number, number],
    knobDeltas: [0, 0],
    targetPositions: [null, null],
    laserActive: [false, false],
    laserHit: [false, false],
    laserAssistActive: [...state.laserAssistActive] as [boolean, boolean],
    laserScores: [...state.laserScores] as [number, number],
    ticksHit: state.ticksHit,
    ticksTotal: state.ticksTotal,
  };

  for (let side = 0; side < 2; side++) {
    const target = getLaserValueAtTime(lasers, side, time);
    newState.targetPositions[side] = target;

    if (target === null) {
      // No laser — reset assist for next entry
      newState.laserAssistActive[side] = false;
      continue;
    }

    newState.laserActive[side] = true;
    newState.ticksTotal++;

    // ── Laser entry assist ──
    // On the first tick of a new laser segment, snap cursor toward the target
    if (!state.laserActive[side]) {
      if (!newState.laserAssistActive[side]) {
        // First-time entry: big snap
        newState.laserAssistActive[side] = true;
        const diff = target - newState.cursorPositions[side];
        newState.cursorPositions[side] += diff * LASER_ASSIST_AMOUNT;
      }
    } else {
      // Ongoing assist: gently lerp cursor toward target (like USC's interpolation)
      const diff = target - newState.cursorPositions[side];
      newState.cursorPositions[side] += diff * LASER_ASSIST_LERP;
    }

    // ── Apply knob input directly to cursor position ──
    // The knob delta directly moves the cursor (position-based control)
    newState.cursorPositions[side] += knobDeltas[side];

    // Clamp to 0-1
    newState.cursorPositions[side] = Math.max(0, Math.min(1, newState.cursorPositions[side]));

    // ── Score: hit if cursor is within distance leniency of target ──
    const dist = Math.abs(newState.cursorPositions[side] - target);
    if (dist <= LASER_DISTANCE_LENIENCY) {
      newState.laserHit[side] = true;
      newState.ticksHit++;
      newState.laserScores[side] += 1;
    }
  }

  return newState;
}

// Legacy compat
export function processLaserInput(
  state: LaserState,
  lasers: LaserSegment[],
  time: number,
  knobPositions: [number, number]
): LaserState {
  const deltas: [number, number] = [
    knobPositions[0] - state.cursorPositions[0],
    knobPositions[1] - state.cursorPositions[1],
  ];
  return processLaserTick(state, lasers, time, 1 / 60, deltas);
}
