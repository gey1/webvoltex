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

// Laser roll with USC-style m_slamRoll: instantaneous offset that decays linearly,
// added on top of the smoothly-following base roll.
export interface LaserRollState {
  currentRoll: number;     // smoothed base roll following targetRoll
  targetRoll: number;      // current target derived from laser cursors
  slamRoll: number;        // extra impulse offset from slams, decays to 0
  slamDecayRate: number;   // units per second to subtract from |slamRoll|
}

export function createLaserRollState(): LaserRollState {
  return { currentRoll: 0, targetRoll: 0, slamRoll: 0, slamDecayRate: 0 };
}

export function updateLaserRoll(
  rollState: LaserRollState,
  laserActive: [boolean, boolean],
  laserTargets: [number | null, number | null],
  dt: number
): LaserRollState {
  let targetRoll = 0;

  if (laserActive[0] && laserTargets[0] !== null) {
    targetRoll += (laserTargets[0] - 0.5);
  }
  if (laserActive[1] && laserTargets[1] !== null) {
    targetRoll += (laserTargets[1] - 0.5);
  }
  targetRoll = Math.max(-1, Math.min(1, targetRoll));

  const prevTarget = rollState.targetRoll;
  const targetJump = targetRoll - prevTarget;
  const isSlam = Math.abs(targetJump) > 0.10;

  // Smoothly follow target (exponential approach) — no spring, no oscillation.
  const FOLLOW_RATE = 14; // higher = snappier base roll
  const dtSec = Math.min(0.05, dt);
  const followAlpha = 1 - Math.exp(-FOLLOW_RATE * dtSec);
  const currentRoll = rollState.currentRoll + (targetRoll - rollState.currentRoll) * followAlpha;

  // Slam impulse: set slamRoll directly to a fraction of jump, decay linearly over ~250ms.
  let slamRoll = rollState.slamRoll;
  let slamDecayRate = rollState.slamDecayRate;
  if (isSlam) {
    const SLAM_GAIN = 1.4;          // multiplier on jump magnitude
    const SLAM_DURATION_S = 0.28;   // time to fully decay
    const impulse = targetJump * SLAM_GAIN;
    // Stack with existing slam if same direction, otherwise replace
    if (Math.sign(impulse) === Math.sign(slamRoll) && slamRoll !== 0) {
      slamRoll = Math.sign(impulse) * Math.max(Math.abs(impulse), Math.abs(slamRoll));
    } else {
      slamRoll = impulse;
    }
    slamDecayRate = Math.abs(slamRoll) / SLAM_DURATION_S;
  }

  // Decay slam toward 0
  if (slamRoll !== 0) {
    const decay = slamDecayRate * dtSec;
    if (Math.abs(slamRoll) <= decay) {
      slamRoll = 0;
      slamDecayRate = 0;
    } else {
      slamRoll -= Math.sign(slamRoll) * decay;
    }
  }

  return { currentRoll, targetRoll, slamRoll, slamDecayRate };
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
