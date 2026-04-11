// USC Camera Controller - parses and interpolates camera parameters from charts

export interface CameraEvent {
  time: number;
  type: 'zoom_top' | 'zoom_bottom' | 'tilt' | 'rotation_speed';
  value: number;
  duration: number; // 0 = instant, >0 = interpolate over this duration
}

export interface CameraState {
  zoomTop: number;    // 0 = normal, positive = zoom in at top
  zoomBottom: number; // 0 = normal, positive = zoom in at bottom
  tilt: number;       // rotation in degrees
  rotation: number;   // accumulated rotation from rotation_speed
}

// Parse camera events from KSH chart lines
// USC format uses these in-chart commands:
// zoom_top=N (N = zoom amount, can have duration)
// zoom_bottom=N
// tilt=N (side tilt)
// spin_type/spin_speed for rotation effects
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

  // Track last event values for each type
  const lastEvents: Record<string, { event: CameraEvent; startValue: number }> = {};

  for (const event of events) {
    if (event.time > time) break;

    const key = event.type;
    if (key === 'rotation_speed') {
      // Accumulate rotation
      state.rotation += event.value;
      continue;
    }

    if (event.duration > 0 && time < event.time + event.duration) {
      // Currently interpolating
      const prevValue = lastEvents[key]?.event.value || 0;
      const progress = (time - event.time) / event.duration;
      const easedProgress = easeInOutCubic(Math.min(1, Math.max(0, progress)));
      
      if (key === 'zoom_top') state.zoomTop = lerp(prevValue, event.value, easedProgress);
      else if (key === 'zoom_bottom') state.zoomBottom = lerp(prevValue, event.value, easedProgress);
      else if (key === 'tilt') state.tilt = lerp(prevValue, event.value, easedProgress);
    } else {
      // Past this event or instant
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

// Convert camera state to CSS transform values for the highway
export function cameraToTransform(state: CameraState): {
  perspective: number;
  rotateX: number;
  rotateZ: number;
  scaleY: number;
  translateY: number;
} {
  // USC-style perspective: moderate tilt with close perspective for depth
  const baseRotateX = 42; // degrees - less steep = more visible highway
  const basePerspective = 520; // closer perspective = stronger depth effect

  return {
    perspective: basePerspective - state.zoomBottom * 80,
    rotateX: baseRotateX + state.zoomTop * 4 - state.zoomBottom * 3,
    rotateZ: state.tilt * 15 + state.rotation * 5,
    scaleY: 1 + state.zoomBottom * 0.05,
    translateY: state.zoomBottom * 15,
  };
}
