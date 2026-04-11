// USC Camera Controller - parses and interpolates camera parameters from charts
// Ported from Drewol/unnamed-sdvx-clone Camera.cpp

export interface CameraEvent {
  time: number;
  type: 'zoom_top' | 'zoom_bottom' | 'tilt' | 'rotation_speed';
  value: number;
  duration: number; // 0 = instant, >0 = interpolate over this duration
}

export interface CameraState {
  zoomTop: number;    // pLanePitch in USC - controls pitch
  zoomBottom: number; // pLaneZoom in USC - controls distance zoom
  tilt: number;       // pLaneTilt - manual tilt
  rotation: number;   // accumulated rotation from rotation_speed
}

// USC constants from Camera.hpp / Camera.cpp
const ZOOM_POW = 1.65;
const MAX_ROLL_ANGLE = 10 / 360; // ~0.0278 turns, about 10 degrees
const PITCH_UNIT = 180 / 12; // KSM_PITCH_UNIT_POST_168 = 15 degrees per unit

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

        // Camera events
        if (key === 'zoom_top') {
          const parts = value.split(';');
          events.push({
            time: currentTime,
            type: 'zoom_top',
            value: parseFloat(parts[0]) || 0,
            duration: parts.length > 1 ? parseFloat(parts[1]) || 0 : 0,
          });
        }
        if (key === 'zoom_bottom') {
          const parts = value.split(';');
          events.push({
            time: currentTime,
            type: 'zoom_bottom',
            value: parseFloat(parts[0]) || 0,
            duration: parts.length > 1 ? parseFloat(parts[1]) || 0 : 0,
          });
        }
        if (key === 'tilt') {
          const parts = value.split(';');
          events.push({
            time: currentTime,
            type: 'tilt',
            value: parseFloat(parts[0]) || 0,
            duration: parts.length > 1 ? parseFloat(parts[1]) || 0 : 0,
          });
        }
        if (key === 'spin_type' || key === 'rotation_speed') {
          events.push({
            time: currentTime,
            type: 'rotation_speed',
            value: parseFloat(value) || 0,
            duration: 0,
          });
        }
      }
    }
  }

  return events;
}

// Interpolate camera state at a given time
export function getCameraState(events: CameraEvent[], time: number): CameraState {
  const state: CameraState = { zoomTop: 0, zoomBottom: 0, tilt: 0, rotation: 0 };

  const lastEvents: Record<string, { event: CameraEvent; startValue: number }> = {};

  for (const event of events) {
    if (event.time > time) break;

    const key = event.type;
    if (key === 'rotation_speed') {
      state.rotation += event.value;
      continue;
    }

    if (event.duration > 0 && time < event.time + event.duration) {
      const prevValue = lastEvents[key]?.event.value || 0;
      const progress = (time - event.time) / event.duration;
      const easedProgress = easeInOutCubic(Math.min(1, Math.max(0, progress)));
      
      if (key === 'zoom_top') state.zoomTop = lerp(prevValue, event.value, easedProgress);
      else if (key === 'zoom_bottom') state.zoomBottom = lerp(prevValue, event.value, easedProgress);
      else if (key === 'tilt') state.tilt = lerp(prevValue, event.value, easedProgress);
    } else {
      if (key === 'zoom_top') state.zoomTop = event.value;
      else if (key === 'zoom_bottom') state.zoomBottom = event.value;
      else if (key === 'tilt') state.tilt = event.value;
    }

    lastEvents[key] = { event, startValue: 0 };
  }

  return state;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

// Laser roll state - tracks the smoothed highway tilt from laser positions
export interface LaserRollState {
  currentRoll: number;     // Current smoothed roll value
  targetRoll: number;      // Target roll from laser positions
}

export function createLaserRollState(): LaserRollState {
  return { currentRoll: 0, targetRoll: 0 };
}

// Update laser roll: in USC, the laser cursor positions drive highway tilt
// Left laser at 0 = -1 roll, at 1 = 0 roll
// Right laser at 0 = 0 roll, at 1 = +1 roll
// Combined: rollL + rollR where rollL = -(1 - leftPos) and rollR = rightPos
export function updateLaserRoll(
  rollState: LaserRollState,
  laserActive: [boolean, boolean],
  laserPositions: [number, number],
  dt: number
): LaserRollState {
  // Calculate target roll from laser positions (USC-style)
  // In USC: GetLaserRollOutput returns the laser position mapped to -1..0 for left, 0..1 for right
  let targetRoll = 0;
  
  if (laserActive[0]) {
    // Left laser: position 0 = full left tilt (-1), position 1 = center (0)
    targetRoll += -(1 - laserPositions[0]);
  }
  if (laserActive[1]) {
    // Right laser: position 0 = center (0), position 1 = full right tilt (+1)
    targetRoll += laserPositions[1];
  }

  // Clamp target to -1..1
  targetRoll = Math.max(-1, Math.min(1, targetRoll));

  // Lerp to target (USC uses speed of MAX_ROLL_ANGLE * rollSpeed = 10/360 * 4 ≈ 0.111 per second)
  // But that's in "turns" units. In our case we work in -1..1 range.
  // USC roll speed: about 40 degrees/sec = ~4x MAX_ROLL_ANGLE per second
  const rollSpeed = 4.0 * MAX_ROLL_ANGLE * 360; // degrees per second in our scale
  const maxChange = (rollSpeed / 10) * dt; // Scale to our -1..1 range (10 deg max = 1.0)
  
  let currentRoll = rollState.currentRoll;
  const diff = targetRoll - currentRoll;
  if (Math.abs(diff) < maxChange) {
    currentRoll = targetRoll;
  } else {
    currentRoll += Math.sign(diff) * maxChange;
  }

  return { currentRoll, targetRoll };
}

// Convert camera state + laser roll to CSS transform values for the highway
// USC-faithful: uses similar transform chain as Camera.cpp GetOriginTransform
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
  // USC base: pitch ~52-55 degrees (from -90 + lanePitch calculation with FOV 60)
  // The highway in USC is viewed from above at a steep angle
  const baseRotateX = 48; // degrees - USC-like viewing angle
  const basePerspective = 620; // further perspective = less distortion, more like USC

  // zoom_top (pLanePitch) controls pitch - USC uses PITCH_UNIT (15 deg per unit)
  // but values in charts are typically -4 to +6, so scale moderately
  // USC: scaled = PitchScaleFunc(input) * pitchUnit
  // Simplified: clamp and scale much more gently than before
  const pitchFromZoomTop = state.zoomTop * 2.5; // Much more moderate than USC's full range

  // zoom_bottom (pLaneZoom) controls distance zoom
  // USC: pow(ZOOM_POW, -value) - 1, meaning value=0 = no zoom
  // Positive values zoom in (closer), negative zoom out
  // Keep the effect subtle
  const zoomFactor = state.zoomBottom !== 0
    ? (Math.pow(ZOOM_POW, -Math.abs(state.zoomBottom) * 0.5) - 1) * Math.sign(state.zoomBottom) * -60
    : 0;

  // Tilt (manual tilt, pLaneTilt) - USC uses MAX_ROLL_ANGLE (10 deg)
  // Chart tilt values are typically -1 to 1, mapped to ±10 degrees
  const tiltDegrees = state.tilt * MAX_ROLL_ANGLE * 360; // ±10 degrees max

  // Laser roll: MAX_ROLL_ANGLE = 10 degrees max
  const laserRollDegrees = laserRoll * MAX_ROLL_ANGLE * 360; // ±10 degrees

  // Combine roll sources
  const totalRollDegrees = tiltDegrees + laserRollDegrees + state.rotation * 2;

  return {
    perspective: basePerspective + zoomFactor,
    rotateX: baseRotateX + pitchFromZoomTop,
    rotateZ: totalRollDegrees,
    scaleY: 1,
    translateY: 0,
  };
}
