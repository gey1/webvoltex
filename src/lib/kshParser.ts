// KSH Chart File Parser for SDVX-style charts
import { CameraEvent } from './cameraController';

export interface ChartMeta {
  title: string;
  artist: string;
  effect: string;
  jacket: string;
  illustrator: string;
  difficulty: string;
  level: number;
  bpm: string;
  musicFile: string;
  musicPreview: string;
  offset: number;
  bg: string; // background scene name (forest|tunnel|sea|stadium|...)
}

export interface Note {
  time: number; // in milliseconds
  lane: number; // 0-3 for BT (A,B,C,D), 4-5 for FX (L,R)
  duration: number; // 0 for chip, >0 for hold (ms)
}

export interface LaserPoint {
  time: number;
  value: number; // 0-1 position
  continuedBefore?: boolean; // true when one or more ':' ticks occurred since previous value point
}

export interface LaserSegment {
  points: LaserPoint[];
  side: 0 | 1; // 0=left, 1=right
}

export interface Chart {
  meta: ChartMeta;
  notes: Note[];
  lasers: LaserSegment[];
  bpmChanges: { time: number; bpm: number }[];
  cameraEvents: CameraEvent[];
  /** Start time (ms) of each measure/bar, in order. bars[0] = 0. */
  bars: number[];
}

const LASER_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnop';

/** Normalize KSH `difficulty` field. KSH spec stores either a numeric index (0-3)
 *  or a name (light/challenge/extended/infinite, or already NOV/ADV/EXH/MXM, etc.). */
function normalizeDifficulty(raw: string): string {
  const v = (raw || '').trim();
  if (!v) return 'NOV';
  // Numeric KSH index: 0=light, 1=challenge, 2=extended, 3=infinite
  const numMap: Record<string, string> = { '0': 'NOV', '1': 'ADV', '2': 'EXH', '3': 'MXM', '4': 'MXM' };
  if (numMap[v]) return numMap[v];
  const u = v.toUpperCase();
  const nameMap: Record<string, string> = {
    LIGHT: 'NOV', NOVICE: 'NOV', NOV: 'NOV',
    CHALLENGE: 'ADV', ADVANCED: 'ADV', ADV: 'ADV',
    EXTENDED: 'EXH', EXHAUST: 'EXH', EXH: 'EXH',
    INFINITE: 'MXM', MAXIMUM: 'MXM', MXM: 'MXM', INF: 'INF',
    GRAVITY: 'GRV', GRV: 'GRV', HEAVENLY: 'HVN', HVN: 'HVN',
    VIVID: 'VVD', VVD: 'VVD', EXCEED: 'XCD', XCD: 'XCD',
    ULTIMATE: 'ULT', ULT: 'ULT',
  };
  return nameMap[u] ?? u;
}

function laserCharToValue(c: string): number | null {
  if (c === '-' || c === ':') return null;
  const idx = LASER_CHARS.indexOf(c);
  if (idx === -1) return null;
  return idx / (LASER_CHARS.length - 1);
}

export function parseKSH(content: string): Chart {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  
  const meta: ChartMeta = {
    title: '', artist: '', effect: '', jacket: '', illustrator: '',
    difficulty: 'NOV', level: 1, bpm: '120', musicFile: '',
    musicPreview: '', offset: 0, bg: '',
  };

  const notes: Note[] = [];
  const bpmChanges: { time: number; bpm: number }[] = [];
  const lasers: LaserSegment[] = [];
  const cameraEvents: CameraEvent[] = [];
  const bars: number[] = [];
  let inHeader = true;
  let currentBPM = 120;
  let currentTime = 0; // ms
  let measureLines: string[] = []; // mixed: tick lines and inline commands
  let timeSignatureN = 4;
  let timeSignatureD = 4;

  // Active holds: lane -> { startTime }
  const activeHolds: Map<number, number> = new Map();
  // Active lasers + last sampled values.
  // KSH ':' means "continue previous laser position for this tick".
  const activeLasers: (LaserSegment | null)[] = [null, null];
  const activeLaserValues: (number | null)[] = [null, null];
  // Time of last value-char tick per side (null if last was `:`, `-`, or none).
  // Used to detect slams: two value chars on adjacent ticks with no `:` between.
  const lastValueTickTime: (number | null)[] = [null, null];
  const hadContinuationSinceLastValue: boolean[] = [false, false];

  function processMeasure(allLines: string[]) {
    bars.push(currentTime);
    if (allLines.length === 0) return;

    // Separate tick lines from inline commands, preserving order
    const tickLines: string[] = [];
    const lineTypes: { type: 'tick' | 'cmd'; line: string; tickIndex?: number }[] = [];
    for (const line of allLines) {
      if (line.includes('|')) {
        lineTypes.push({ type: 'tick', line, tickIndex: tickLines.length });
        tickLines.push(line);
      } else {
        lineTypes.push({ type: 'cmd', line });
      }
    }

    if (tickLines.length === 0) return;
    const ticksInMeasure = tickLines.length;
    // Beats covered by this measure (uses current time signature, NOT BPM —
    // BPM only affects how many ms each beat lasts, applied per-tick below
    // so mid-measure t= changes advance time correctly).
    const beatsPerMeasure = timeSignatureN * (4 / timeSignatureD);
    const beatsPerTick = beatsPerMeasure / ticksInMeasure;

    // Walk through entries in order, advancing currentTime by the duration of
    // each tick using the BPM that applies at that tick. Inline commands are
    // applied at the boundary BEFORE the next tick (so t= changes take effect
    // immediately for the upcoming tick — matches USC parser behaviour).
    for (const entry of lineTypes) {
      if (entry.type === 'cmd') {
        const cmdTime = currentTime; // command sits at the next tick boundary
        const eqIdx = entry.line.indexOf('=');
        if (eqIdx === -1) continue;
        const key = entry.line.substring(0, eqIdx);
        const value = entry.line.substring(eqIdx + 1);

        if (key === 't') {
          currentBPM = parseFloat(value) || currentBPM;
          bpmChanges.push({ time: cmdTime, bpm: currentBPM });
        } else if (key === 'beat') {
          // NOTE: beat changes inside a measure are unusual; KSH puts them at
          // the start. We update for any subsequent measures.
          const beatParts = value.split('/');
          if (beatParts.length === 2) {
            timeSignatureN = parseInt(beatParts[0]) || 4;
            timeSignatureD = parseInt(beatParts[1]) || 4;
          }
        } else if (key === 'zoom_top' || key === 'zoom_bottom') {
          const parts = value.split(';');
          cameraEvents.push({
            time: cmdTime, type: key as any,
            value: parseFloat(parts[0]) || 0,
            duration: parts.length > 1 ? parseFloat(parts[1]) || 0 : 0,
          });
        } else if (key === 'tilt') {
          const tiltModes: Record<string, number> = {
            'zero': 0, 'normal': 1, 'bigger': 2, 'biggest': 3,
            'keep_normal': 1, 'keep_bigger': 2, 'keep_biggest': 3,
          };
          const parts = value.split(';');
          const modeVal = tiltModes[parts[0]];
          cameraEvents.push({
            time: cmdTime, type: 'tilt',
            value: modeVal !== undefined ? modeVal : (parseFloat(parts[0]) || 0),
            duration: parts.length > 1 ? parseFloat(parts[1]) || 0 : 0,
          });
        } else if (key === 'spin_type' || key === 'rotation_speed') {
          cameraEvents.push({
            time: cmdTime, type: 'rotation_speed',
            value: parseFloat(value) || 0, duration: 0,
          });
        }
        continue;
      }

      // Tick line — emit notes/lasers at currentTime, then advance by 1 tick.
      const tickTime = currentTime;
      const line = entry.line;

      const parts = line.split('|');
      if (parts.length < 3) {
        currentTime += beatsPerTick * (60000 / currentBPM);
        continue;
      }

      const btPart = parts[0];
      const fxPart = parts[1];
      const laserPart = parts[2];

      // BT notes (lanes 0-3)
      for (let lane = 0; lane < 4 && lane < btPart.length; lane++) {
        const c = btPart[lane];
        if (c === '1') {
          notes.push({ time: tickTime, lane, duration: 0 });
        } else if (c === '2') {
          if (!activeHolds.has(lane)) {
            activeHolds.set(lane, tickTime);
          }
        } else if (c === '0') {
          if (activeHolds.has(lane)) {
            const start = activeHolds.get(lane)!;
            notes.push({ time: start, lane, duration: tickTime - start });
            activeHolds.delete(lane);
          }
        }
      }

      // FX notes (lanes 4-5)
      for (let fx = 0; fx < 2 && fx < fxPart.length; fx++) {
        const c = fxPart[fx];
        const lane = 4 + fx;
        if (c === '2') {
          if (!activeHolds.has(lane)) {
            notes.push({ time: tickTime, lane, duration: 0 });
          }
        } else if (c === '0') {
          if (activeHolds.has(lane)) {
            const start = activeHolds.get(lane)!;
            notes.push({ time: start, lane, duration: tickTime - start });
            activeHolds.delete(lane);
          }
        } else {
          if (!activeHolds.has(lane)) {
            activeHolds.set(lane, tickTime);
          }
        }
      }

      // Lasers
      for (let side = 0; side < 2 && side < laserPart.length; side++) {
        const c = laserPart[side];
        if (c === '-') {
          if (activeLasers[side]) {
            lasers.push(activeLasers[side]!);
            activeLasers[side] = null;
          }
          activeLaserValues[side] = null;
          lastValueTickTime[side] = null;
          hadContinuationSinceLastValue[side] = false;
        } else if (c === ':') {
          hadContinuationSinceLastValue[side] = true;
          lastValueTickTime[side] = null;
        } else {
          const val = laserCharToValue(c);
          if (val !== null) {
            if (!activeLasers[side]) {
              activeLasers[side] = { points: [], side: side as 0 | 1 };
            }
            const prevTime = lastValueTickTime[side];
            const continuedBefore = hadContinuationSinceLastValue[side];
            const isAdjacentTickSlam = !continuedBefore
              && prevTime !== null
              && activeLaserValues[side] !== null
              && val !== activeLaserValues[side];
            const pointTime = isAdjacentTickSlam ? prevTime : tickTime;
            activeLasers[side]!.points.push({ time: pointTime, value: val, continuedBefore });
            activeLaserValues[side] = val;
            lastValueTickTime[side] = tickTime;
            hadContinuationSinceLastValue[side] = false;
          }
        }
      }

      // Advance tick using CURRENT BPM (post any inline t= command)
      currentTime += beatsPerTick * (60000 / currentBPM);
    }
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();
    
    if (line.startsWith('//')) continue;
    if (line === '') continue;

    if (inHeader) {
      if (line === '--') {
        inHeader = false;
        currentTime = 0;
        bpmChanges.push({ time: 0, bpm: currentBPM });
        continue;
      }
      const eqIdx = line.indexOf('=');
      if (eqIdx !== -1) {
        const key = line.substring(0, eqIdx);
        const value = line.substring(eqIdx + 1);
        switch (key) {
          case 'title': meta.title = value; break;
          case 'artist': meta.artist = value; break;
          case 'effect': meta.effect = value; break;
          case 'jacket': meta.jacket = value; break;
          case 'illustrator': meta.illustrator = value; break;
          case 'difficulty': meta.difficulty = normalizeDifficulty(value); break;
          case 'level': meta.level = parseInt(value) || 1; break;
          case 't': {
            // KSH `t=` may be a single value, a range (e.g. "165-188"), or a
            // semicolon list. Use the LAST numeric token as the canonical
            // starting BPM (inline t= commands inside measures will override).
            meta.bpm = value;
            const nums = value.split(/[-;]/).map(s => parseFloat(s)).filter(n => !isNaN(n) && n > 0);
            if (nums.length > 0) currentBPM = nums[nums.length - 1];
            break;
          }
          case 'm': meta.musicFile = value.split(';')[0]; break;
          case 'mvol': break;
          case 'o': meta.offset = parseInt(value) || 0; break;
          case 'bg': meta.bg = value.toLowerCase().trim(); break;
          case 'layer': if (!meta.bg) meta.bg = value.split(';')[0].toLowerCase().trim(); break;
          case 'beat':
            const beatParts = value.split('/');
            if (beatParts.length === 2) {
              timeSignatureN = parseInt(beatParts[0]) || 4;
              timeSignatureD = parseInt(beatParts[1]) || 4;
            }
            break;
        }
      }
    } else {
      if (line === '--') {
        processMeasure(measureLines);
        measureLines = [];
        continue;
      }
      
      // Collect ALL body lines (both tick lines and inline commands) into measureLines
      // processMeasure handles separating them and assigning correct times
      measureLines.push(line);
    }
  }

  // Process last measure
  if (measureLines.length > 0) {
    processMeasure(measureLines);
  }

  // Close any remaining lasers
  for (let side = 0; side < 2; side++) {
    if (activeLasers[side]) {
      lasers.push(activeLasers[side]!);
    }
  }

  // Post-process slams: shorten stationary tails after a slam to a consistent
  // short visual length. A "stationary tail" is a segment immediately after a
  // slam where the value does not change. Long tails before a sweep should be
  // replaced by the sweep itself (we cap the tail and let the sweep start
  // from the new earlier time).
  // USC visual: post-slam tails are ~1/32 beat long. We use 60ms as a
  // reasonable BPM-agnostic cap (≈1/32 beat at 120bpm).
  const SLAM_TAIL_MS = 60;
  const SLAM_DT_THRESHOLD = 16; // matches laserEngine slam definition
  for (const laser of lasers) {
    const pts = laser.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const isSlam = (b.time - a.time) <= SLAM_DT_THRESHOLD && a.value !== b.value;
      if (!isSlam) continue;
      const next = pts[i + 2];
      if (!next) continue; // slam terminates the laser — fine
      const tailLen = next.time - b.time;
      if (tailLen <= SLAM_TAIL_MS) continue; // already short
      if (next.value === b.value) {
        // Stationary tail: cap at SLAM_TAIL_MS, then resume original timing
        // by inserting a stationary point at the cap and shifting nothing else.
        // Simpler: just move `next` earlier IF this is the laser's last point
        // (terminator). Otherwise, the tail is followed by more chart data,
        // so insert an intermediate cap point and leave the rest untouched.
        const isTerminator = i + 2 === pts.length - 1;
        if (isTerminator) {
          next.time = b.time + SLAM_TAIL_MS;
        } else {
          // Insert cap point at SLAM_TAIL_MS, the existing `next` becomes a
          // continuation of the held value at its original time — but since
          // value is identical, drop it instead and let segment go from
          // cap → points[i+3].
          pts.splice(i + 2, 1, { time: b.time + SLAM_TAIL_MS, value: b.value, continuedBefore: next.continuedBefore });
        }
      } else {
        // Sweep follows the slam — no straight tail should be produced.
        // Move the next point earlier so the sweep starts immediately after
        // the slam (visual: slam connects directly into sweep).
        next.time = b.time + SLAM_TAIL_MS;
      }
    }
  }

  // Close remaining holds
  for (const [lane, startTime] of activeHolds) {
    notes.push({ time: startTime, lane, duration: currentTime - startTime });
  }

  // Sort notes by time
  notes.sort((a, b) => a.time - b.time);
  cameraEvents.sort((a, b) => a.time - b.time);

  return { meta, notes, lasers, bpmChanges, cameraEvents, bars };
}
