// USC Camera Controller - parses and interpolates camera parameters from charts
// Ported from Drewol/unnamed-sdvx-clone Camera.cpp

export interface CameraEvent {
  time: number;
  type: 'zoom_top' | 'zoom_bottom' | 'tilt' | 'rotation_speed';
  value: number;
  duration: number; // 0 = instant, >0 = interpolate over this duration
}

export interface CameraState {
  zoomTop: number;
  zoomBottom: number;
  tilt: number; // tilt mode: 0=zero, 1=normal, 2=bigger, 3=biggest
  rotation: number;
}

const ZOOM_POW = 1.65;
const MAX_ROLL_ANGLE = 10 / 360;
const PITCH_UNIT = 180 / 12;

// Parse camera events from KSH chart lines
export function parseCameraEvents(lines: string[]): CameraEvent[] {
  const events: CameraEvent[] = [];
  let currentTime = 0;
  let currentBPM = 120;
  let timeSignatureN = 4;
  let timeSignatureD = 4;
  let inHeader = true;
  let measureLines: string[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (line.startsWith('//') || line === '') continue;

    if (inHeader) {
      if (line === '--') {
        inHeader = false;
        continue;
      }
      const eqIdx = line.indexOf('=');
      if (eqIdx !== -1) {
        const key = line.substring(0, eqIdx);
        const value = line.substring(eqIdx + 1);
        if (key === 't') currentBPM = parseFloat(value) || 120;
        if (key === 'beat') {
          const parts = value.split('/');
          if (parts.length === 2) {
            timeSignatureN = parseInt(parts[0]) || 4;
            timeSignatureD = parseInt(parts[1]) || 4;
          }
        }
      }
    } else {
      if (line === '--') {
        const measureDuration = (60000 / currentBPM) * timeSignatureN * (4 / timeSignatureD);
        currentTime += measureDuration;
        measureLines = [];
        continue;
      }

      const eqIdx = line.indexOf('=');
      if (eqIdx !== -1 && !line.includes('|')) {
        const key = line.substring(0, eqIdx);
        const value = line.substring(eqIdx + 1);

        if (key === 't') currentBPM = parseFloat(value) || currentBPM;
        if (key === 'beat') {
          const parts = value.split('/');
          if (parts.length === 2) {
            timeSignatureN = parseInt(parts[0]) || 4;
            timeSignatureD = parseInt(parts[1]) || 4;
          }
        }

        if (key === 'zoom_top') {
          const parts = value.split(';');
          events.push({
            time: currentTime, type: 'zoom_top',
            value: parseFloat(parts[0]) || 0,
            duration: parts.length > 1 ? parseFloat(parts[1]) || 0 : 0,
          });
        }
        if (key === 'zoom_bottom') {
          const parts = value.split(';');
          events.push({
            time: currentTime, type: 'zoom_bottom',
            value: parseFloat(parts[0]) || 0,
            duration: parts.length > 1 ? parseFloat(parts[1]) || 0 : 0,
          });
        }
        if (key === 'tilt') {
          const parts = value.split(';');
          events.push({
            time: currentTime, type: 'tilt',
            value: parseFloat(parts[0]) || 0,
            duration: parts.length > 1 ? parseFloat(parts[1]) || 0 : 0,
          });
        }
        if (key === 'spin_type' || key === 'rotation_speed') {
          events.push({
            time: currentTime, type: 'rotation_speed',
            value: parseFloat(value) || 0, duration: 0,
          });
        }
      }
    }
  }

  return events;
}

// Group events by type for interpolation between consecutive events
export interface EventsByType {
  zoom_top: CameraEvent[];
  zoom_bottom: CameraEvent[];
  tilt: CameraEvent[];
  rotation_speed: CameraEvent[];
}

export function groupEventsByType(events: CameraEvent[]): EventsByType {
  const grouped: EventsByType = { zoom_top: [], zoom_bottom: [], tilt: [], rotation_speed: [] };
  for (const e of events) {
    grouped[e.type].push(e);
  }
  return grouped;
}

// Interpolate a single channel value at time `t` given sorted events for that channel.
// USC behavior: each event sets a target value. Between two consecutive events,
// the value linearly interpolates from the previous event's value to the next event's value.
// If an event has an explicit duration, it interpolates over that duration instead.
function interpolateChannel(channelEvents: CameraEvent[], time: number): number {
  if (channelEvents.length === 0) return 0;

  // Before the first event
  if (time < channelEvents[0].time) return 0;

  // Find the two events surrounding `time`
  for (let i = 0; i < channelEvents.length; i++) {
    const curr = channelEvents[i];
    const next = i < channelEvents.length - 1 ? channelEvents[i + 1] : null;

    if (next === null || time < next.time) {
      // We're at or past `curr`, before `next` (or no next)
      if (curr.duration > 0 && time < curr.time + curr.duration) {
        // Event has explicit interpolation duration
        const prevValue = i > 0 ? channelEvents[i - 1].value : 0;
        const progress = (time - curr.time) / curr.duration;
        return lerp(prevValue, curr.value, easeInOutCubic(Math.min(1, Math.max(0, progress))));
      }

      if (next === null) {
        // Past last event — hold its value
        return curr.value;
      }

      // Between curr and next: USC interpolates linearly between consecutive zoom points
      // The value at curr.time is curr.value, at next.time is next.value
      const dt = next.time - curr.time;
      if (dt < 1) return curr.value;
      const t = (time - curr.time) / dt;
      return lerp(curr.value, next.value, Math.min(1, Math.max(0, t)));
    }
  }

  return channelEvents[channelEvents.length - 1].value;
}

// Interpolate camera state at a given time
export function getCameraState(events: CameraEvent[], time: number, grouped?: EventsByType): CameraState {
  // USC default tilt mode is "normal" (1), not "zero". Charts override via tilt= command.
  const state: CameraState = { zoomTop: 0, zoomBottom: 0, tilt: 1, rotation: 0 };

  if (!grouped) {
    grouped = groupEventsByType(events);
  }

  state.zoomTop = interpolateChannel(grouped.zoom_top, time);
  state.zoomBottom = interpolateChannel(grouped.zoom_bottom, time);
  
  // Tilt uses step interpolation (hold last value) since values are discrete modes.
  // If no tilt events have occurred yet, keep the default (normal=1).
  if (grouped.tilt.length > 0 && time >= grouped.tilt[0].time) {
    state.tilt = stepChannel(grouped.tilt, time);
  }

  // Rotation is accumulated, not interpolated
  for (const event of grouped.rotation_speed) {
    if (event.time > time) break;
    state.rotation += event.value;
  }

  return state;
}

// Step interpolation: hold the most recent event's value (no lerp)
function stepChannel(channelEvents: CameraEvent[], time: number): number {
  if (channelEvents.length === 0) return 0;
  if (time < channelEvents[0].time) return 0;
  let val = 0;
  for (const e of channelEvents) {
    if (e.time > time) break;
    val = e.value;
  }
  return val;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// Per-side slam roll with inertia: ramps up to target offset, holds briefly,
// then eases back to 0. Tracked per laser side so opposing slams both register.
export interface LaserRollState {
  currentRoll: number;                // smoothed base roll following targetRoll
  targetRoll: number;                 // base target derived from laser cursors (no slam)
  slamRoll: [number, number];         // current per-side slam offset (animated)
  slamTarget: [number, number];       // target offset the slam is easing toward
  slamPhase: ('rise' | 'hold' | 'fall' | 'idle')[]; // animation phase per side
  slamPhaseTimer: [number, number];   // seconds remaining in current phase
  prevSideTarget: [number, number];   // last per-side contribution for slam detection
}

export function createLaserRollState(): LaserRollState {
  return {
    currentRoll: 0,
    targetRoll: 0,
    slamRoll: [0, 0],
    slamTarget: [0, 0],
    slamPhase: ['idle', 'idle'],
    slamPhaseTimer: [0, 0],
    prevSideTarget: [0, 0],
  };
}

const SLAM_THRESHOLD = 0.10;     // per-side jump magnitude to register as slam
const SLAM_RISE_S = 0.07;        // time to ramp into slam offset (inertia-in)
const SLAM_HOLD_S = 0.06;        // time to hold at peak
const SLAM_FALL_S = 0.22;        // time to ease back to 0 (momentum-out)
const FOLLOW_RATE = 12;          // base roll catch-up rate

function easeOutCubic(t: number) { return 1 - Math.pow(1 - t, 3); }
function easeInOutCubic(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function updateLaserRoll(
  rollState: LaserRollState,
  laserActive: [boolean, boolean],
  laserTargets: [number | null, number | null],
  dt: number
): LaserRollState {
  const dtSec = Math.min(0.05, dt);

  const sideTarget: [number, number] = [0, 0];
  for (let s = 0; s < 2; s++) {
    if (laserActive[s] && laserTargets[s] !== null) {
      sideTarget[s] = (laserTargets[s] as number) - 0.5;
    }
  }

  const slamRoll: [number, number] = [rollState.slamRoll[0], rollState.slamRoll[1]];
  const slamTarget: [number, number] = [rollState.slamTarget[0], rollState.slamTarget[1]];
  const slamPhase = [...rollState.slamPhase] as ('rise' | 'hold' | 'fall' | 'idle')[];
  const slamPhaseTimer: [number, number] = [rollState.slamPhaseTimer[0], rollState.slamPhaseTimer[1]];

  for (let s = 0; s < 2; s++) {
    const jump = sideTarget[s] - rollState.prevSideTarget[s];
    if (Math.abs(jump) > SLAM_THRESHOLD) {
      // New slam — set target offset (stack with current if same direction)
      const newTarget = jump;
      if (Math.sign(newTarget) === Math.sign(slamTarget[s]) && slamTarget[s] !== 0) {
        slamTarget[s] = Math.sign(newTarget) * Math.max(Math.abs(newTarget), Math.abs(slamTarget[s]));
      } else {
        slamTarget[s] = newTarget;
      }
      slamPhase[s] = 'rise';
      slamPhaseTimer[s] = SLAM_RISE_S;
    }

    // Advance phase animation
    if (slamPhase[s] !== 'idle') {
      slamPhaseTimer[s] -= dtSec;
      if (slamPhase[s] === 'rise') {
        const elapsed = SLAM_RISE_S - Math.max(0, slamPhaseTimer[s]);
        const t = Math.min(1, elapsed / SLAM_RISE_S);
        slamRoll[s] = slamTarget[s] * easeOutCubic(t);
        if (slamPhaseTimer[s] <= 0) {
          slamRoll[s] = slamTarget[s];
          slamPhase[s] = 'hold';
          slamPhaseTimer[s] = SLAM_HOLD_S;
        }
      } else if (slamPhase[s] === 'hold') {
        slamRoll[s] = slamTarget[s];
        if (slamPhaseTimer[s] <= 0) {
          slamPhase[s] = 'fall';
          slamPhaseTimer[s] = SLAM_FALL_S;
        }
      } else if (slamPhase[s] === 'fall') {
        const elapsed = SLAM_FALL_S - Math.max(0, slamPhaseTimer[s]);
        const t = Math.min(1, elapsed / SLAM_FALL_S);
        slamRoll[s] = slamTarget[s] * (1 - easeInOutCubic(t));
        if (slamPhaseTimer[s] <= 0) {
          slamRoll[s] = 0;
          slamTarget[s] = 0;
          slamPhase[s] = 'idle';
          slamPhaseTimer[s] = 0;
        }
      }
    }
  }

  const baseTarget = Math.max(-1, Math.min(1, sideTarget[0] + sideTarget[1]));
  const followAlpha = 1 - Math.exp(-FOLLOW_RATE * dtSec);
  const currentRoll = rollState.currentRoll + (baseTarget - rollState.currentRoll) * followAlpha;

  return {
    currentRoll,
    targetRoll: baseTarget,
    slamRoll,
    slamTarget,
    slamPhase,
    slamPhaseTimer,
    prevSideTarget: sideTarget,
  };
}

// Convert camera state + laser roll to CSS transform
// tiltMode from camera state controls laser roll intensity:
//   0 = zero (no laser roll), 1 = normal, 2 = bigger, 3 = biggest
export function cameraToTransform(
  state: CameraState,
  laserRoll: number = 0
): {
  perspective: number;
  rotateX: number;
  rotateZ: number;
  scaleY: number;
  translateY: number;
} {
  // Lowered base pitch — highway sits closer to the horizon (USC-like flatter view).
  const baseRotateX = 56;
  const basePerspective = 620;

  const pitchFromZoomTop = state.zoomTop * 2.5;

  const zoomFactor = state.zoomBottom !== 0
    ? (Math.pow(ZOOM_POW, -Math.abs(state.zoomBottom) * 0.5) - 1) * Math.sign(state.zoomBottom) * -60
    : 0;

  // Tilt mode scales the laser roll contribution
  // 0=zero (disabled), 1=normal (1x), 2=bigger (1.5x), 3=biggest (2x)
  const tiltMultiplier = state.tilt === 0 ? 0 : state.tilt === 1 ? 1 : state.tilt === 2 ? 1.5 : 2;
  const laserRollDegrees = laserRoll * MAX_ROLL_ANGLE * 360 * tiltMultiplier;
  const totalRollDegrees = laserRollDegrees + state.rotation * 2;

  // Clamp values so the highway stays visible
  const clampedRotateX = Math.max(35, Math.min(62, baseRotateX + pitchFromZoomTop));
  const clampedRotateZ = Math.max(-20, Math.min(20, totalRollDegrees));
  const clampedPerspective = Math.max(400, Math.min(1000, basePerspective + zoomFactor));

  return {
    perspective: clampedPerspective,
    rotateX: clampedRotateX,
    rotateZ: clampedRotateZ,
    scaleY: 1,
    translateY: 0,
  };
}
