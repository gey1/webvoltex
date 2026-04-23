// USC-faithful laser scoring engine
// Ported from Drewol/unnamed-sdvx-clone Main/src/Scoring.cpp m_UpdateLasers
//
// Key USC behaviors:
// 1. Direction-aware clamping: input in the correct direction is clamped
//    so the cursor can never overshoot the target position. This makes
//    sensitivity irrelevant for tracking — any speed works for slow sweeps,
//    and fast sweeps only need correct direction.
// 2. Assist timer: when > 0, cursor auto-snaps to target. Recharged when
//    input direction matches and cursor is within leniency. Drained when
//    turning the wrong direction.
// 3. Straight sections auto-lock the cursor to target.
// 4. Hit = |cursor - target| < laserDistanceLeniency (≈0.286).

import { LaserSegment, LaserPoint } from './kshParser';

/**
 * Shared slam classifier — single source of truth for renderer, scoring, camera.
 * USC treats a segment as a slam when its duration is ≤ ~1/32 beat (≈15ms at 120 BPM)
 * AND the value actually changes. Parser already collapses adjacent-tick slams to
 * equal time, so the dt threshold catches both that case and tight cross-BPM cases.
 */
export function isSlamSegment(a: LaserPoint, b: LaserPoint): boolean {
  if (Math.abs(b.value - a.value) < 0.001) return false;
  return (b.time - a.time) <= 16;
}

export interface LaserState {
  // Player cursor positions (0-1), driven by input + assist
  cursorPositions: [number, number];
  knobDeltas: [number, number];
  // Chart target positions (null = no laser active)
  targetPositions: [number | null, number | null];
  // Whether a laser segment is active for each side
  laserActive: [boolean, boolean];
  // Whether cursor is within hit window of target
  laserHit: [boolean, boolean];
  // Assist timer per side (seconds) — when > 0, cursor auto-tracks
  autoLaserTime: [number, number];
  laserScores: [number, number];
  ticksHit: number;
  ticksTotal: number;
  // Last non-zero input direction per side and how long ago (seconds).
  // Used as a grace window so slow sweeps with input gaps still recharge assist.
  lastInputDir: [number, number];
  lastInputAge: [number, number];
  // Last laser direction per side, used to detect direction change.
  lastLaserDir: [number, number];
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
        // Slam: any segment whose duration is <= ~1/32 beat at 120 BPM (~15ms)
        // is treated as instant — target jumps to end immediately so camera roll
        // can react sharply. Without this, slams lerp gradually over their dt.
        if (dt < 16) return b.value;
        const t = (time - a.time) / dt;
        return a.value + (b.value - a.value) * t;
      }
    }
  }
  return null;
}

// Get laser direction at a given time: -1 (moving left), 0 (straight), +1 (moving right)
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

// Check if this is the root (first segment) of a laser chain for the given side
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
      // Within a threshold of the first point = root
      return Math.abs(time - first.time) < 10; // 10ms tolerance
    }
  }
  return false;
}

// ── USC-matching constants ──
const LASER_DISTANCE_LENIENCY = 1.0 / 3.5; // ≈ 0.286
// Assist constants (from USC Scoring.cpp Reset)
const ASSIST_LEVEL = 1.05;    // assistLevel
const ASSIST_TIME = ASSIST_LEVEL * 0.1; // ≈ 0.105 seconds
const ASSIST_PUNISH = 1.7;
const ASSIST_CHANGE_EXPONENT = 1.5;
const ASSIST_CHANGE_PERIOD = 100; // ms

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

    // Find current segment
    for (let i = 0; i < laser.points.length - 1; i++) {
      const a = laser.points[i];
      const b = laser.points[i + 1];
      if (time >= a.time && time <= b.time) {
        const currentDir = Math.sign(b.value - a.value);
        // Look ahead for direction change within period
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
  };

  // Grace window for treating recent correct input as still active (slow sweeps).
  // Does NOT move the cursor — only used to recharge assist so combo doesn't drop
  // during input gaps. Doing nothing still drains assist normally.
  const INPUT_GRACE_S = 0.08; // 80ms

  for (let side = 0; side < 2; side++) {
    const target = getLaserValueAtTime(lasers, side, time);
    newState.targetPositions[side] = target;

    if (target === null) {
      // No laser active — don't update cursor, keep assist timer decaying
      newState.laserActive[side] = false;
      continue;
    }

    newState.laserActive[side] = true;
    newState.ticksTotal++;

    // On first entry of a new laser segment, snap cursor to start position
    if (!state.laserActive[side]) {
      newState.cursorPositions[side] = target;
      newState.autoLaserTime[side] = ASSIST_TIME;
    }

    const positionDelta = target - newState.cursorPositions[side];
    const moveDir = Math.sign(positionDelta);
    const laserDir = getLaserDirectionAtTime(lasers, side, time);
    const input = knobDeltas[side];
    const inputDir = Math.sign(input);

    // Track recent input direction for slow-sweep grace.
    if (inputDir !== 0) {
      newState.lastInputDir[side] = inputDir;
      newState.lastInputAge[side] = 0;
    } else {
      newState.lastInputAge[side] = (state.lastInputAge?.[side] ?? Infinity) + dt;
    }
    const recentInputDir =
      newState.lastInputAge[side] <= INPUT_GRACE_S ? newState.lastInputDir[side] : 0;

    // Detect laser direction reversal: grant a fresh assist window if the player
    // is already pushing in the new direction (or has done so in the last 80ms).
    // Doesn't trivialize zigzags — wrong/no input still drains assist as usual.
    const prevLaserDir = state.lastLaserDir?.[side] ?? 0;
    if (laserDir !== 0 && prevLaserDir !== 0 && laserDir !== prevLaserDir) {
      if (recentInputDir === laserDir) {
        newState.autoLaserTime[side] = ASSIST_TIME;
      }
    }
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
        // Laser moving left, cursor behind (needs to go left)
        // Clamp: can't go past target
        newState.cursorPositions[side] = Math.max(
          newState.cursorPositions[side] + input,
          target
        );
      } else if (laserDir > 0 && positionDelta > 0) {
        // Laser moving right, cursor behind (needs to go right)
        // Clamp: can't go past target
        newState.cursorPositions[side] = Math.min(
          newState.cursorPositions[side] + input,
          target
        );
      } else if (
        (laserDir < 0 && positionDelta > 0) ||
        (laserDir > 0 && positionDelta < 0)
      ) {
        // Cursor is ahead of target (wrong side) — free movement
        newState.cursorPositions[side] = newState.cursorPositions[side] + input;
      } else if (laserDir === 0) {
        // Straight section but outside leniency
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

      // ── Assist timer management ──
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
    // ── Slow-sweep grace: no input THIS frame, but recent input was correct
    // direction AND cursor is within leniency → keep assist topped up so combo
    // doesn't break during input gaps. Cursor is NOT moved by this — if the
    // player truly does nothing, assist still decays once recent input expires.
    else if (
      recentInputDir !== 0 &&
      recentInputDir === moveDir &&
      Math.abs(positionDelta) < LASER_DISTANCE_LENIENCY
    ) {
      newState.autoLaserTime[side] = ASSIST_TIME;
    }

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
