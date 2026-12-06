// Gameplay camera. Ports USC Main/src/Camera.cpp (Tick, SetTargetRoll, SetSpin,
// SetXOffsetBounce, PitchScaleFunc, GetZoomedTransform) and the KSH graph in
// Beatmap/src/LineGraph.cpp + BeatmapFromKSH.cpp.
//
// Where USC and EXCEED GEAR / the KSH spec differ, EG wins:
// - Spins start when the slam reaches the judgement line. USC starts them only
//   inside OnLaserSlamHit, so a missed slam never spins.
// - `@<` / `@>` honour the optional max-degree parameter (default 60). USC
//   ignores it and uses Swing(), whose peak is ~58°.
// - `@(192;N` / `@)192;N` honour N rotations (default 1). USC always spins once.
// - `S<` / `S>` default to amplitude 250, frequency 3, decay order 2 when the
//   parameters are omitted. USC's parser requires them.
// - Deprecated tilt names `big` and `keep` map to bigger and keep_bigger.
//   USC treats both as manual tilt of 0.
// - `center_split` is a float (spec). USC truncates with atol.
// - Half-spin is the spec name. USC calls the same `@<` `@>` event "Quarter"
//   and the `S<` `S>` swing "Bounce".
// - Pre-167 charts clamp zoom to [-300, 300] (spec). USC does not.
// - Camera-shake yaw from CameraShake is applied. Background spin (m_bgSpin)
//   is not: it drives USC's background shader, not the highway.
//
// Roll speeds are USC's current (KSH ver >= 121) speeds. Older charts used a
// relaxation time 2/3 as long; that variant is not reproduced.

import { isSlamSegment } from './laserEngine';
// Pitch uses USC's post-168 unit (15°). The pre-168 7° unit is not reproduced.

export const ZOOM_POW = 1.65;
/** USC MAX_ROLL_ANGLE. 1.0 roll unit = 360°. Full laser tilt is 10°. */
export const MAX_ROLL_ANGLE = 10 / 360;
export const PITCH_UNIT = 180 / 12;
/** Crit-line / highway roll speed multiplier from Camera::Tick (`rollSpeed`). */
export const ROLL_SPEED = 4;
export const ROLL_IGNORE_SEC = 0.1;
export const SLAM_DURATION_SEC = 0.1;
/**
 * Length of the track-origin vector from USC GetOriginTransform at zero
 * pitch offset and roll (landscape). Used to turn zoom_bottom into a
 * translateZ that matches GetZoomedTransform's distance change.
 */
export const TRACK_ORIGIN_DIST = 1.2560228277150243;
/** KSH zoom_side coefficient from Camera::Tick: ((5*100)/(6*116))/2. */
export const ZOOM_SIDE_COEFF = (5 * 100) / (6 * 116) / 2;
/** Natural peak of USC Swing(), in degrees. EG half-spins scale this to the chart's max degree. */
export const USC_SWING_PEAK_DEG = 58.00173541898682;

export interface GraphPoint {
  time: number;
  /** Value the segment leading into this point arrives at (slam start). */
  start: number;
  /** Value held from this point onward (slam end). */
  end: number;
}

export type TiltMode = 0 | 1 | 2 | 3 | 4;

export interface TiltEvent {
  time: number;
  /** 0 zero, 1 normal, 2 bigger, 3 biggest, 4 manual. Matches TrackRollBehaviour & 0x7. */
  mode: TiltMode;
  keep: boolean;
}

export type SpinKind = 'full' | 'half' | 'swing';

export interface SpinEvent {
  time: number;
  kind: SpinKind;
  /** -1 left / clockwise, +1 right / counterclockwise. USC sign. */
  direction: -1 | 1;
  /** Notated length in milliseconds (192 = one 4/4 measure). Swing playback uses half of this, matching SetXOffsetBounce. */
  durationMs: number;
  /** Full spin only. Default 1. */
  rotations: number;
  /** Half spin only. Default 60 (EG). */
  maxDegrees: number;
  /** Swing amplitude. Default 250. */
  amplitude: number;
  /** Swing repetitions. Default 3. */
  frequency: number;
  /** Swing decay order 0..2. Default 2. */
  decay: number;
}

export interface CameraChart {
  /** Parsed `ver` integer, or null when the chart omits it (legacy). */
  ver: number | null;
  /** ver missing or < 167: zoom integers clamp to [-300, 300]. */
  legacyZoomClamp: boolean;
  zoomTop: GraphPoint[];
  zoomBottom: GraphPoint[];
  zoomSide: GraphPoint[];
  centerSplit: GraphPoint[];
  /** Manual tilt in USC roll units (ksh float * -10/360). */
  manualTilt: GraphPoint[];
  tilts: TiltEvent[];
  spins: SpinEvent[];
  /** KSH `lane_toggle`. Each event flips the highway surface, fading over `durationMs`. */
  laneToggles: { time: number; durationMs: number }[];
  seenManual: boolean;
}

export interface HighwayPose {
  /** Added to the base viewing pitch. Positive zoom_top stands the highway up (smaller rotateX). */
  rotateX: number;
  /** Laser / manual / keep roll in degrees. */
  laserRollDeg: number;
  /** Lane spin / half-spin in degrees. Swings do not roll. */
  spinRollDeg: number;
  /** zoom_side shift in pixels (track-width units). */
  zoomSidePx: number;
  /** S< / S> horizontal swing in pixels. */
  swingPx: number;
  /** zoom_bottom dolly, pixels toward the camera. */
  translateZ: number;
  /** Small slam yaw, degrees. */
  shakeDeg: number;
  /** center_split in lane widths (100 in the chart = 1). */
  centerSplit: number;
  perspective: number;
}

export interface LaserView {
  side: 0 | 1;
  points: { time: number; value: number }[];
}

export interface CameraRuntime {
  lastTime: number;
  tiltCursor: number;
  manual: boolean;
  rollKeep: boolean;
  rollIntensity: number;
  oldRollIntensity: number;
  manualSince: number | null;
  manualRecently: boolean;
  critLineRoll: number;
  actualRoll: number;
  targetCrit: number;
  rollKeepTarget: number;
  slowTilt: boolean;
  slamRoll: [number, number];
  rollIgnoreTimer: [number, number];
  /** Timers written this frame are not decremented until the next frame. */
  timerFresh: [boolean, boolean];
  slamFiredAt: [number, number];
  shakeFiredAt: [number, number];
  inBody: [boolean, boolean];
  spinIndex: number;
  spinStart: number;
  spinDuration: number;
  spinKind: SpinKind | 'none';
  spinDirection: number;
  spinRotations: number;
  spinMaxDegrees: number;
  spinAmplitude: number;
  spinFrequency: number;
  spinDecay: number;
  spinRoll: number;
  spinOffset: number;
  shake: number;
  shakeGuard: number;
  /** `${mode}|${keep}` of the last applied tilt. Bound for manual-instant only moves when this changes. */
  tiltKey: string;
  graphCursor: number[];
}

export function emptyCameraChart(): CameraChart {
  return {
    ver: null,
    legacyZoomClamp: true,
    zoomTop: [],
    zoomBottom: [],
    zoomSide: [],
    centerSplit: [],
    manualTilt: [],
    tilts: [],
    spins: [],
    laneToggles: [],
    seenManual: false,
  };
}

export function createCameraRuntime(): CameraRuntime {
  return {
    lastTime: Number.NEGATIVE_INFINITY,
    tiltCursor: 0,
    manual: false,
    rollKeep: false,
    rollIntensity: MAX_ROLL_ANGLE,
    oldRollIntensity: MAX_ROLL_ANGLE,
    manualSince: null,
    manualRecently: false,
    critLineRoll: 0,
    actualRoll: 0,
    targetCrit: 0,
    rollKeepTarget: 0,
    slowTilt: true,
    slamRoll: [0, 0],
    rollIgnoreTimer: [0, 0],
    timerFresh: [false, false],
    slamFiredAt: [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY],
    shakeFiredAt: [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY],
    inBody: [false, false],
    spinIndex: -1,
    spinStart: 0,
    spinDuration: 1,
    spinKind: 'none',
    spinDirection: 0,
    spinRotations: 1,
    spinMaxDegrees: 60,
    spinAmplitude: 250,
    spinFrequency: 3,
    spinDecay: 2,
    spinRoll: 0,
    spinOffset: 0,
    shake: 0,
    shakeGuard: 0,
    tiltKey: '1|0',
    graphCursor: [0, 0, 0, 0, 0],
  };
}

export function parseKshVer(raw: string): number | null {
  const m = /^(\d+)/.exec((raw || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return Number.isFinite(n) ? n : null;
}

/** LineGraph::Insert — a second value at the same time becomes a slam (start stays, end changes). */
export function insertGraph(points: GraphPoint[], time: number, value: number): void {
  const last = points[points.length - 1];
  if (last && last.time === time) {
    last.end = value;
    return;
  }
  points.push({ time, start: value, end: value });
}

/** LineGraph::Extend — hold the current value out to `time` when manual tilt ends. */
export function extendGraph(points: GraphPoint[], time: number): void {
  if (points.length === 0) {
    insertGraph(points, time, 0);
    return;
  }
  let i = points.length - 1;
  while (i > 0 && points[i].time > time) i--;
  if (points[i].time > time) return;
  if (points[i].time === time) return;
  insertGraph(points, time, points[i].end);
}

/** LineGraph::ValueAt. Linear from the previous point's end to the next point's start. */
export function graphValueAt(points: GraphPoint[], time: number, cursor?: { i: number }): number {
  if (points.length === 0) return 0;
  if (time < points[0].time) {
    if (cursor) cursor.i = 0;
    return points[0].start;
  }
  let i = cursor ? cursor.i : 0;
  if (i < 0 || i >= points.length || points[i].time > time) i = 0;
  while (i + 1 < points.length && points[i + 1].time <= time) i++;
  if (cursor) cursor.i = i;
  const prev = points[i];
  const next = points[i + 1];
  if (!next || next.time === prev.time) return prev.end;
  const u = (time - prev.time) / (next.time - prev.time);
  return prev.end + (next.start - prev.end) * u;
}

function firstNumber(raw: string): number {
  const token = (raw || '').trim().split(';')[0];
  const n = Number(token);
  return Number.isFinite(n) ? n : 0;
}

export function pushZoom(
  chart: CameraChart,
  key: 'zoom_top' | 'zoom_bottom' | 'zoom_side',
  raw: string,
  time: number,
): void {
  let n = Math.trunc(firstNumber(raw));
  if (chart.legacyZoomClamp) n = Math.max(-300, Math.min(300, n));
  const dest = key === 'zoom_top' ? chart.zoomTop : key === 'zoom_bottom' ? chart.zoomBottom : chart.zoomSide;
  insertGraph(dest, time, n / 100);
}

export function pushCenterSplit(chart: CameraChart, raw: string, time: number): void {
  insertGraph(chart.centerSplit, time, firstNumber(raw) / 100);
}

/**
 * tilt= modes. `big` / `keep` are the deprecated KSM names (EG spec).
 * A numeric value is manual tilt, in units where 1 = -10°.
 */
export function pushTilt(chart: CameraChart, raw: string, time: number): void {
  const original = (raw || '').trim();
  let body = original;
  let keep = false;
  if (body.startsWith('keep_')) {
    keep = true;
    body = body.slice(5);
  } else if (body === 'keep') {
    keep = true;
    body = 'bigger';
  }
  if (body === 'big') body = 'bigger';

  const modes: Record<string, TiltMode> = {
    zero: 0,
    normal: 1,
    bigger: 2,
    biggest: 3,
  };
  const named = modes[body];
  if (named === undefined) {
    const rotation = firstNumber(original) * -(10 / 360);
    insertGraph(chart.manualTilt, time, rotation);
    chart.seenManual = true;
    chart.tilts.push({ time, mode: 4, keep: false });
    return;
  }
  if (chart.seenManual) extendGraph(chart.manualTilt, time);
  chart.tilts.push({ time, mode: named, keep });
}

export interface ParsedLaneSpin {
  kind: SpinKind;
  direction: -1 | 1;
  length192: number;
  rotations: number;
  maxDegrees: number;
  amplitude: number;
  frequency: number;
  decay: number;
}

/** Parse a lane-spin suffix (`@(192`, `@<192;90`, `S<192;500;3;2`, also `S(` / `S)`). */
export function parseLaneSpin(suffix: string): ParsedLaneSpin | null {
  const s = (suffix || '').trim();
  if (s.length < 3) return null;
  const head = s[0];
  const dirCh = s[1];
  if (head !== '@' && head !== 'S') return null;
  if (dirCh !== '(' && dirCh !== ')' && dirCh !== '<' && dirCh !== '>') return null;
  const direction: -1 | 1 = dirCh === '(' || dirCh === '<' ? -1 : 1;
  const rest = s.slice(2);
  const parts = rest.split(';');
  const length192 = parseInt(parts[0], 10);
  if (!Number.isFinite(length192)) return null;

  if (head === 'S') {
    return {
      kind: 'swing',
      direction,
      length192,
      rotations: 1,
      maxDegrees: 60,
      amplitude: parts.length > 1 && parts[1] !== '' ? parseInt(parts[1], 10) || 250 : 250,
      frequency: parts.length > 2 && parts[2] !== '' ? parseInt(parts[2], 10) || 0 : 3,
      decay: parts.length > 3 && parts[3] !== '' ? parseInt(parts[3], 10) || 0 : 2,
    };
  }
  if (dirCh === '<' || dirCh === '>') {
    const maxDegrees = parts.length > 1 && parts[1] !== '' ? parseFloat(parts[1]) : 60;
    return {
      kind: 'half',
      direction,
      length192,
      rotations: 1,
      maxDegrees: Number.isFinite(maxDegrees) ? maxDegrees : 60,
      amplitude: 250,
      frequency: 3,
      decay: 2,
    };
  }
  const rotations = parts.length > 1 && parts[1] !== '' ? parseInt(parts[1], 10) : 1;
  return {
    kind: 'full',
    direction,
    length192,
    rotations: Number.isFinite(rotations) && rotations > 0 ? rotations : 1,
    maxDegrees: 60,
    amplitude: 250,
    frequency: 3,
    decay: 2,
  };
}

/** `(length/192) * beat * 4`, matching Camera::SetSpin. */
export function spinLengthToMs(length192: number, bpm: number): number {
  const beat = 60000 / Math.max(1, bpm);
  return (length192 / 192) * beat * 4;
}

export function pushSpin(chart: CameraChart, spin: ParsedLaneSpin, time: number, bpm: number): void {
  const event: SpinEvent = {
    time,
    kind: spin.kind,
    direction: spin.direction,
    durationMs: Math.max(1, spinLengthToMs(spin.length192, bpm)),
    rotations: spin.rotations,
    maxDegrees: spin.maxDegrees,
    amplitude: spin.amplitude,
    frequency: spin.frequency,
    decay: spin.decay,
  };
  // One suffix can sit on a tick where both lasers start a slam. USC calls
  // SetSpin twice with the same arguments; one event is the same camera.
  const prev = chart.spins[chart.spins.length - 1];
  if (
    prev &&
    prev.time === event.time &&
    prev.kind === event.kind &&
    prev.direction === event.direction &&
    prev.durationMs === event.durationMs
  ) {
    return;
  }
  chart.spins.push(event);
}

/** `lane_toggle=<192nds>`. Duration matches Camera::SetSpin's measure conversion. */
export function pushLaneToggle(chart: CameraChart, raw: string, time: number, bpm: number): void {
  const length192 = parseInt((raw || '').trim(), 10);
  if (!Number.isFinite(length192) || length192 <= 0) return;
  chart.laneToggles.push({ time, durationMs: Math.max(1, spinLengthToMs(length192, bpm)) });
}

/**
 * Highway-surface hide amount, 0 visible .. 1 hidden.
 * USC `Track::SetLaneHide`: each event reverses the fade. Speed is ±1/duration,
 * and a new event reverses from wherever the fade currently is.
 */
export function laneHideAt(events: { time: number; durationMs: number }[], time: number): number {
  let value = 0;
  let speedPerMs = 0;
  let cursor = 0;
  let hideNext = true;
  for (const ev of events) {
    if (ev.time > time) break;
    value = Math.max(0, Math.min(1, value + speedPerMs * (ev.time - cursor)));
    cursor = ev.time;
    speedPerMs = (hideNext ? 1 : -1) / Math.max(1, ev.durationMs);
    hideNext = !hideNext;
  }
  return Math.max(0, Math.min(1, value + speedPerMs * (time - cursor)));
}

/** USC Scoring::GetLaserPosition. Left contributes -pos, right contributes 1-pos. */
export function laserRollContribution(side: 0 | 1, pos: number): number {
  return side === 0 ? -pos : 1 - pos;
}

/** USC PitchScaleFunc. `input` is zoom_top/100. Landscape coefficients (aspect >= 1). */
export function pitchScale(input: number, portrait = false): number {
  const kLower = -4;
  const kUpper = 5.59;
  const uLower = portrait ? -2.8195 : -3.05;
  const uUpper = portrait ? 4.675 : 4.75;
  let x = input;
  let rot = 0;
  const dir = x < 0 ? -1 : 1;
  if (dir === -1) {
    while (x < -12) {
      x += 24;
      rot++;
    }
  } else {
    while (x > 12) {
      x -= 24;
      rot++;
    }
  }
  let scaled: number;
  if (x < kLower) scaled = -(-(x - kLower) / (12 + kLower)) * (12 + uLower) + uLower;
  else if (x < 0) scaled = (x / kLower) * uLower;
  else if (x < kUpper) scaled = (x / kUpper) * uUpper;
  else scaled = ((x - kUpper) / (12 - kUpper)) * (12 - uUpper) + uUpper;
  return rot * dir * 24 + scaled;
}

export function dampedSin(t: number, amplitude: number, frequency: number, decay: number): number {
  return amplitude * Math.exp(-decay * t) * Math.sin(frequency * 2 * t * Math.PI);
}

/** USC Swing(): one damped cycle peaking near 58°. */
export function swingRoll(time: number): number {
  return dampedSin(time, 120 / 360, 1, 3.5);
}

function fullSpinRoll(time: number, dir: number, rotations: number): number {
  const TSPIN = 0.75 / 2;
  const TRECOV = 0.75 / 2;
  if (time <= TSPIN) return -dir * rotations * ((TSPIN - time) / TSPIN);
  if (time < TSPIN + TRECOV) return swingRoll((time - TSPIN) / TRECOV) * 0.25 * dir;
  return 0;
}

function lerpTo(current: number, target: number, speed: number, dt: number): number {
  const change = dt * speed;
  if (target < current) return Math.max(current - change, target);
  return Math.min(current + change, target);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

interface SideSample {
  output: number;
  inBody: boolean;
  terminalSlam: { time: number; tail: number } | null;
  shakeSlam: { time: number; delta: number } | null;
}

function sampleSide(lasers: LaserView[], side: 0 | 1, time: number, beatMs: number, bpmAt: (t: number) => number): SideSample {
  let output = 0;
  let inBody = false;
  let terminalSlam: SideSample['terminalSlam'] = null;
  let shakeSlam: SideSample['shakeSlam'] = null;
  const windowMs = Math.max(200, beatMs);

  for (const seg of lasers) {
    if (seg.side !== side || seg.points.length < 2) continue;
    const pts = seg.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const slam = isSlamSegment(a, b, bpmAt(a.time));
      const isLast = i === pts.length - 2;
      if (slam) {
        if (time >= a.time && time - a.time <= windowMs) {
          if (!shakeSlam || a.time >= shakeSlam.time) shakeSlam = { time: a.time, delta: b.value - a.value };
        }
        if (isLast) {
          if (time >= a.time && time - a.time <= windowMs) {
            if (!terminalSlam || a.time >= terminalSlam.time) {
              terminalSlam = { time: a.time, tail: laserRollContribution(side, b.value) };
            }
          }
          continue;
        }
        // Hold the pre-slam position until the following segment takes over.
        if (time >= a.time && time <= b.time) {
          inBody = true;
          output = laserRollContribution(side, a.value);
        }
        continue;
      }
      // The interval that ends the laser is inclusive so the last sample is still "in".
      // A following interval owns the shared endpoint.
      const endOk = isLast ? time <= b.time : time < b.time;
      if (time >= a.time && endOk) {
        inBody = true;
        const span = b.time - a.time;
        const u = span <= 0 ? 1 : Math.max(0, Math.min(1, (time - a.time) / span));
        output = laserRollContribution(side, a.value + (b.value - a.value) * u);
      }
    }
  }

  if (!inBody) {
    let bestT = Infinity;
    let best: number | null = null;
    for (const seg of lasers) {
      if (seg.side !== side || seg.points.length < 1) continue;
      const st = seg.points[0].time;
      if (st > time && st - time <= beatMs * 2 && st < bestT) {
        bestT = st;
        best = laserRollContribution(side, seg.points[0].value);
      }
    }
    if (best !== null) output = best;
  }

  return { output, inBody, terminalSlam, shakeSlam };
}

function playbackDuration(spin: SpinEvent): number {
  // SetXOffsetBounce stores half the notated length ("since * 2 and stuff").
  return spin.kind === 'swing' ? spin.durationMs * 0.5 : spin.durationMs;
}

function syncSpin(rt: CameraRuntime, chart: CameraChart, time: number): void {
  let best = -1;
  for (let i = 0; i < chart.spins.length; i++) {
    const s = chart.spins[i];
    const dur = playbackDuration(s);
    if (time >= s.time && time < s.time + dur * 2) best = i;
  }
  if (best < 0) {
    rt.spinIndex = -1;
    rt.spinKind = 'none';
    rt.spinRoll = 0;
    rt.spinOffset = 0;
    return;
  }
  if (rt.spinIndex !== best) {
    const s = chart.spins[best];
    rt.spinIndex = best;
    rt.spinStart = s.time;
    rt.spinDuration = Math.max(1, playbackDuration(s));
    rt.spinKind = s.kind;
    rt.spinDirection = s.direction;
    rt.spinRotations = s.rotations;
    rt.spinMaxDegrees = s.maxDegrees;
    rt.spinAmplitude = s.amplitude;
    rt.spinFrequency = s.frequency;
    rt.spinDecay = s.decay;
  }
  const progress = (time - rt.spinStart) / rt.spinDuration;
  if (progress >= 2 || progress < 0) {
    rt.spinRoll = 0;
    rt.spinOffset = 0;
    return;
  }
  const clamped = Math.min(progress, 2);
  if (rt.spinKind === 'full') {
    rt.spinRoll = fullSpinRoll(clamped / 2, rt.spinDirection, rt.spinRotations);
    rt.spinOffset = 0;
  } else if (rt.spinKind === 'half') {
    const scale = rt.spinMaxDegrees / USC_SWING_PEAK_DEG;
    rt.spinRoll = swingRoll(clamped / 2) * rt.spinDirection * scale;
    rt.spinOffset = 0;
  } else if (rt.spinKind === 'swing') {
    const decay = rt.spinDecay === 0 ? 0 : rt.spinDecay === 1 ? 1.5 : 3;
    rt.spinRoll = 0;
    rt.spinOffset = dampedSin(clamped / 2, rt.spinAmplitude / 250, rt.spinFrequency / 2, decay) * rt.spinDirection;
  }
}

function applyTiltEvent(rt: CameraRuntime, ev: TiltEvent): void {
  const wasManual = rt.manual;
  const prevIntensity = rt.rollIntensity;
  const key = `${ev.mode}|${ev.keep ? 1 : 0}`;
  rt.rollKeep = ev.keep;
  if (ev.mode === 4) {
    rt.manual = true;
  } else {
    rt.manual = false;
    rt.rollIntensity = ev.mode === 0 ? 0 : MAX_ROLL_ANGLE * (1 + 0.75 * (ev.mode - 1));
  }
  if (rt.rollIntensity !== prevIntensity) rt.oldRollIntensity = prevIntensity;
  if (rt.manual !== wasManual) rt.manualRecently = true;
  // USC only moves m_lastTrackRollBehaviourChange when the roll value changes,
  // so a later manual slam stays "after" the moment manual mode was entered.
  if (key !== rt.tiltKey) {
    rt.tiltKey = key;
    rt.manualSince = ev.time;
  }
}

function manualIsInstant(chart: CameraChart, since: number | null, time: number): boolean {
  if (since == null) return false;
  for (const p of chart.manualTilt) {
    if (p.time <= since) continue;
    if (p.start === p.end) return false;
    return p.time <= time;
  }
  return false;
}

export interface CameraStepInput {
  timeMs: number;
  dtSec: number;
  beatMs: number;
  lasers: LaserView[];
  bpmAt?: (time: number) => number;
  trackWidthPx?: number;
  perspectivePx?: number;
  /** Base viewing pitch before zoom_top. The highway was tuned at 56°. */
  basePitchDeg?: number;
}

/**
 * One frame of Camera::Tick plus the Game::Render roll hand-off.
 * `dtSec` is real time (roll speed). Spin progress uses chart time.
 */
export function stepCamera(rt: CameraRuntime, chart: CameraChart, input: CameraStepInput): HighwayPose {
  const time = input.timeMs;
  const dt = Math.min(0.1, Math.max(0, input.dtSec || 0));
  const beatMs = Math.max(1, input.beatMs || 500);
  const trackW = input.trackWidthPx ?? 360;
  const perspective = input.perspectivePx ?? 620;
  const basePitch = input.basePitchDeg ?? 56;
  const bpmAt = input.bpmAt ?? (() => 60000 / beatMs);

  if (Number.isFinite(rt.lastTime) && time < rt.lastTime - 50) {
    const fresh = createCameraRuntime();
    Object.assign(rt, fresh);
  }

  while (rt.tiltCursor < chart.tilts.length && chart.tilts[rt.tiltCursor].time <= time) {
    applyTiltEvent(rt, chart.tilts[rt.tiltCursor]);
    rt.tiltCursor++;
  }

  const samples: [SideSample, SideSample] = [
    sampleSide(input.lasers, 0, time, beatMs, bpmAt),
    sampleSide(input.lasers, 1, time, beatMs, bpmAt),
  ];

  let shakeAdd = 0;
  for (let s = 0; s < 2; s++) {
    const slam = samples[s].terminalSlam;
    if (slam && slam.time > rt.slamFiredAt[s]) {
      rt.slamRoll[s] = slam.tail;
      rt.rollIgnoreTimer[s] = ROLL_IGNORE_SEC + SLAM_DURATION_SEC;
      rt.timerFresh[s] = true;
      rt.slamFiredAt[s] = slam.time;
    } else if (rt.inBody[s] && !samples[s].inBody) {
      rt.rollIgnoreTimer[s] = ROLL_IGNORE_SEC;
      rt.timerFresh[s] = true;
    }
    rt.inBody[s] = samples[s].inBody;

    const sh = samples[s].shakeSlam;
    if (sh && sh.time > rt.shakeFiredAt[s] && rt.shakeGuard <= 0) {
      shakeAdd = -sh.delta;
      rt.shakeFiredAt[s] = sh.time;
    }
  }

  // Game::Render reads the timers before Tick decrements them.
  const shown: [number, number] = [0, 0];
  const output: [number, number] = [0, 0];
  for (let s = 0; s < 2; s++) {
    const ignored = rt.rollIgnoreTimer[s] > 0;
    shown[s] = ignored ? rt.slamRoll[s] : samples[s].output;
    output[s] = ignored ? 0 : samples[s].output;
  }
  rt.slowTilt = (shown[0] === -1 && shown[1] === 1) || (shown[0] === 0 && shown[1] === 0);

  const targetSum = output[0] + output[1];
  const slamTotal = rt.slamRoll[0] + rt.slamRoll[1];
  rt.targetCrit = clamp(targetSum + slamTotal, -1, 1) * MAX_ROLL_ANGLE;
  const keepSample = clamp(targetSum, -1, 1);
  const keepRoll = rt.rollKeepTarget;
  if (!rt.rollKeep || keepRoll === 0 || (Math.sign(keepRoll) === Math.sign(keepSample) && Math.abs(keepRoll) < Math.abs(keepSample))) {
    rt.rollKeepTarget = keepSample;
  }

  let critSpeed = MAX_ROLL_ANGLE * ROLL_SPEED;
  if (rt.slowTilt) {
    critSpeed /= Math.abs(rt.critLineRoll) > MAX_ROLL_ANGLE * 0.1 ? 4 : 8;
  }
  rt.critLineRoll = lerpTo(rt.critLineRoll, rt.targetCrit, critSpeed, dt);

  const pLaneTilt = graphValueAt(chart.manualTilt, time, { i: rt.graphCursor[4] });
  rt.graphCursor[4] = graphCursorIndex(chart.manualTilt, time, rt.graphCursor[4]);
  const instant = rt.manual && manualIsInstant(chart, rt.manualSince, time);

  let actualTarget = 0;
  if (rt.manual) {
    if (instant) rt.actualRoll = pLaneTilt;
    actualTarget = pLaneTilt;
  } else if (rt.rollKeep) {
    actualTarget = rt.rollKeepTarget * rt.rollIntensity;
  } else {
    actualTarget = (rt.critLineRoll / MAX_ROLL_ANGLE) * rt.rollIntensity;
  }

  let highwaySpeed = MAX_ROLL_ANGLE * ROLL_SPEED * Math.max(rt.rollIntensity, rt.oldRollIntensity) / MAX_ROLL_ANGLE;
  if (highwaySpeed === 0 || rt.manual || rt.manualRecently) {
    highwaySpeed = MAX_ROLL_ANGLE * ROLL_SPEED * 2.5;
  }
  if (rt.manual || rt.manualRecently) {
    const delta = Math.abs(rt.actualRoll - actualTarget) - MAX_ROLL_ANGLE;
    if (delta > 0) highwaySpeed *= 1 + (delta * 360) / 2.5;
  }
  if (!instant) rt.actualRoll = lerpTo(rt.actualRoll, actualTarget, highwaySpeed, dt);
  if (rt.manualRecently) rt.manualRecently = rt.actualRoll !== actualTarget;

  // Camera::Tick timer bookkeeping. A timer armed this frame waits until the next Tick.
  for (let s = 0; s < 2; s++) {
    if (rt.timerFresh[s]) {
      rt.timerFresh[s] = false;
      continue;
    }
    rt.rollIgnoreTimer[s] -= dt;
    if (rt.rollIgnoreTimer[s] <= ROLL_IGNORE_SEC) rt.slamRoll[s] = 0;
  }

  syncSpin(rt, chart, time);

  if (shakeAdd !== 0 && rt.shakeGuard <= 0) {
    rt.shake += shakeAdd;
    rt.shakeGuard = 1 / 60;
  } else if (rt.shake !== 0) {
    const dec = 0.2 * (dt / (1 / 60));
    const mag = Math.max(Math.abs(rt.shake) - dec, 0);
    rt.shake = mag * Math.sign(rt.shake);
  }
  rt.shakeGuard -= dt;

  const cursorOf = (idx: number, points: GraphPoint[]) => {
    const holder = { i: rt.graphCursor[idx] };
    const value = graphValueAt(points, time, holder);
    rt.graphCursor[idx] = holder.i;
    return value;
  };
  // manual cursor already advanced; don't double-step index 4.
  const zoomBottom = cursorOf(1, chart.zoomBottom);
  const zoomTop = cursorOf(0, chart.zoomTop);
  const zoomSide = cursorOf(2, chart.zoomSide);
  const centerSplit = cursorOf(3, chart.centerSplit);

  const pitchDeg = pitchScale(zoomTop) * PITCH_UNIT;
  let translateZ = zoomBottomTranslateZ(zoomBottom, perspective);
  // Near clamp keeps zoom_bottom from pushing the highway through the camera.
  // The far clamp stays past zoom_bottom=-300 (about -2.8× perspective) so
  // chart values of -200, which are common, keep the USC dolly distance.
  translateZ = clamp(translateZ, -perspective * 3.2, perspective * 0.82);

  rt.lastTime = time;

  return {
    rotateX: basePitch - pitchDeg,
    laserRollDeg: rt.actualRoll * 360,
    spinRollDeg: rt.spinRoll * 360,
    zoomSidePx: zoomSide * ZOOM_SIDE_COEFF * trackW,
    swingPx: rt.spinOffset * trackW,
    translateZ,
    shakeDeg: rt.shake,
    centerSplit,
    perspective,
  };
}

function graphCursorIndex(points: GraphPoint[], time: number, from: number): number {
  const holder = { i: from };
  graphValueAt(points, time, holder);
  return holder.i;
}

/** USC GetZoomedTransform distance change, as a CSS translateZ (positive = closer). */
export function zoomBottomTranslateZ(pLaneZoom: number, perspectivePx: number): number {
  const zoomAmt = pLaneZoom <= 0
    ? Math.pow(ZOOM_POW, -pLaneZoom) - 1
    : TRACK_ORIGIN_DIST * (Math.pow(ZOOM_POW, -Math.pow(pLaneZoom, 1.35)) - 1);
  return -perspectivePx * (zoomAmt / TRACK_ORIGIN_DIST);
}

/**
 * Inner highway transform: pitch, zoom and the small laser bank.
 * Spin is NOT in here. A 3D roll of a 90°+ angle turns the plane edge-on.
 * USC rolls the track around the vertical axis through the crit line after
 * the track is laid into the view, so the lane stays face-up. That is a
 * screen-space rotation of the projected highway — see `spinTransformCss`.
 */
export function highwayTransformCss(pose: HighwayPose): string {
  const x = pose.zoomSidePx + pose.swingPx;
  return `rotateY(${pose.shakeDeg}deg) rotateZ(${pose.laserRollDeg}deg) translateX(${x}px) translateZ(${pose.translateZ}px) rotateX(${pose.rotateX}deg)`;
}

/** 2D spin of the already-projected highway around the judgement line. */
export function spinTransformCss(pose: HighwayPose): string {
  return `rotate(${pose.spinRollDeg}deg)`;
}

/** Nemsys stays on the judgement line: laser roll, zoom and pitch, not the lane spin or swing. */
export function nemsysTransformCss(pose: HighwayPose): string {
  return `translateX(-50%) rotateY(${pose.shakeDeg}deg) rotateZ(${pose.laserRollDeg}deg) translateX(${pose.zoomSidePx}px) translateZ(${pose.translateZ}px) rotateX(${pose.rotateX}deg)`;
}

export interface ProjectedPoint {
  x: number;
  y: number;
  scale: number;
}

/**
 * Project a point on the highway plane.
 * `yUp` is pixels up the highway from the judgement-line pivot.
 * `usc`: pitch and laser-bank in 3D, then spin the projected point in the
 * screen plane (the lane stays face-up).
 * `legacy`: roll laser+spin in the flat plane before pitching. A 90° spin
 * then sits 2400px off to the side.
 */
export function projectHighwayPoint(
  pose: HighwayPose,
  x: number,
  yUp: number,
  order: 'usc' | 'legacy' = 'usc',
): ProjectedPoint {
  let px = x;
  let py = -yUp;
  let pz = 0;
  const pitch = (pose.rotateX * Math.PI) / 180;
  const bank = ((order === 'legacy' ? pose.laserRollDeg + pose.spinRollDeg : pose.laserRollDeg) * Math.PI) / 180;
  const applyX = () => {
    const c = Math.cos(pitch);
    const s = Math.sin(pitch);
    const y = py * c - pz * s;
    const z = py * s + pz * c;
    py = y;
    pz = z;
  };
  const applyBank = () => {
    const c = Math.cos(bank);
    const s = Math.sin(bank);
    const nx = px * c - py * s;
    const ny = px * s + py * c;
    px = nx;
    py = ny;
  };
  if (order === 'legacy') {
    applyBank();
    applyX();
  } else {
    applyX();
    pz += pose.translateZ;
    px += pose.zoomSidePx + pose.swingPx;
    applyBank();
  }
  const denom = pose.perspective - pz;
  const scale = denom === 0 ? 0 : pose.perspective / denom;
  let sx = px * scale;
  let sy = py * scale;
  if (order === 'usc' && pose.spinRollDeg) {
    const a = (pose.spinRollDeg * Math.PI) / 180;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const rx = sx * c - sy * s;
    const ry = sx * s + sy * c;
    sx = rx;
    sy = ry;
  }
  return { x: sx, y: sy, scale };
}
