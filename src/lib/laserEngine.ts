// USC-faithful laser scoring engine
// Ported from Drewol/unnamed-sdvx-clone Main/src/Scoring.cpp m_UpdateLasers
//
// Key USC behaviors:
// 1. Direction-aware clamping: input in the correct direction is clamped
//    so the cursor can never overshoot the target position.
// 2. Assist timer: when > 0, cursor auto-snaps to target. Recharged when
//    input direction matches and cursor is within leniency. Drained when
//    turning the wrong direction.
// 3. Straight sections auto-lock the cursor to target.
// 4. Hit = |cursor - target| < laserDistanceLeniency (≈0.286).
// 5. Slams require directional input within a hit window — NOT auto-tracked.

import { LaserSegment, LaserPoint } from './kshParser';

/**
 * Shared slam classifier — single source of truth for renderer, scoring, camera.
 * USC treats a segment as a slam when its duration is ≤ ~1/32 beat AND value changes.
 */
export function isSlamSegment(a: LaserPoint, b: LaserPoint, bpm: number = 120): boolean {
  if (Math.abs(b.value - a.value) < 0.001) return false;
  const slamMs = (60000 / Math.max(1, bpm)) / 8;
  return (b.time - a.time) <= slamMs + 0.5;
}

/** Check if time falls within a slam sub-segment for the given side. */
function isInSlam(lasers: LaserSegment[], side: number, time: number): { inSlam: boolean; dir: number; endValue: number; segmentStart: number } {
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
        if (dt <= 20 && Math.abs(b.value - a.value) > 0.001) {
          return { inSlam: true, dir: Math.sign(b.value - a.value), endValue: b.value, segmentStart: a.time };
        }
        return { inSlam: false, dir: 0, endValue: 0, segmentStart: -1 };
      }
    }
  }
  return { inSlam: false, dir: 0, endValue: 0, segmentStart: -1 };
}

export interface LaserState {
  cursorPositions: [number, number];
  knobDeltas: [number, number];
  targetPositions: [number | null, number | null];
  laserActive: [boolean, boolean];
  laserHit: [boolean, boolean];
  autoLaserTime: [number, number];
  laserScores: [number, number];
  ticksHit: number;
  ticksTotal: number;
  lastInputDir: [number, number];
  lastInputAge: [number, number];
  lastLaserDir: [number, number];
  /** Track slam state per side: pending slam that needs directional input. */
  slamState: [SlamState | null, SlamState | null];
  /**
   * Chart time of a slam that counted as hit this frame (USC OnLaserSlamHit), or null.
   * Stays set for every frame the slam is still a hit so the sample player can dedupe.
   */
  slamHitSegment: [number | null, number | null];
}

interface SlamState {
  dir: number;       // +1 or -1
  startTime: number; // sample time when this slam state was opened
  endValue: number;  // target value after slam
  hit: boolean;      // whether player has provided correct input
  segmentStart: number; // chart time of the slam's first point
}

export function createLaserState(): LaserState {
  return {
    cursorPositions: [0.5, 0.5],
    knobDeltas: [0, 0],
    targetPositions: [null, null],
    laserActive: [false, false],
    laserHit: [false, false],
    autoLaserTime: [0, 0],
    laserScores: [0, 0],
    ticksHit: 0,
    ticksTotal: 0,
    lastInputDir: [0, 0],
    lastInputAge: [Infinity, Infinity],
    lastLaserDir: [0, 0],
    slamState: [null, null],
    slamHitSegment: [null, null],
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
        if (dt <= 16) return b.value;
        const t = (time - a.time) / dt;
        return a.value + (b.value - a.value) * t;
      }
    }
  }
  return null;
}

// Get laser direction at a given time
function getLaserDirectionAtTime(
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
        return Math.sign(b.value - a.value);
      }
    }
  }
  return 0;
}

// Check if this is the root (first segment) of a laser chain
function isLaserRoot(
  lasers: LaserSegment[],
  side: number,
  time: number
): boolean {
  for (const laser of lasers) {
    if (laser.side !== side) continue;
    if (laser.points.length < 2) continue;
    const first = laser.points[0];
    const last = laser.points[laser.points.length - 1];
    if (time >= first.time && time <= last.time) {
      return Math.abs(time - first.time) < 10;
    }
  }
  return false;
}

// ── USC-matching constants ──
const LASER_DISTANCE_LENIENCY = 1.0 / 3.5; // ≈ 0.286
const ASSIST_LEVEL = 1.05;
const ASSIST_TIME = ASSIST_LEVEL * 0.1; // ≈ 0.105 seconds
const ASSIST_PUNISH = 1.7;
const ASSIST_CHANGE_EXPONENT = 1.5;
const ASSIST_CHANGE_PERIOD = 100; // ms

// USC slam hit window: ±67ms (half of good hit window)
const SLAM_HIT_WINDOW = 67; // ms

// Get time until next direction change (for punish multiplier)
function getTimeToDirectionChange(
  lasers: LaserSegment[],
  side: number,
  time: number,
  period: number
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
        const currentDir = Math.sign(b.value - a.value);
        for (let j = i + 1; j < laser.points.length - 1; j++) {
          const c = laser.points[j];
          const d = laser.points[j + 1];
          const nextDir = Math.sign(d.value - c.value);
          if (nextDir !== 0 && nextDir !== currentDir) {
            const changeTime = c.time - time;
            if (changeTime <= period) return changeTime;
            return -1;
          }
          if (c.time - time > period) return -1;
        }
        return -1;
      }
    }
  }
  return -1;
}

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
    autoLaserTime: [...state.autoLaserTime] as [number, number],
    laserScores: [...state.laserScores] as [number, number],
    ticksHit: state.ticksHit,
    ticksTotal: state.ticksTotal,
    lastInputDir: [...(state.lastInputDir ?? [0, 0])] as [number, number],
    lastInputAge: [...(state.lastInputAge ?? [Infinity, Infinity])] as [number, number],
    lastLaserDir: [...(state.lastLaserDir ?? [0, 0])] as [number, number],
    slamState: [...(state.slamState ?? [null, null])] as [SlamState | null, SlamState | null],
    slamHitSegment: [null, null],
  };

  for (let side = 0; side < 2; side++) {
    const target = getLaserValueAtTime(lasers, side, time);
    newState.targetPositions[side] = target;

    if (target === null) {
      newState.laserActive[side] = false;
      // Clear any pending slam when laser ends
      newState.slamState[side] = null;
      continue;
    }

    newState.laserActive[side] = true;
    newState.ticksTotal++;

    const input = knobDeltas[side];
    const inputDir = Math.sign(input);

    // Track input direction
    if (inputDir !== 0) {
      newState.lastInputDir[side] = inputDir;
      newState.lastInputAge[side] = 0;
    } else {
      newState.lastInputAge[side] = (state.lastInputAge?.[side] ?? Infinity) + dt;
    }

    // ── Slam detection and handling ──
    const slamInfo = isInSlam(lasers, side, time);
    const prevSlam = state.slamState?.[side] ?? null;

    if (slamInfo.inSlam) {
      // We're currently inside a slam segment
      if (!prevSlam || prevSlam.startTime !== time) {
        // New slam detected — check if player already has input buffered
        const alreadyHit = inputDir === slamInfo.dir;
        newState.slamState[side] = {
          dir: slamInfo.dir,
          startTime: time,
          endValue: slamInfo.endValue,
          hit: alreadyHit,
          segmentStart: slamInfo.segmentStart,
        };
        if (alreadyHit) {
          // Slam hit — snap cursor to end, grant assist
          newState.cursorPositions[side] = slamInfo.endValue;
          newState.autoLaserTime[side] = ASSIST_TIME;
        }
      } else if (prevSlam && !prevSlam.hit) {
        // Check if player has provided correct input during slam window
        if (inputDir === prevSlam.dir) {
          newState.slamState[side] = { ...prevSlam, hit: true };
          newState.cursorPositions[side] = prevSlam.endValue;
          newState.autoLaserTime[side] = ASSIST_TIME;
        }
      }
      // During a slam, the hit state depends on whether the slam was hit
      const currentSlamState = newState.slamState[side];
      if (currentSlamState?.hit) {
        newState.laserHit[side] = true;
        newState.ticksHit++;
        newState.laserScores[side] += 1;
        newState.slamHitSegment[side] = currentSlamState.segmentStart;
      }
      continue; // Skip normal movement during slam
    }

    // Check if we just exited a slam — handle the transition
    if (prevSlam) {
      if (prevSlam.hit) {
        // Slam was hit — cursor is at end position, assist is charged
        newState.cursorPositions[side] = target;
        newState.autoLaserTime[side] = ASSIST_TIME;
      } else {
        // Check if slam can still be hit (within window after slam)
        // USC checks for early slam input within slam hit window
        if (inputDir === prevSlam.dir && (time - prevSlam.startTime) <= SLAM_HIT_WINDOW) {
          newState.cursorPositions[side] = target;
          newState.autoLaserTime[side] = ASSIST_TIME;
          newState.slamHitSegment[side] = prevSlam.segmentStart;
        }
        // else: slam missed, cursor stays where it was
      }
      newState.slamState[side] = null;
    }

    // On first entry of a new laser chain, snap cursor to start position
    if (!state.laserActive[side] && !prevSlam) {
      newState.cursorPositions[side] = target;
      newState.autoLaserTime[side] = ASSIST_TIME;
    }

    const positionDelta = target - newState.cursorPositions[side];
    const moveDir = Math.sign(positionDelta);
    const laserDir = getLaserDirectionAtTime(lasers, side, time);

    if (laserDir !== 0) newState.lastLaserDir[side] = laserDir;

    // ── USC laser movement logic (Scoring.cpp lines 1601-1662) ──

    // Always snap to target on straight sections at root
    if (laserDir === 0 && isLaserRoot(lasers, side, time)) {
      newState.cursorPositions[side] = target;
      newState.autoLaserTime[side] = ASSIST_TIME;
    }
    // Lock lasers on straight parts when close enough
    else if (laserDir === 0 && Math.abs(positionDelta) < LASER_DISTANCE_LENIENCY) {
      newState.cursorPositions[side] = target;
      newState.autoLaserTime[side] = ASSIST_TIME;
    }
    // Direction-aware input clamping (the key USC behavior)
    else if (inputDir !== 0) {
      if (laserDir < 0 && positionDelta < 0) {
        newState.cursorPositions[side] = Math.max(
          newState.cursorPositions[side] + input,
          target
        );
      } else if (laserDir > 0 && positionDelta > 0) {
        newState.cursorPositions[side] = Math.min(
          newState.cursorPositions[side] + input,
          target
        );
      } else if (
        (laserDir < 0 && positionDelta > 0) ||
        (laserDir > 0 && positionDelta < 0)
      ) {
        newState.cursorPositions[side] = newState.cursorPositions[side] + input;
      } else if (laserDir === 0) {
        if (positionDelta > 0) {
          newState.cursorPositions[side] = Math.min(
            newState.cursorPositions[side] + input,
            target
          );
        }
        if (positionDelta < 0) {
          newState.cursorPositions[side] = Math.max(
            newState.cursorPositions[side] + input,
            target
          );
        }
      }

      // ── Assist timer management (matches USC exactly) ──
      let punishMult = 1.0;
      const dirChangeTime = getTimeToDirectionChange(lasers, side, time, ASSIST_CHANGE_PERIOD);
      if (dirChangeTime > -1) {
        punishMult = Math.min(1.0, Math.max(0.0, dirChangeTime / ASSIST_CHANGE_PERIOD));
        punishMult = Math.pow(punishMult, ASSIST_CHANGE_EXPONENT);
      }

      // Correct direction and within leniency → recharge assist
      if (inputDir === moveDir && Math.abs(positionDelta) < LASER_DISTANCE_LENIENCY) {
        newState.autoLaserTime[side] = ASSIST_TIME;
      }
      // Wrong direction → drain assist
      if (inputDir !== 0 && inputDir !== laserDir) {
        newState.autoLaserTime[side] -= dt * ASSIST_PUNISH * punishMult;
      }
    }
    // USC: no else clause for "no input" — assist just decays naturally via the
    // -= dt at the bottom. No grace window. This matches USC exactly.

    // ── Auto-tracking: when assist timer > 0, snap to target ──
    if (newState.autoLaserTime[side] > 0) {
      newState.cursorPositions[side] = target;
    }

    // Clamp to 0-1
    newState.cursorPositions[side] = Math.max(0, Math.min(1, newState.cursorPositions[side]));

    // Decay assist timer
    newState.autoLaserTime[side] -= dt;

    // ── Score: hit if cursor is within distance leniency of target ──
    const dist = Math.abs(newState.cursorPositions[side] - target);
    if (dist < LASER_DISTANCE_LENIENCY) {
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
