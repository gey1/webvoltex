// SDVX-style rhythm game engine

import { Chart, Note } from './kshParser';

export type Judgment = 'S-CRITICAL' | 'CRITICAL' | 'NEAR' | 'ERROR';

export interface JudgmentResult {
  judgment: Judgment;
  note: Note;
  time: number;
  lane: number;
}

export interface GameState {
  score: number;
  combo: number;
  maxCombo: number;
  judgments: { 'S-CRITICAL': number; 'CRITICAL': number; 'NEAR': number; 'ERROR': number };
  noteStates: Map<number, 'hit' | 'miss'>; // noteIndex -> state
  activeHolds: Set<number>; // lanes currently held
  lastJudgment: JudgmentResult | null;
  gauge: number; // 0-100
}

// SDVX timing windows (ms)
export const TIMING_WINDOWS = {
  'S-CRITICAL': 21.5,
  'CRITICAL': 46,
  'NEAR': 92,
  'ERROR': 150, // beyond NEAR = miss
};

// Score weights
const SCORE_WEIGHTS: Record<Judgment, number> = {
  'S-CRITICAL': 1.0,
  'CRITICAL': 1.0,
  'NEAR': 0.5,
  'ERROR': 0,
};

export function createInitialState(): GameState {
  return {
    score: 0,
    combo: 0,
    maxCombo: 0,
    judgments: { 'S-CRITICAL': 0, 'CRITICAL': 0, 'NEAR': 0, 'ERROR': 0 },
    noteStates: new Map(),
    activeHolds: new Set(),
    lastJudgment: null,
    gauge: 70,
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
  const hitNotes = state.judgments['S-CRITICAL'] + state.judgments['CRITICAL'] + state.judgments['NEAR'] + state.judgments['ERROR'];
  if (hitNotes === 0) return 0;
  
  const weightedHits = 
    state.judgments['S-CRITICAL'] * SCORE_WEIGHTS['S-CRITICAL'] +
    state.judgments['CRITICAL'] * SCORE_WEIGHTS['CRITICAL'] +
    state.judgments['NEAR'] * SCORE_WEIGHTS['NEAR'] +
    state.judgments['ERROR'] * SCORE_WEIGHTS['ERROR'];
  
  return Math.floor((weightedHits / totalNotes) * maxScore);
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

export function processInput(
  state: GameState,
  chart: Chart,
  currentTime: number,
  lane: number,
  isPress: boolean
): GameState {
  const newState = { ...state };

  if (isPress) {
    // Find closest unhit chip note in this lane within ERROR window
    let bestIdx = -1;
    let bestDiff = Infinity;
    
    for (let i = 0; i < chart.notes.length; i++) {
      const note = chart.notes[i];
      if (note.lane !== lane) continue;
      if (state.noteStates.has(i)) continue;
      if (note.duration > 0) continue; // skip holds for now
      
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
        newState.gauge = Math.max(0, newState.gauge - 2);
      } else {
        newState.combo = state.combo + 1;
        newState.maxCombo = Math.max(newState.combo, state.maxCombo);
        if (judgment === 'NEAR') {
          newState.gauge = Math.min(100, newState.gauge + 0.5);
        } else {
          newState.gauge = Math.min(100, newState.gauge + 1);
        }
      }
      
      newState.lastJudgment = { judgment, note, time: currentTime, lane };
      newState.score = calculateScore(newState, chart.notes.length);
    }

    // Hold start
    newState.activeHolds = new Set(state.activeHolds);
    newState.activeHolds.add(lane);
  } else {
    // Release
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
    
    // If note is past the error window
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
      newState.gauge = Math.max(0, newState.gauge - 4);
      newState.lastJudgment = { judgment: 'ERROR', note, time: currentTime, lane: note.lane };
    }
  }

  if (changed) {
    newState.score = calculateScore(newState, chart.notes.length);
  }

  return newState;
}
