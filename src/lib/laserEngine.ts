// USC-style direction-based laser scoring
// The player's "cursor" chases the chart laser position.
// Turning the knob in the correct direction moves the cursor toward the target.
// The cursor drifts away when idle or turning the wrong way.

import { LaserSegment } from './kshParser';

export interface LaserState {
  // Player cursor positions (what gets scored against the chart)
  cursorPositions: [number, number]; // 0-1
  // Raw knob input deltas accumulated since last process
  knobDeltas: [number, number];
  // Chart target positions (null = no laser active)
  targetPositions: [number | null, number | null];
  // Whether player is currently "on" the laser
  laserActive: [boolean, boolean];
  laserHit: [boolean, boolean];
  // Assistance: when the player first enters a laser, snap cursor toward target
  laserAssistActive: [boolean, boolean];
  // Scoring
  laserScores: [number, number];
  ticksHit: number;
  ticksTotal: number;
  // Track last known direction of chart laser for slam detection
  lastChartDirection: [number, number]; // -1, 0, or 1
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
    lastChartDirection: [0, 0],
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
        if (dt < 0.001) return b.value; // slam - snap to end
        const t = (time - a.time) / dt;
        return a.value + (b.value - a.value) * t;
      }
    }
  }
  return null;
}

// Get the direction the chart laser is moving at a given time
// Returns delta per second (positive = rightward, negative = leftward)
function getChartLaserDirection(
  lasers: LaserSegment[],
  side: number,
  time: number
): number {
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
        if (dt < 0.001) return 0; // slam point
        return (b.value - a.value) / dt;
      }
    }
  }
  return 0;
}

// How close cursor must be to target to count as "hit"
const LASER_HIT_WINDOW = 0.10;
const CURSOR_TRACK_SPEED = 8.0;
const CURSOR_DRIFT_SPEED = 3.0;
// Assist: only a small nudge on laser entry, not a free pass
const ASSIST_SNAP_FACTOR = 0.15;
const MIN_KNOB_DELTA = 0.002;
const STRAIGHT_LASER_THRESHOLD = 0.005; // direction/sec
// Grace period: how long (seconds) after correct input before cursor starts drifting
const IDLE_GRACE_PERIOD = 0.08;

export function processLaserTick(
  state: LaserState,
  lasers: LaserSegment[],
  time: number,
  dt: number,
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
    lastChartDirection: [...state.lastChartDirection] as [number, number],
    idleTime: [...state.idleTime] as [number, number],
  };

  for (let side = 0; side < 2; side++) {
    const target = getLaserValueAtTime(lasers, side, time);
    newState.targetPositions[side] = target;

    if (target === null) {
      newState.laserAssistActive[side] = false;
      newState.lastChartDirection[side] = 0;
      newState.idleTime[side] = 0;
      continue;
    }

    newState.laserActive[side] = true;
    newState.ticksTotal++;

    const chartDir = getChartLaserDirection(lasers, side, time);
    newState.lastChartDirection[side] = Math.sign(chartDir);

    // Assist snap: small nudge on first tick of new laser only
    if (!state.laserActive[side] && !newState.laserAssistActive[side]) {
      newState.laserAssistActive[side] = true;
      const diff = target - newState.cursorPositions[side];
      newState.cursorPositions[side] += diff * ASSIST_SNAP_FACTOR;
    }

    const knobDelta = knobDeltas[side];
    const hasInput = Math.abs(knobDelta) > MIN_KNOB_DELTA;
    const isStraight = Math.abs(chartDir) < STRAIGHT_LASER_THRESHOLD;
    const cursorPos = newState.cursorPositions[side];
    const distToTarget = Math.abs(cursorPos - target);

    let inputCorrect = false;

    if (isStraight) {
      // Straight laser: any knob input in any direction counts as "active"
      // But if idle, cursor drifts. Player must actively hold/nudge.
      if (hasInput) {
        inputCorrect = true;
        newState.idleTime[side] = 0;
      } else {
        // No input — accumulate idle time
        newState.idleTime[side] = (state.idleTime[side] || 0) + dt;
      }
    } else {
      // Moving laser: knob must turn in same direction as chart
      const chartSign = Math.sign(chartDir);
      const knobSign = Math.sign(knobDelta);
      
      if (hasInput && knobSign === chartSign) {
        inputCorrect = true;
        newState.idleTime[side] = 0;
      } else {
        newState.idleTime[side] = (state.idleTime[side] || 0) + dt;
      }
    }

    if (inputCorrect) {
      // Move cursor toward target
      const moveDir = Math.sign(target - cursorPos);
      const moveAmount = CURSOR_TRACK_SPEED * dt;
      if (distToTarget <= moveAmount) {
        newState.cursorPositions[side] = target;
      } else {
        newState.cursorPositions[side] = cursorPos + moveDir * moveAmount;
      }
    } else if (newState.idleTime[side] > IDLE_GRACE_PERIOD) {
      // Drift cursor away from target when idle past grace period
      const driftDir = Math.sign(cursorPos - target);
      const driftAmount = CURSOR_DRIFT_SPEED * dt;
      // If cursor is exactly on target, drift in a default direction (down)
      const actualDriftDir = driftDir === 0 ? -1 : driftDir;
      newState.cursorPositions[side] = Math.max(0, Math.min(1,
        cursorPos + actualDriftDir * driftAmount
      ));
    }

    // Clamp
    newState.cursorPositions[side] = Math.max(0, Math.min(1, newState.cursorPositions[side]));

    // Score: hit if cursor is close enough to target
    const finalDist = Math.abs(newState.cursorPositions[side] - target);
    if (finalDist <= LASER_HIT_WINDOW) {
      newState.laserHit[side] = true;
      newState.ticksHit++;
      newState.laserScores[side] += 1;
    }
  }

  return newState;
}

// Legacy compat - old API redirects to new tick-based API
export function processLaserInput(
  state: LaserState,
  lasers: LaserSegment[],
  time: number,
  knobPositions: [number, number]
): LaserState {
  // Convert absolute positions to deltas
  const deltas: [number, number] = [
    knobPositions[0] - state.cursorPositions[0],
    knobPositions[1] - state.cursorPositions[1],
  ];
  return processLaserTick(state, lasers, time, 1/60, deltas);
}
