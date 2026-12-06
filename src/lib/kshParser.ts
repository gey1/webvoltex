// KSH Chart File Parser for SDVX-style charts
import {
  CameraChart,
  emptyCameraChart,
  parseKshVer,
  pushCenterSplit,
  pushSpin,
  pushLaneToggle,
  pushTilt,
  pushZoom,
  parseLaneSpin,
} from './cameraController';
import { isSlamSegment } from './laserEngine';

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
  /**
   * FX chip sample from `fx-l_se` / `fx-r_se` (USC ButtonObjectState::hasSample).
   * Set only on FX chips (`2`), not on holds. Sticky per side until the next command.
   */
  sample?: string;
  /** Per-chip gain, 1 = 100%. From `fx-l_se=name;vol`. */
  sampleVolume?: number;
}

export interface LaserPoint {
  time: number;
  value: number; // 0-1 position
  continuedBefore?: boolean; // true when one or more ':' ticks occurred since previous value point
}

export interface LaserSegment {
  points: LaserPoint[];
  side: 0 | 1; // 0=left, 1=right
  /** Width multiplier for this segment. 1 = standard 0..1, 2 = wide -0.5..1.5 (KSH `laserrange_l/r=2x`). */
  wide?: number;
}

export interface Chart {
  meta: ChartMeta;
  notes: Note[];
  lasers: LaserSegment[];
  bpmChanges: { time: number; bpm: number }[];
  /** Zoom, tilt, center-split and lane-spin. See cameraController.ts. */
  camera: CameraChart;
  /** Start time (ms) of each measure/bar, in order. bars[0] = 0. */
  bars: number[];
}

// 51 positions, matching USC KShootMap ('0'-'9', 'A'-'Z', 'a'-'o'). An extra
// trailing 'p' made 'o' land at 50/51 instead of the right edge, so a
// full-right laser never produced a full 10° roll.
const LASER_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmno';

/** Normalize KSH `difficulty` field. KSH spec stores either a numeric index (0-3)
 *  or a name (light/challenge/extended/infinite, or already NOV/ADV/EXH/MXM, etc.). */
function normalizeDifficulty(raw: string): string {
  const v = (raw || '').trim();
  if (!v) return 'NOV';
  // Numeric KSH index: 0=light, 1=challenge, 2=extended, 3=infinite
  // Numeric KSH index: 0=light, 1=challenge, 2=extended, 3=infinite (4th-tier).
  // Don't blindly map "3" to MXM — the 4th slot can be any of MXM/INF/GRV/HVN/VVD;
  // leave as INF and let filename hints (in SongSelect) override when available.
  const numMap: Record<string, string> = { '0': 'NOV', '1': 'ADV', '2': 'EXH', '3': 'INF', '4': 'INF' };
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
  const camera: CameraChart = emptyCameraChart();
  const bars: number[] = [];
  // Lane-spin suffix is written on the slam's start tick and belongs to the
  // segment that ends at the next laser position. Held until that position arrives.
  const pendingSpin: (ReturnType<typeof parseLaneSpin>)[] = [null, null];
  const pendingSpinBpm: [number, number] = [120, 120];
  // Chart time of the tick the suffix was written on. Laser points can be
  // stored earlier when an adjacent slam collapses timestamps; the spin still
  // starts on the suffix tick (USC attaches it to the new segment).
  const pendingSpinTime: [number, number] = [0, 0];
  let inHeader = true;
  let currentBPM = 120;
  let currentTime = 0; // ms
  let measureLines: string[] = []; // mixed: tick lines and inline commands
  let timeSignatureN = 4;
  let timeSignatureD = 4;

  // Active holds: lane -> { startTime }
  const activeHolds: Map<number, number> = new Map();
  // Active lasers + last sampled values.
  const activeLasers: (LaserSegment | null)[] = [null, null];
  const activeLaserValues: (number | null)[] = [null, null];
  const lastValueTickTime: (number | null)[] = [null, null];
  const hadContinuationSinceLastValue: boolean[] = [false, false];
  // Current laser width per side (1=normal, 2=wide). Inline `laserrange_l/r=2x`.
  const laserRange: [number, number] = [1, 1];
  // FX chip samples (USC BeatmapFromKSH.cpp `fx-l_se` / `fx-r_se`). Sticky per side.
  const fxSampleName: [string | null, string | null] = [null, null];
  const fxSampleVolume: [number, number] = [1, 1];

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
    // Apply any `beat=` commands that appear BEFORE the first tick line of
    // this measure — KSH spec: "the beat option is placed after the first
    // bar line even if it is placed in the first measure" → it applies to
    // the CURRENT measure, so timeSignature must be updated before computing
    // beatsPerMeasure. Same applies to time-signature changes mid-measure
    // (rare, but charts use it to declare the new sig at the bar start).
    for (const entry of lineTypes) {
      if (entry.type === 'tick') break;
      if (entry.type !== 'cmd') continue;
      const eqIdx = entry.line.indexOf('=');
      if (eqIdx === -1) continue;
      const key = entry.line.substring(0, eqIdx);
      if (key !== 'beat') continue;
      const beatParts = entry.line.substring(eqIdx + 1).split('/');
      if (beatParts.length === 2) {
        timeSignatureN = parseInt(beatParts[0]) || 4;
        timeSignatureD = parseInt(beatParts[1]) || 4;
      }
    }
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
        } else if (key === 'zoom_top' || key === 'zoom_bottom' || key === 'zoom_side') {
          // Values are a linear graph between commands (KSH / USC LineGraph),
          // not a step plus an optional ";duration". Two commands at the same
          // tick are a slam (instant jump).
          pushZoom(camera, key, value, cmdTime);
        } else if (key === 'center_split') {
          pushCenterSplit(camera, value, cmdTime);
        } else if (key === 'tilt') {
          pushTilt(camera, value, cmdTime);
        } else if (key === 'fx-l_se' || key === 'fx-r_se') {
          // USC: `name` or `name;volume` where volume is a percent (50 → 0.5).
          const side = key === 'fx-l_se' ? 0 : 1;
          const semi = value.indexOf(';');
          const filename = (semi === -1 ? value : value.slice(0, semi)).trim();
          const volRaw = semi === -1 ? '' : value.slice(semi + 1).split(';')[0];
          const volPct = volRaw.trim() === '' ? 100 : parseInt(volRaw, 10);
          fxSampleName[side] = filename || null;
          fxSampleVolume[side] = Number.isFinite(volPct) ? volPct / 100 : 1;
        } else if (key === 'lane_toggle') {
          pushLaneToggle(camera, value, cmdTime, currentBPM);
        } else if (key === 'laserrange_l' || key === 'laserrange_r') {
          // KSH wide laser: `laserrange_l=2x` (default 1x). Doubles range to [-0.5, 1.5].
          const side = key === 'laserrange_l' ? 0 : 1;
          const m = /([0-9]+(?:\.[0-9]+)?)/.exec(value);
          const w = m ? parseFloat(m[1]) : 1;
          laserRange[side] = w > 0 ? w : 1;
          if (activeLasers[side]) activeLasers[side]!.wide = laserRange[side];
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
      // Lane spin is appended to the two laser characters: `0-@(192`, `o-@<96;90`, `1-S<192`.
      let laserPart = parts[2];
      let spinSuffix = '';
      if (laserPart.length > 2) {
        spinSuffix = laserPart.slice(2);
        laserPart = laserPart.slice(0, 2);
      }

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
            const note: Note = { time: tickTime, lane, duration: 0 };
            const sampleName = fxSampleName[fx];
            if (sampleName) {
              note.sample = sampleName;
              note.sampleVolume = fxSampleVolume[fx];
            }
            notes.push(note);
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
          // The suffix belonged to the segment that just ended. Do not let it
          // ride onto the next laser.
          pendingSpin[side] = null;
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
              activeLasers[side] = { points: [], side: side as 0 | 1, wide: laserRange[side] };
            }
            const prevTime = lastValueTickTime[side];
            const continuedBefore = hadContinuationSinceLastValue[side];
            const isAdjacentTickSlam = !continuedBefore
              && prevTime !== null
              && activeLaserValues[side] !== null
              && val !== activeLaserValues[side];
            const pointTime = isAdjacentTickSlam ? prevTime : tickTime;
            const points = activeLasers[side]!.points;
            if (pendingSpin[side] && points.length > 0) {
              const prev = points[points.length - 1];
              const next = { time: pointTime, value: val };
              // Spins only ride on slam segments (USC copies spin onto flag_Instant).
              if (isSlamSegment(prev, next, pendingSpinBpm[side])) {
                pushSpin(camera, pendingSpin[side]!, pendingSpinTime[side], pendingSpinBpm[side]);
              }
              pendingSpin[side] = null;
            }
            points.push({ time: pointTime, value: val, continuedBefore });
            activeLaserValues[side] = val;
            lastValueTickTime[side] = tickTime;
            hadContinuationSinceLastValue[side] = false;
            if (spinSuffix) {
              const parsed = parseLaneSpin(spinSuffix);
              if (parsed) {
                pendingSpin[side] = parsed;
                pendingSpinTime[side] = tickTime;
                pendingSpinBpm[side] = currentBPM;
              }
            }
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
          case 'ver': {
            const ver = parseKshVer(value);
            camera.ver = ver;
            camera.legacyZoomClamp = ver == null || ver < 167;
            break;
          }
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


  // Close remaining holds
  for (const [lane, startTime] of activeHolds) {
    notes.push({ time: startTime, lane, duration: currentTime - startTime });
  }

  // Sort notes by time
  notes.sort((a, b) => a.time - b.time);
  camera.spins.sort((a, b) => a.time - b.time);

  return { meta, notes, lasers, bpmChanges, camera, bars };
}
