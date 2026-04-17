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
  gauge: number;
  gaugeType: GaugeType;
  arsFallback: GaugeType | null;
  // Early/late tracking (negative = early, positive = late)
  earlyCount: number;
  lateCount: number;
  timingDeviations: number[]; // all timing deviations in ms for mean calculation
  // USC-style hold tick accumulators per note index (ms accumulated since last tick)
  holdTickAccum: Map<number, number>;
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

// Gauge rules
interface GaugeRules {
  chipGain: (totalChain: number) => number;
  nearChipGain: (totalChain: number) => number;
  errorChipLoss: number;
  errorHoldLoss: number;
  reducedBelow30: boolean;
  startGauge: number;
  clearThreshold: number;
  failOnZero: boolean;
}

function getGaugeRules(type: GaugeType): GaugeRules {
  switch (type) {
    case 'EFFECTIVE':
      return {
        chipGain: () => 1.0,
        nearChipGain: () => 0.33,
        errorChipLoss: 2.0,
        errorHoldLoss: 0.5,
        reducedBelow30: false,
        startGauge: 0,
        clearThreshold: 70,
        failOnZero: false,
      };
    case 'EXCESSIVE':
    case 'EXCESSIVE+ARS':
      return {
        chipGain: () => 0,
        nearChipGain: () => 0,
        errorChipLoss: 9.0,
        errorHoldLoss: 2.25,
        reducedBelow30: true,
        startGauge: 100,
        clearThreshold: 0.01,
        failOnZero: true,
      };
    case 'MAXXIVE':
    case 'MAXXIVE+ARS':
      return {
        chipGain: () => 0,
        nearChipGain: () => 0,
        errorChipLoss: 20.0,
        errorHoldLoss: 5.0,
        reducedBelow30: false,
        startGauge: 100,
        clearThreshold: 0.01,
        failOnZero: true,
      };
  }
}

export function createInitialState(gaugeType: GaugeType = 'EFFECTIVE'): GameState {
  const rules = getGaugeRules(gaugeType);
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
    gauge: rules.startGauge,
    gaugeType,
    arsFallback: null,
    earlyCount: 0,
    lateCount: 0,
    timingDeviations: [],
    holdTickAccum: new Map(),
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

function applyGaugeChange(state: GameState, judgment: Judgment, isHold: boolean): number {
  const rules = getGaugeRules(state.gaugeType);
  let gauge = state.gauge;

  if (judgment === 'ERROR') {
    let loss = isHold ? rules.errorHoldLoss : rules.errorChipLoss;
    if (rules.reducedBelow30 && gauge < 30) {
      loss *= 0.5;
    }
    gauge = Math.max(0, gauge - loss);

    if (gauge <= 0 && (state.gaugeType === 'EXCESSIVE+ARS' || state.gaugeType === 'MAXXIVE+ARS')) {
      if (state.gaugeType === 'MAXXIVE+ARS') {
        state.gaugeType = 'EXCESSIVE+ARS';
        state.arsFallback = 'EXCESSIVE+ARS';
        gauge = 100;
      } else {
        state.gaugeType = 'EFFECTIVE';
        state.arsFallback = 'EFFECTIVE';
        const totalJudged = state.judgments['S-CRITICAL'] + state.judgments['CRITICAL'] + state.judgments['NEAR'] + state.judgments['ERROR'];
        gauge = Math.min(100, Math.max(0, totalJudged * 0.5));
      }
    }
  } else if (judgment === 'NEAR') {
    if (state.gaugeType === 'MAXXIVE' || state.gaugeType === 'MAXXIVE+ARS') {
      gauge = Math.max(0, gauge - 4.0);
    } else {
      gauge = Math.min(100, gauge + rules.nearChipGain(0));
    }
  } else {
    gauge = Math.min(100, gauge + rules.chipGain(0));
  }

  return gauge;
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
      const timeDiff = currentTime - note.time; // positive = late, negative = early
      const judgment = judgeHit(timeDiff);
      const category = getNoteCategory(note);

      newState.noteStates = new Map(state.noteStates);
      newState.noteStates.set(bestIdx, 'hit');
      newState.judgments = { ...state.judgments };
      newState.judgments[judgment]++;

      // Category breakdown
      if (category === 'CHIP') {
        newState.chipJudgments = { ...state.chipJudgments };
        newState.chipJudgments[judgment]++;
      } else {
        newState.longJudgments = { ...state.longJudgments };
        newState.longJudgments[judgment]++;
      }

      // Early/late tracking (only for non-ERROR, since ERROR = miss)
      if (judgment !== 'ERROR') {
        newState.timingDeviations = [...state.timingDeviations, timeDiff];
        if (timeDiff < 0) {
          newState.earlyCount = state.earlyCount + 1;
        } else if (timeDiff > 0) {
          newState.lateCount = state.lateCount + 1;
        }
        // timeDiff === 0 is neither early nor late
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
 * Apply a laser (TSUMAMI) tick judgment to the game state.
 * Called from GameCanvas after processLaserTick determines hit/miss.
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

  // Scale gauge changes by dt so they're frame-rate independent.
  // Laser ticks fire every frame (~60fps). In SDVX the gauge is designed so
  // that hitting everything across the whole chart yields exactly 100%.
  // A typical chart has ~2000-4000 total objects; laser segments contribute
  // many ticks. We use a rate-per-second approach:
  //   EFFECTIVE: ~6%/s gain on hit, ~3%/s loss on miss
  //   EXCESSIVE: 0 gain, ~13.5%/s loss
  //   MAXXIVE:   0 gain, ~30%/s loss
  const rules = getGaugeRules(newState.gaugeType);
  let gauge = newState.gauge;

  if (judgment === 'ERROR') {
    let lossRate = rules.errorHoldLoss; // per-tick base → treat as rate/s
    if (rules.reducedBelow30 && gauge < 30) lossRate *= 0.5;
    gauge = Math.max(0, gauge - lossRate * dt);

    // ARS fallback
    if (gauge <= 0 && (newState.gaugeType === 'EXCESSIVE+ARS' || newState.gaugeType === 'MAXXIVE+ARS')) {
      if (newState.gaugeType === 'MAXXIVE+ARS') {
        newState.gaugeType = 'EXCESSIVE+ARS';
        newState.arsFallback = 'EXCESSIVE+ARS';
        gauge = 100;
      } else {
        newState.gaugeType = 'EFFECTIVE';
        newState.arsFallback = 'EFFECTIVE';
        const totalJudged = newState.judgments['S-CRITICAL'] + newState.judgments['CRITICAL'] + newState.judgments['NEAR'] + newState.judgments['ERROR'];
        gauge = Math.min(100, Math.max(0, totalJudged * 0.5));
      }
    }
  } else {
    // Gain on hit — only for EFFECTIVE gauge
    const gainRate = rules.chipGain(0);
    if (gainRate > 0) {
      gauge = Math.min(100, gauge + gainRate * dt);
    }
  }

  newState.gauge = gauge;
  newState.exScore = calculateExScore(newState);
  newState.score = calculateScore(newState, getTotalObjects(newState));

  return newState;
}

/**
 * USC-style hold tick scoring for BT/FX longs.
 * While the player holds the correct lane within the long's duration, award
 * one CRITICAL tick every HOLD_TICK_MS. If not held during the active window,
 * award an ERROR tick at the same cadence (combo-breaking).
 * Each tick acts like a chip judgment for score/EX/gauge purposes.
 */
const HOLD_TICK_MS = 50; // ~20 ticks/sec — close to USC's per-beat tick density at common BPMs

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
    // Only process while inside the long's body, slightly trimmed at the edges
    // so the head chip judgment for BT longs handles the entry, and the very
    // last few ms aren't double-counted.
    const tickStart = start + 20;
    const tickEnd = end - 20;
    if (currentTime < tickStart || currentTime > tickEnd) {
      // outside body — clear any accumulator so re-grabs start fresh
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

    const prev = newState.holdTickAccum.get(i) ?? 0;
    let acc = prev + dtMs;
    while (acc >= HOLD_TICK_MS) {
      acc -= HOLD_TICK_MS;
      const judgment: Judgment = isHeld ? 'CRITICAL' : 'ERROR';
      newState.judgments[judgment]++;
      newState.longJudgments[judgment]++;
      if (judgment === 'ERROR') {
        newState.combo = 0;
        // Smaller per-tick gauge loss (use hold loss but scale down)
        const rules = getGaugeRules(newState.gaugeType);
        let loss = rules.errorHoldLoss * 0.4;
        if (rules.reducedBelow30 && newState.gauge < 30) loss *= 0.5;
        newState.gauge = Math.max(0, newState.gauge - loss);
      } else {
        newState.combo = (newState.combo || 0) + 1;
        newState.maxCombo = Math.max(newState.maxCombo, newState.combo);
        const rules = getGaugeRules(newState.gaugeType);
        const gain = rules.chipGain(0) * 0.5; // smaller per-tick gain
        if (gain > 0) newState.gauge = Math.min(100, newState.gauge + gain);
      }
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
