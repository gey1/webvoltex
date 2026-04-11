// SDVX-style rhythm game engine

import { Chart, Note } from './kshParser';
import { GaugeType } from './settings';

export type Judgment = 'S-CRITICAL' | 'CRITICAL' | 'NEAR' | 'ERROR';

export interface JudgmentResult {
  judgment: Judgment;
  note: Note;
  time: number;
  lane: number;
}

export interface GameState {
  score: number;
  exScore: number; // EX score tracking
  combo: number;
  maxCombo: number;
  judgments: { 'S-CRITICAL': number; 'CRITICAL': number; 'NEAR': number; 'ERROR': number };
  noteStates: Map<number, 'hit' | 'miss'>;
  activeHolds: Set<number>;
  lastJudgment: JudgmentResult | null;
  gauge: number; // 0-100
  gaugeType: GaugeType;
  arsFallback: GaugeType | null; // tracks ARS fallback state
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

// Gauge gain/loss per gauge type for chip/slam notes
interface GaugeRules {
  chipGain: (totalChain: number) => number; // gain per S-CRIT / CRIT chip
  nearChipGain: (totalChain: number) => number; // gain per NEAR chip
  errorChipLoss: number; // loss per ERROR chip
  errorHoldLoss: number; // loss per ERROR hold/laser tick
  reducedBelow30: boolean; // whether error loss is reduced below 30%
  startGauge: number;
  clearThreshold: number; // gauge needed to clear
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
    noteStates: new Map(),
    activeHolds: new Set(),
    lastJudgment: null,
    gauge: rules.startGauge,
    gaugeType,
    arsFallback: null,
  };
}

export function judgeHit(timeDiff: number): Judgment {
  const absDiff = Math.abs(timeDiff);
  if (absDiff <= TIMING_WINDOWS['S-CRITICAL']) return 'S-CRITICAL';
  if (absDiff <= TIMING_WINDOWS['CRITICAL']) return 'CRITICAL';
  if (absDiff <= TIMING_WINDOWS['NEAR']) return 'NEAR';
  return 'ERROR';
}

export function calculateScore(state: GameState, totalNotes: number): number {
  if (totalNotes === 0) return 0;
  const maxScore = 10000000;
  const weightedHits = 
    state.judgments['S-CRITICAL'] * SCORE_WEIGHTS['S-CRITICAL'] +
    state.judgments['CRITICAL'] * SCORE_WEIGHTS['CRITICAL'] +
    state.judgments['NEAR'] * SCORE_WEIGHTS['NEAR'] +
    state.judgments['ERROR'] * SCORE_WEIGHTS['ERROR'];
  return Math.floor((weightedHits / totalNotes) * maxScore);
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

    // ARS fallback
    if (gauge <= 0 && (state.gaugeType === 'EXCESSIVE+ARS' || state.gaugeType === 'MAXXIVE+ARS')) {
      // Fall back to next lower gauge
      if (state.gaugeType === 'MAXXIVE+ARS') {
        state.gaugeType = 'EXCESSIVE+ARS';
        state.arsFallback = 'EXCESSIVE+ARS';
        gauge = 100;
      } else {
        state.gaugeType = 'EFFECTIVE';
        state.arsFallback = 'EFFECTIVE';
        // Recalculate what effective gauge would be
        const totalJudged = state.judgments['S-CRITICAL'] + state.judgments['CRITICAL'] + state.judgments['NEAR'] + state.judgments['ERROR'];
        gauge = Math.min(100, Math.max(0, totalJudged * 0.5)); // rough estimate
      }
    }
  } else if (judgment === 'NEAR') {
    if (state.gaugeType === 'MAXXIVE' || state.gaugeType === 'MAXXIVE+ARS') {
      gauge = Math.max(0, gauge - 4.0);
    } else {
      gauge = Math.min(100, gauge + rules.nearChipGain(0));
    }
  } else {
    // S-CRITICAL or CRITICAL
    gauge = Math.min(100, gauge + rules.chipGain(0));
  }

  return gauge;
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
      
      newState.noteStates = new Map(state.noteStates);
      newState.noteStates.set(bestIdx, 'hit');
      newState.judgments = { ...state.judgments };
      newState.judgments[judgment]++;
      
      if (judgment === 'ERROR') {
        newState.combo = 0;
      } else {
        newState.combo = state.combo + 1;
        newState.maxCombo = Math.max(newState.combo, state.maxCombo);
      }

      newState.gauge = applyGaugeChange(newState, judgment, false);
      newState.exScore = calculateExScore(newState);
      newState.lastJudgment = { judgment, note, time: currentTime, lane };
      newState.score = calculateScore(newState, chart.notes.length);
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
        };
        changed = true;
      }
      newState.noteStates.set(i, 'miss');
      newState.judgments['ERROR']++;
      newState.combo = 0;
      newState.gauge = applyGaugeChange(newState, 'ERROR', false);
      newState.lastJudgment = { judgment: 'ERROR', note, time: currentTime, lane: note.lane };
    }
  }

  if (changed) {
    newState.score = calculateScore(newState, chart.notes.length);
    newState.exScore = calculateExScore(newState);
  }

  return newState;
}
