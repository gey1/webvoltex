// Practice mode (USC parity): speed control, section loop, success/fail conditions, auto-speed.
import { Chart } from './kshParser';
import { GameState, getGrade } from './gameEngine';

export type SuccessMetric = 'none' | 'grade' | 'score' | 'errors' | 'nears' | 'missgood';
export type Grade = 'D' | 'C' | 'B' | 'A' | 'A+' | 'AA' | 'AA+' | 'AAA' | 'AAA+' | 'S' | 'PUC';
export type FailBehaviour = 'maintain' | 'decrease';
/** When (and whether) to restart the section. */
export type LoopMode = 'off' | 'section-end' | 'failure';

export interface PracticeSettings {
  enabled: boolean;
  // playback rate (1.0 = normal). Affects audio + chart time.
  speed: number;
  // bar indices (0-indexed) and fine offsets (ms) to start/end at.
  startBar: number;
  startBarOffsetMs: number;
  endBar: number;
  endBarOffsetMs: number;
  // beats of lead-in before the start bar (audio is muted, chart still scrolls)
  leadInBeats: number;
  /** Lead-in (in BARS) used specifically when restart is triggered by failure. */
  failLeadInBars: number;
  // looping behaviour
  loopMode: LoopMode;
  // success / fail
  successMetric: SuccessMetric;
  successGrade: Grade;
  successScore: number;       // for 'score'
  successMaxErrors: number;   // for 'errors' (<=)
  successMaxNears: number;    // for 'nears' (<=)
  successMaxMissGood: number; // for 'missgood' (<=) — combined ERROR + NEAR
  // auto behaviours
  successesNeeded: number;    // consecutive successes needed before speedUp
  speedUpStep: number;        // e.g. 0.05 → +5%
  speedDownStep: number;      // 0 = maintain on fail
  failBehaviour: FailBehaviour;
  minSpeed: number;
  maxSpeed: number;
}

export interface PracticeRun {
  consecutiveSuccesses: number;
  attempts: number;
  lastSucceeded: boolean | null;
  currentSpeed: number;
}

export const DEFAULT_PRACTICE: PracticeSettings = {
  enabled: false,
  speed: 1.0,
  startBar: 0,
  startBarOffsetMs: 0,
  endBar: 0,
  endBarOffsetMs: 0,
  leadInBeats: 4,
  failLeadInBars: 4,
  loopMode: 'section-end',
  successMetric: 'none',
  successGrade: 'AA',
  successScore: 9_000_000,
  successMaxErrors: 5,
  successMaxNears: 30,
  successMaxMissGood: 10,
  successesNeeded: 2,
  speedUpStep: 0.05,
  speedDownStep: 0,
  failBehaviour: 'maintain',
  minSpeed: 0.25,
  maxSpeed: 2.0,
};

export function makeInitialRun(speed: number): PracticeRun {
  return { consecutiveSuccesses: 0, attempts: 0, lastSucceeded: null, currentSpeed: speed };
}

const GRADE_RANK: Record<string, number> = {
  D: 0, C: 1, B: 2, A: 3, 'A+': 4, AA: 5, 'AA+': 6, AAA: 7, 'AAA+': 8, S: 9, PUC: 10,
};

export function evaluateSuccess(state: GameState, s: PracticeSettings): boolean {
  switch (s.successMetric) {
    case 'none': return true;
    case 'grade': {
      const g = getGrade(state.score);
      return (GRADE_RANK[g] ?? 0) >= (GRADE_RANK[s.successGrade] ?? 0);
    }
    case 'score': return state.score >= s.successScore;
    case 'errors': return state.judgments.ERROR <= s.successMaxErrors;
    case 'nears': return state.judgments.NEAR <= s.successMaxNears;
    case 'missgood': return (state.judgments.ERROR + state.judgments.NEAR) <= s.successMaxMissGood;
  }
}

/** True when the current run can no longer possibly meet the success condition. */
export function hasFailedEarly(state: GameState, s: PracticeSettings): boolean {
  switch (s.successMetric) {
    case 'errors':   return state.judgments.ERROR > s.successMaxErrors;
    case 'nears':    return state.judgments.NEAR  > s.successMaxNears;
    case 'missgood': return (state.judgments.ERROR + state.judgments.NEAR) > s.successMaxMissGood;
    // 'none', 'grade', 'score' have no cheap early-fail check.
    default: return false;
  }
}

export function nextSpeed(run: PracticeRun, succeeded: boolean, s: PracticeSettings): number {
  let speed = run.currentSpeed;
  if (succeeded) {
    const consec = run.consecutiveSuccesses + 1;
    if (consec >= s.successesNeeded) speed = Math.min(s.maxSpeed, +(speed + s.speedUpStep).toFixed(2));
  } else {
    if (s.failBehaviour === 'decrease' && s.speedDownStep > 0) {
      speed = Math.max(s.minSpeed, +(speed - s.speedDownStep).toFixed(2));
    }
  }
  return speed;
}

export function applyResult(run: PracticeRun, succeeded: boolean, s: PracticeSettings): PracticeRun {
  const speed = nextSpeed(run, succeeded, s);
  return {
    attempts: run.attempts + 1,
    lastSucceeded: succeeded,
    consecutiveSuccesses: succeeded
      ? (run.consecutiveSuccesses + 1 >= s.successesNeeded ? 0 : run.consecutiveSuccesses + 1)
      : 0,
    currentSpeed: speed,
  };
}

/** Get start time in ms (chart time) accounting for bar + offset. */
export function getStartTime(chart: Chart, s: PracticeSettings): number {
  const bar = Math.max(0, Math.min(s.startBar, Math.max(0, chart.bars.length - 1)));
  return (chart.bars[bar] ?? 0) + s.startBarOffsetMs;
}

/** Get end time in ms (chart time). If endBar is 0 (or ≤ startBar), play to end of chart. */
export function getEndTime(chart: Chart, s: PracticeSettings): number {
  if (s.endBar <= 0 || s.endBar <= s.startBar) return Infinity;
  const bar = Math.min(s.endBar, Math.max(0, chart.bars.length - 1));
  return (chart.bars[bar] ?? 0) + s.endBarOffsetMs;
}

/** Lead-in offset in ms based on BPM at start time. */
export function getLeadInMs(chart: Chart, startTime: number, beats: number): number {
  let bpm = chart.bpmChanges[0]?.bpm ?? (parseFloat(chart.meta.bpm) || 120);
  for (const c of chart.bpmChanges) {
    if (c.time <= startTime) bpm = c.bpm; else break;
  }
  return (60000 / bpm) * beats;
}

/** Lead-in in ms expressed as N bars (assumes 4/4). */
export function getLeadInBarsMs(chart: Chart, startTime: number, bars: number): number {
  return getLeadInMs(chart, startTime, bars * 4);
}

export const GRADES: Grade[] = ['D','C','B','A','A+','AA','AA+','AAA','AAA+','S','PUC'];
