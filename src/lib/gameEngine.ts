// SDVX-style rhythm game engine

import { Chart, Note } from './kshParser';
import { GaugeType } from './settings';

export type Judgment = 'S-CRITICAL' | 'CRITICAL' | 'NEAR' | 'ERROR';

export type NoteCategory = 'CHIP' | 'LONG' | 'TSUMAMI';

export interface JudgmentResult {
  judgment: Judgment;
  note: Note;
  time: number;
  lane: number;
}

// Per-category judgment counts
export interface CategoryJudgments {
  'S-CRITICAL': number;
  'CRITICAL': number;
  'NEAR': number;
  'ERROR': number;
}

export function emptyCategoryJudgments(): CategoryJudgments {
  return { 'S-CRITICAL': 0, 'CRITICAL': 0, 'NEAR': 0, 'ERROR': 0 };
}

/**
 * USC-style pre-computed gauge parameters, scaled by chart density.
 * Gauge operates in 0.0–1.0 range internally (displayed as 0–100%).
 */
export interface GaugeParams {
  shortGaugeGain: number;   // gain per chip critical hit
  tickGaugeGain: number;    // gain per hold/laser tick hit
  nearGaugeGain: number;    // gain per chip near hit
  shortMissDrain: number;   // loss per chip miss
  longMissDrain: number;    // loss per hold/laser tick miss
  startGauge: number;       // 0.0 or 1.0
  clearThreshold: number;   // 0.70 for effective
  failOnZero: boolean;
}

export interface GameState {
  score: number;
  exScore: number;
  combo: number;
  maxCombo: number;
  judgments: { 'S-CRITICAL': number; 'CRITICAL': number; 'NEAR': number; 'ERROR': number };
  // Per-category breakdowns
  chipJudgments: CategoryJudgments;
  longJudgments: CategoryJudgments;
  tsumamiJudgments: CategoryJudgments;
  noteStates: Map<number, 'hit' | 'miss'>;
  activeHolds: Set<number>;
  lastJudgment: JudgmentResult | null;
  gauge: number; // 0–100 for display
  gaugeType: GaugeType;
  arsFallback: GaugeType | null;
  gaugeParams: GaugeParams;
  // Early/late tracking (negative = early, positive = late)
  earlyCount: number;
  lateCount: number;
  timingDeviations: number[]; // all timing deviations in ms for mean calculation
  // USC-style hold tick accumulators per note index (ms accumulated since last tick)
  holdTickAccum: Map<number, number>;
  // USC-style laser tick accumulators per side (ms accumulated since last scoring tick)
  laserTickAccum: [number, number];
}

// SDVX timing windows (ms)
export const TIMING_WINDOWS = {
  'S-CRITICAL': 21.5,
  'CRITICAL': 46,
  'NEAR': 92,
  'ERROR': 150,
};

// Score weights
const SCORE_WEIGHTS: Record<Judgment, number> = {
  'S-CRITICAL': 1.0,
  'CRITICAL': 1.0,
  'NEAR': 0.5,
  'ERROR': 0,
};

// EX score weights
const EX_WEIGHTS: Record<Judgment, number> = {
  'S-CRITICAL': 2,
  'CRITICAL': 2,
  'NEAR': 1,
  'ERROR': 0,
};

/**
 * USC BPM-based tick interval (Scoring.cpp m_CalculateTicks).
 * tickNoteValue = (16 / pow(2, max(floor(log2(bpm)) - 7, 0)))
 * tickInterval = wholeNoteLength / tickNoteValue
 * wholeNoteLength = 4 * (60000 / bpm)
 */
export function calculateTickIntervalMs(bpm: number): number {
  const effectiveBpm = Math.max(1, bpm);
  const offset = Math.pow(2, Math.max(Math.floor(Math.log2(effectiveBpm)) - 7, 0));
  const tickNoteValue = 16 / offset;
  const wholeNoteLength = 4 * (60000 / effectiveBpm);
  return wholeNoteLength / tickNoteValue;
}

/** Get the BPM at a given time from chart's bpmChanges. */
function getBpmAtTime(chart: Chart, time: number): number {
  let bpm = 120;
  for (const bc of chart.bpmChanges) {
    if (bc.time <= time) bpm = bc.bpm;
    else break;
  }
  return bpm;
}

/**
 * Count singles (chips) and ticks (hold ticks + laser ticks) from chart,
 * matching USC's MapTotals calculation with BPM-based tick intervals.
 */
export function countMapTotals(chart: Chart): { numSingles: number; numTicks: number } {
  let numSingles = 0;
  let numTicks = 0;

  for (const note of chart.notes) {
    if (note.duration <= 0) {
      numSingles++;
    } else {
      // Hold ticks using USC's m_CalculateHoldTicks logic
      const bpm = getBpmAtTime(chart, note.time);
      const tickInterval = calculateTickIntervalMs(bpm);
      let tickpos = note.time + tickInterval; // no tick at very start
      let holdTicks = 0;
      while (tickpos < note.time + note.duration - tickInterval) {
        holdTicks++;
        tickpos += tickInterval;
      }
      numTicks += Math.max(1, holdTicks); // at least 1 tick per hold
    }
  }

  // Laser ticks using USC's m_CalculateLaserTicks logic
  // Each laser chain generates ticks at BPM-based intervals, with slams
  // getting exactly 1 tick each.
  for (const seg of chart.lasers) {
    if (seg.points.length < 2) continue;
    const bpm = getBpmAtTime(chart, seg.points[0].time);
    const tickInterval = calculateTickIntervalMs(bpm);

    // Walk through points, accumulating non-slam duration and adding slam ticks
    let combinedDuration = 0;
    let lastSlam = false;

    for (let i = 0; i < seg.points.length - 1; i++) {
      const a = seg.points[i];
      const b = seg.points[i + 1];
      const dt = b.time - a.time;
      const isSlam = dt <= 20 && Math.abs(b.value - a.value) > 0.001;

      if (isSlam) {
        // Flush accumulated sweep ticks
        if (combinedDuration > 0) {
          let sweepTicks = Math.floor(combinedDuration / tickInterval);
          if (lastSlam && sweepTicks > 0) sweepTicks--; // skip first tick after slam
          numTicks += Math.max(0, sweepTicks);
          combinedDuration = 0;
        }
        numTicks += 1; // slam = 1 tick
        lastSlam = true;
      } else {
        combinedDuration += dt;
        if (i === 0) lastSlam = false; // root
      }
    }
    // Flush remaining sweep ticks
    if (combinedDuration > 0) {
      let sweepTicks = Math.floor(combinedDuration / tickInterval);
      if (lastSlam && sweepTicks > 0) sweepTicks--;
      numTicks += Math.max(0, sweepTicks);
    }
    // Ensure at least 1 tick per laser chain
    // (USC always has at least the slam or sweep ticks)
  }

  return { numSingles, numTicks };
}

/**
 * Compute USC-style gauge parameters based on chart content and gauge type.
 * Mirrors GaugeNormal::Init from USC Gauge.cpp:
 *   ftotal = 2.101 (210.1% total gain budget for perfect play on normal gauge)
 *   shortGaugeGain = (ftotal * 20) / (5 * (numTicks + 4 * numSingles))
 *   tickGaugeGain  = shortGaugeGain / 4
 *   nearGaugeGain  = shortGaugeGain / 3
 *   shortMissDrain = 0.02 * drainMultiplier
 *   longMissDrain  = shortMissDrain / 4
 *
 * drainMultiplier scales with song length for songs >100s (default drainNormal=100, drainHalf=200).
 */
export function computeGaugeParams(chart: Chart, gaugeType: GaugeType): GaugeParams {
  const { numSingles, numTicks } = countMapTotals(chart);

  // USC ftotal = 2.101 (0.0-1.0 scale, meaning 210% overshoot for perfect)
  const ftotal = 2.101;
  const denominator = 5 * (numTicks + 4 * numSingles);

  let shortGaugeGain: number;
  let tickGaugeGain: number;

  if (denominator === 0) {
    shortGaugeGain = 0;
    tickGaugeGain = 0;
  } else if (numTicks === 0 && numSingles > 0) {
    shortGaugeGain = ftotal / numSingles;
    tickGaugeGain = 0;
  } else if (numSingles === 0 && numTicks > 0) {
    tickGaugeGain = ftotal / numTicks;
    shortGaugeGain = tickGaugeGain * 4;
  } else {
    shortGaugeGain = (ftotal * 20) / denominator;
    tickGaugeGain = shortGaugeGain / 4;
  }

  const nearGaugeGain = shortGaugeGain / 3;

  // Drain multiplier based on song length (USC defaults: drainNormal=100s, drainHalf=200s)
  const songLengthMs = chart.bars.length > 0 ? chart.bars[chart.bars.length - 1] : 0;
  const songLengthSec = songLengthMs / 1000;
  const drainNormal = 100;
  const drainHalf = 200;
  const secondsOver = Math.max(0, songLengthSec - drainNormal);
  const drainMultiplier = 1.0 / (1.0 + secondsOver / (drainHalf - drainNormal));

  const baseMissDrain = 0.02; // USC s_missDrainPercent
  const shortMissDrain = baseMissDrain * drainMultiplier;
  const longMissDrain = shortMissDrain / 4;

  // For hard/excessive gauges: same gains (though they don't add gauge),
  // but higher miss drain
  switch (gaugeType) {
    case 'EFFECTIVE':
      return {
        shortGaugeGain,
        tickGaugeGain,
        nearGaugeGain,
        shortMissDrain,
        longMissDrain,
        startGauge: 0,
        clearThreshold: 0.70,
        failOnZero: false,
      };
    case 'EXCESSIVE':
    case 'EXCESSIVE+ARS':
      return {
        shortGaugeGain: 0,
        tickGaugeGain: 0,
        nearGaugeGain: 0,
        shortMissDrain: shortMissDrain * 4.5, // USC hard drain is harsher
        longMissDrain: longMissDrain * 4.5,
        startGauge: 1.0,
        clearThreshold: 0.001,
        failOnZero: true,
      };
    case 'MAXXIVE':
    case 'MAXXIVE+ARS':
      return {
        shortGaugeGain: 0,
        tickGaugeGain: 0,
        nearGaugeGain: 0,
        shortMissDrain: shortMissDrain * 10,
        longMissDrain: longMissDrain * 10,
        startGauge: 1.0,
        clearThreshold: 0.001,
        failOnZero: true,
      };
  }
}

export function createInitialState(gaugeType: GaugeType = 'EFFECTIVE', chart?: Chart): GameState {
  const defaultParams: GaugeParams = {
    shortGaugeGain: 0, tickGaugeGain: 0, nearGaugeGain: 0,
    shortMissDrain: 0.02, longMissDrain: 0.005,
    startGauge: gaugeType === 'EFFECTIVE' ? 0 : 1.0,
    clearThreshold: gaugeType === 'EFFECTIVE' ? 0.70 : 0.001,
    failOnZero: gaugeType !== 'EFFECTIVE',
  };
  const params = chart ? computeGaugeParams(chart, gaugeType) : defaultParams;

  return {
    score: 0,
    exScore: 0,
    combo: 0,
    maxCombo: 0,
    judgments: { 'S-CRITICAL': 0, 'CRITICAL': 0, 'NEAR': 0, 'ERROR': 0 },
    chipJudgments: emptyCategoryJudgments(),
    longJudgments: emptyCategoryJudgments(),
    tsumamiJudgments: emptyCategoryJudgments(),
    noteStates: new Map(),
    activeHolds: new Set(),
    lastJudgment: null,
    gauge: params.startGauge * 100, // store as 0-100 for display
    gaugeType,
    arsFallback: null,
    gaugeParams: params,
    earlyCount: 0,
    lateCount: 0,
    timingDeviations: [],
    holdTickAccum: new Map(),
    laserTickAccum: [0, 0],
  };
}

export function judgeHit(timeDiff: number): Judgment {
  const absDiff = Math.abs(timeDiff);
  if (absDiff <= TIMING_WINDOWS['S-CRITICAL']) return 'S-CRITICAL';
  if (absDiff <= TIMING_WINDOWS['CRITICAL']) return 'CRITICAL';
  if (absDiff <= TIMING_WINDOWS['NEAR']) return 'NEAR';
  return 'ERROR';
}

/**
 * SDVX score formula:
 * 10,000,000 * [ (# CRITICAL + [# NEAR * 0.5]) / TOTAL ]
 * where TOTAL = CHIP + LONG + TSUMAMI objects
 * S-CRITICAL counts as CRITICAL
 */
export function calculateScore(state: GameState, totalObjects: number): number {
  if (totalObjects === 0) return 0;
  const maxScore = 10000000;
  const weightedHits =
    state.judgments['S-CRITICAL'] * SCORE_WEIGHTS['S-CRITICAL'] +
    state.judgments['CRITICAL'] * SCORE_WEIGHTS['CRITICAL'] +
    state.judgments['NEAR'] * SCORE_WEIGHTS['NEAR'] +
    state.judgments['ERROR'] * SCORE_WEIGHTS['ERROR'];
  return Math.floor((weightedHits / totalObjects) * maxScore);
}

/**
 * Get the total number of scoreable objects (CHIP + LONG + TSUMAMI ticks)
 */
export function getTotalObjects(state: GameState): number {
  const chipTotal = state.chipJudgments['S-CRITICAL'] + state.chipJudgments['CRITICAL'] +
    state.chipJudgments['NEAR'] + state.chipJudgments['ERROR'];
  const longTotal = state.longJudgments['S-CRITICAL'] + state.longJudgments['CRITICAL'] +
    state.longJudgments['NEAR'] + state.longJudgments['ERROR'];
  const tsumamiTotal = state.tsumamiJudgments['S-CRITICAL'] + state.tsumamiJudgments['CRITICAL'] +
    state.tsumamiJudgments['NEAR'] + state.tsumamiJudgments['ERROR'];
  return chipTotal + longTotal + tsumamiTotal;
}

export function calculateExScore(state: GameState): number {
  return state.judgments['S-CRITICAL'] * EX_WEIGHTS['S-CRITICAL'] +
    state.judgments['CRITICAL'] * EX_WEIGHTS['CRITICAL'] +
    state.judgments['NEAR'] * EX_WEIGHTS['NEAR'];
}

export function getGrade(score: number): string {
  if (score >= 9900000) return 'S';
  if (score >= 9800000) return 'AAA+';
  if (score >= 9700000) return 'AAA';
  if (score >= 9500000) return 'AA+';
  if (score >= 9300000) return 'AA';
  if (score >= 9000000) return 'A+';
  if (score >= 8700000) return 'A';
  if (score >= 7500000) return 'B';
  if (score >= 6500000) return 'C';
  return 'D';
}

/**
 * USC-style gauge change using pre-computed params.
 * Gauge is stored as 0-100 but params use 0.0-1.0 scale, so we convert.
 */
function applyGaugeChange(state: GameState, judgment: Judgment, isHold: boolean): number {
  const p = state.gaugeParams;
  let gauge = state.gauge / 100; // convert to 0.0-1.0

  if (judgment === 'ERROR') {
    let loss = isHold ? p.longMissDrain : p.shortMissDrain;
    // USC Hard gauge: reduced drain below 30% → DrainMultiplier = clamp(1 - (0.3 - gauge)*2, 0.5, 1.0)
    if (state.gaugeType === 'EXCESSIVE' || state.gaugeType === 'EXCESSIVE+ARS') {
      const dm = Math.min(1.0, Math.max(0.5, 1.0 - (0.3 - gauge) * 2));
      loss *= dm;
    }
    gauge = Math.max(0, gauge - loss);

    if (gauge <= 0 && (state.gaugeType === 'EXCESSIVE+ARS' || state.gaugeType === 'MAXXIVE+ARS')) {
      if (state.gaugeType === 'MAXXIVE+ARS') {
        state.gaugeType = 'EXCESSIVE+ARS';
        state.arsFallback = 'EXCESSIVE+ARS';
        gauge = 1.0;
      } else {
        state.gaugeType = 'EFFECTIVE';
        state.arsFallback = 'EFFECTIVE';
        const totalJudged = state.judgments['S-CRITICAL'] + state.judgments['CRITICAL'] + state.judgments['NEAR'] + state.judgments['ERROR'];
        gauge = Math.min(1.0, Math.max(0, totalJudged * 0.005));
      }
    }
  } else if (judgment === 'NEAR') {
    // MAXXIVE: near counts as drain
    if (state.gaugeType === 'MAXXIVE' || state.gaugeType === 'MAXXIVE+ARS') {
      gauge = Math.max(0, gauge - p.shortMissDrain * 0.4);
    } else {
      gauge = Math.min(1.0, gauge + p.nearGaugeGain);
    }
  } else {
    // S-CRITICAL or CRITICAL
    const gain = isHold ? p.tickGaugeGain : p.shortGaugeGain;
    gauge = Math.min(1.0, gauge + gain);
  }

  return gauge * 100; // convert back to 0-100
}

function getNoteCategory(note: Note): NoteCategory {
  if (note.duration > 0) return 'LONG';
  return 'CHIP';
}

export function processInput(
  state: GameState,
  chart: Chart,
  currentTime: number,
  lane: number,
  isPress: boolean
): GameState {
  const newState = { ...state };

  if (isPress) {
    let bestIdx = -1;
    let bestDiff = Infinity;

    for (let i = 0; i < chart.notes.length; i++) {
      const note = chart.notes[i];
      if (note.lane !== lane) continue;
      if (state.noteStates.has(i)) continue;
      if (note.duration > 0) continue;

      const diff = Math.abs(currentTime - note.time);
      if (diff < bestDiff && diff <= TIMING_WINDOWS['ERROR']) {
        bestDiff = diff;
        bestIdx = i;
      }
    }

    if (bestIdx !== -1) {
      const note = chart.notes[bestIdx];
      const timeDiff = currentTime - note.time;
      const judgment = judgeHit(timeDiff);
      const category = getNoteCategory(note);

      newState.noteStates = new Map(state.noteStates);
      newState.noteStates.set(bestIdx, 'hit');
      newState.judgments = { ...state.judgments };
      newState.judgments[judgment]++;

      if (category === 'CHIP') {
        newState.chipJudgments = { ...state.chipJudgments };
        newState.chipJudgments[judgment]++;
      } else {
        newState.longJudgments = { ...state.longJudgments };
        newState.longJudgments[judgment]++;
      }

      if (judgment !== 'ERROR') {
        newState.timingDeviations = [...state.timingDeviations, timeDiff];
        if (timeDiff < 0) {
          newState.earlyCount = state.earlyCount + 1;
        } else if (timeDiff > 0) {
          newState.lateCount = state.lateCount + 1;
        }
      }

      if (judgment === 'ERROR') {
        newState.combo = 0;
      } else {
        newState.combo = state.combo + 1;
        newState.maxCombo = Math.max(newState.combo, state.maxCombo);
      }

      newState.gauge = applyGaugeChange(newState, judgment, false);
      newState.exScore = calculateExScore(newState);
      newState.lastJudgment = { judgment, note, time: currentTime, lane };
      newState.score = calculateScore(newState, getTotalObjects(newState));
    }

    newState.activeHolds = new Set(state.activeHolds);
    newState.activeHolds.add(lane);
  } else {
    newState.activeHolds = new Set(state.activeHolds);
    newState.activeHolds.delete(lane);
  }

  return newState;
}

export function processMisses(state: GameState, chart: Chart, currentTime: number): GameState {
  let newState = state;
  let changed = false;

  for (let i = 0; i < chart.notes.length; i++) {
    const note = chart.notes[i];
    if (state.noteStates.has(i)) continue;
    if (note.duration > 0) continue;

    if (currentTime - note.time > TIMING_WINDOWS['ERROR']) {
      if (!changed) {
        newState = {
          ...state,
          noteStates: new Map(state.noteStates),
          judgments: { ...state.judgments },
          chipJudgments: { ...state.chipJudgments },
          longJudgments: { ...state.longJudgments },
        };
        changed = true;
      }
      newState.noteStates.set(i, 'miss');
      newState.judgments['ERROR']++;

      const category = getNoteCategory(note);
      if (category === 'CHIP') {
        newState.chipJudgments['ERROR']++;
      } else {
        newState.longJudgments['ERROR']++;
      }

      newState.combo = 0;
      newState.gauge = applyGaugeChange(newState, 'ERROR', false);
      newState.lastJudgment = { judgment: 'ERROR', note, time: currentTime, lane: note.lane };
    }
  }

  if (changed) {
    newState.score = calculateScore(newState, getTotalObjects(newState));
    newState.exScore = calculateExScore(newState);
  }

  return newState;
}

/**
 * Apply a single laser (TSUMAMI) tick judgment to the game state.
 * Uses pre-computed gauge params for proper scaling.
 */
export function applyLaserJudgment(state: GameState, hit: boolean, dt: number = 1/60): GameState {
  const newState = { ...state };
  const judgment: Judgment = hit ? 'S-CRITICAL' : 'ERROR';

  newState.judgments = { ...state.judgments };
  newState.judgments[judgment]++;

  newState.tsumamiJudgments = { ...state.tsumamiJudgments };
  newState.tsumamiJudgments[judgment]++;

  if (hit) {
    newState.combo = state.combo + 1;
    newState.maxCombo = Math.max(newState.combo, state.maxCombo);
  } else {
    newState.combo = 0;
  }

  const p = newState.gaugeParams;
  let gauge = newState.gauge / 100;

  if (judgment === 'ERROR') {
    let loss = p.longMissDrain;
    if (newState.gaugeType === 'EXCESSIVE' || newState.gaugeType === 'EXCESSIVE+ARS') {
      const dm = Math.min(1.0, Math.max(0.5, 1.0 - (0.3 - gauge) * 2));
      loss *= dm;
    }
    gauge = Math.max(0, gauge - loss);

    if (gauge <= 0 && (newState.gaugeType === 'EXCESSIVE+ARS' || newState.gaugeType === 'MAXXIVE+ARS')) {
      if (newState.gaugeType === 'MAXXIVE+ARS') {
        newState.gaugeType = 'EXCESSIVE+ARS';
        newState.arsFallback = 'EXCESSIVE+ARS';
        gauge = 1.0;
      } else {
        newState.gaugeType = 'EFFECTIVE';
        newState.arsFallback = 'EFFECTIVE';
        const totalJudged = newState.judgments['S-CRITICAL'] + newState.judgments['CRITICAL'] + newState.judgments['NEAR'] + newState.judgments['ERROR'];
        gauge = Math.min(1.0, Math.max(0, totalJudged * 0.005));
      }
    }
  } else {
    gauge = Math.min(1.0, gauge + p.tickGaugeGain);
  }

  newState.gauge = gauge * 100;
  newState.exScore = calculateExScore(newState);
  newState.score = calculateScore(newState, getTotalObjects(newState));

  return newState;
}

/**
 * USC-style laser tick scoring — fires judgments at BPM-based tick intervals,
 * NOT every frame. This is the key fix for gauge rising too fast.
 * 
 * laserHit[side] comes from laserEngine's processLaserTick (cursor vs target check).
 * We accumulate time and only fire a judgment when enough time has passed for a tick.
 */
export function processLaserScoringTicks(
  state: GameState,
  chart: Chart,
  currentTime: number,
  dt: number, // seconds
  laserActive: [boolean, boolean],
  laserHit: [boolean, boolean],
): GameState {
  let newState = state;
  let dirty = false;
  const dtMs = dt * 1000;
  const bpm = getBpmAtTime(chart, currentTime);
  const tickInterval = calculateTickIntervalMs(bpm);

  for (let side = 0; side < 2; side++) {
    if (!laserActive[side]) {
      // Reset accumulator when laser is inactive
      if (state.laserTickAccum[side] !== 0) {
        if (!dirty) {
          newState = { ...state, laserTickAccum: [...state.laserTickAccum] as [number, number] };
          dirty = true;
        }
        newState.laserTickAccum[side] = 0;
      }
      continue;
    }

    if (!dirty) {
      newState = {
        ...state,
        laserTickAccum: [...state.laserTickAccum] as [number, number],
        judgments: { ...state.judgments },
        tsumamiJudgments: { ...state.tsumamiJudgments },
      };
      dirty = true;
    }

    let acc = newState.laserTickAccum[side] + dtMs;
    while (acc >= tickInterval) {
      acc -= tickInterval;
      // Fire one laser tick judgment
      newState = applyLaserJudgment(newState, laserHit[side], dt);
    }
    newState.laserTickAccum[side] = acc;
  }

  return newState;
}

/**
 * USC-style hold tick scoring for BT/FX longs.
 */
export function processHoldTicks(
  state: GameState,
  chart: Chart,
  currentTime: number,
  dt: number // seconds
): GameState {
  let newState = state;
  let dirty = false;
  const dtMs = dt * 1000;

  for (let i = 0; i < chart.notes.length; i++) {
    const note = chart.notes[i];
    if (note.duration <= 0) continue;
    const start = note.time;
    const end = note.time + note.duration;
    const tickStart = start + 20;
    const tickEnd = end - 20;
    if (currentTime < tickStart || currentTime > tickEnd) {
      if (state.holdTickAccum.has(i)) {
        if (!dirty) { newState = { ...state, holdTickAccum: new Map(state.holdTickAccum) }; dirty = true; }
        newState.holdTickAccum.delete(i);
      }
      continue;
    }

    const isHeld = state.activeHolds.has(note.lane);

    if (!dirty) {
      newState = {
        ...state,
        holdTickAccum: new Map(state.holdTickAccum),
        judgments: { ...state.judgments },
        longJudgments: { ...state.longJudgments },
      };
      dirty = true;
    }

    const bpm = getBpmAtTime(chart, currentTime);
    const holdTickMs = calculateTickIntervalMs(bpm);
    const prev = newState.holdTickAccum.get(i) ?? 0;
    let acc = prev + dtMs;
    while (acc >= holdTickMs) {
      acc -= holdTickMs;
      const judgment: Judgment = isHeld ? 'CRITICAL' : 'ERROR';
      newState.judgments[judgment]++;
      newState.longJudgments[judgment]++;

      const p = newState.gaugeParams;
      let gauge = newState.gauge / 100;

      if (judgment === 'ERROR') {
        newState.combo = 0;
        let loss = p.longMissDrain;
        if (newState.gaugeType === 'EXCESSIVE' || newState.gaugeType === 'EXCESSIVE+ARS') {
          const dm = Math.min(1.0, Math.max(0.5, 1.0 - (0.3 - gauge) * 2));
          loss *= dm;
        }
        gauge = Math.max(0, gauge - loss);
      } else {
        newState.combo = (newState.combo || 0) + 1;
        newState.maxCombo = Math.max(newState.maxCombo, newState.combo);
        gauge = Math.min(1.0, gauge + p.tickGaugeGain);
      }

      newState.gauge = gauge * 100;
      newState.lastJudgment = { judgment, note, time: currentTime, lane: note.lane };
    }
    newState.holdTickAccum.set(i, acc);
  }

  if (dirty) {
    newState.exScore = calculateExScore(newState);
    newState.score = calculateScore(newState, getTotalObjects(newState));
  }
  return newState;
}
