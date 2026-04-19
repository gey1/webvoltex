// Computes a 6-axis radar profile for a chart, SDVX-style.
// Axes (all 0..1, where 1 = roughly the heaviest end of the typical range):
//   notes      — overall note density (chips+holds per second)
//   peak       — highest 4-second density burst
//   tsumami    — laser content (segment density + slam count)
//   tricky     — irregular rhythm (off-beat / non-quantized hits)
//   handtrip   — simultaneous BT+laser activity (forces hand to leave knob)
//   onehand    — extended laser holds with concurrent BT/FX presses
import type { Chart } from './kshParser';

export interface RadarProfile {
  notes: number;
  peak: number;
  tsumami: number;
  tricky: number;
  handtrip: number;
  onehand: number;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export function computeRadar(chart: Chart): RadarProfile {
  const notes = chart.notes;
  const lasers = chart.lasers;
  if (notes.length === 0 && lasers.length === 0) {
    return { notes: 0, peak: 0, tsumami: 0, tricky: 0, handtrip: 0, onehand: 0 };
  }

  // Chart duration: span from earliest to latest event.
  let tMin = Infinity, tMax = 0;
  for (const n of notes) {
    if (n.time < tMin) tMin = n.time;
    const e = n.time + n.duration;
    if (e > tMax) tMax = e;
  }
  for (const seg of lasers) {
    for (const p of seg.points) {
      if (p.time < tMin) tMin = p.time;
      if (p.time > tMax) tMax = p.time;
    }
  }
  if (!isFinite(tMin)) tMin = 0;
  const durSec = Math.max(1, (tMax - tMin) / 1000);

  // ── notes: chips/sec, normalized so ~12 nps = full bar
  const nps = notes.length / durSec;
  const notesAxis = clamp01(nps / 12);

  // ── peak: highest density in any 4s window (sliding via sorted times)
  const times = notes.map(n => n.time).sort((a, b) => a - b);
  let peakCount = 0;
  let j = 0;
  for (let i = 0; i < times.length; i++) {
    while (times[j] < times[i] - 4000) j++;
    const c = i - j + 1;
    if (c > peakCount) peakCount = c;
  }
  const peakNps = peakCount / 4;
  const peakAxis = clamp01(peakNps / 20);

  // ── tsumami: laser point density + slam weight
  let laserPoints = 0;
  let slams = 0;
  for (const seg of lasers) {
    laserPoints += seg.points.length;
    for (let i = 1; i < seg.points.length; i++) {
      const a = seg.points[i - 1], b = seg.points[i];
      const dt = b.time - a.time;
      const dv = Math.abs(b.value - a.value);
      // Slam: large value change in a very short time (<=60ms)
      if (dt <= 60 && dv >= 0.25) slams++;
    }
  }
  const lps = laserPoints / durSec;
  const tsumamiAxis = clamp01((lps / 6) * 0.7 + (slams / durSec) * 0.6);

  // ── tricky: fraction of notes that don't sit on a "clean" 1/4 or 1/8 beat
  // Approximates SDVX "tricky" by counting non-grid hits using nearest BPM.
  // Use median BPM for a simple estimate.
  const bpms = chart.bpmChanges.map(b => b.bpm).sort((a, b) => a - b);
  const bpm = bpms.length ? bpms[Math.floor(bpms.length / 2)] : 120;
  const beatMs = 60000 / bpm;
  const eighth = beatMs / 2;
  let irregular = 0;
  for (const n of notes) {
    const phase = ((n.time % eighth) + eighth) % eighth;
    const dist = Math.min(phase, eighth - phase);
    if (dist > 18) irregular++; // >18ms off the 1/8 grid
  }
  const trickyAxis = notes.length ? clamp01((irregular / notes.length) * 1.6) : 0;

  // ── handtrip: BT/FX hits that occur while a laser is actively moving
  // Build laser "active" intervals (first to last point per segment).
  const laserIntervals = lasers
    .map(seg => seg.points.length ? [seg.points[0].time, seg.points[seg.points.length - 1].time] as const : null)
    .filter((x): x is readonly [number, number] => !!x)
    .sort((a, b) => a[0] - b[0]);
  let trips = 0;
  let li = 0;
  for (const n of notes) {
    while (li < laserIntervals.length && laserIntervals[li][1] < n.time) li++;
    for (let k = li; k < laserIntervals.length && laserIntervals[k][0] <= n.time; k++) {
      if (n.time >= laserIntervals[k][0] && n.time <= laserIntervals[k][1]) { trips++; break; }
    }
  }
  const handtripAxis = notes.length ? clamp01((trips / notes.length) * 2) : 0;

  // ── onehand: long lasers (>= 1s) with concurrent BT/FX hits
  let oneHandHits = 0;
  let oneHandSpan = 0;
  for (const seg of lasers) {
    if (seg.points.length < 2) continue;
    const start = seg.points[0].time;
    const end = seg.points[seg.points.length - 1].time;
    if (end - start < 1000) continue;
    oneHandSpan += end - start;
    for (const n of notes) {
      if (n.time >= start && n.time <= end) oneHandHits++;
    }
  }
  const oneHandAxis = clamp01(
    (oneHandSpan / 1000 / durSec) * 0.6 +
    (oneHandHits / Math.max(1, notes.length)) * 1.0,
  );

  // Smooth: floor each axis so no segment reads as zero volume.
  const FLOOR = 0.16;
  const smooth = (v: number) => FLOOR + (1 - FLOOR) * v;
  return {
    notes: smooth(notesAxis),
    peak: smooth(peakAxis),
    tsumami: smooth(tsumamiAxis),
    tricky: smooth(trickyAxis),
    handtrip: smooth(handtripAxis),
    onehand: smooth(oneHandAxis),
  };
}

export type RadarAxis = keyof RadarProfile;

/** Display labels for the radar axes (SDVX-style). */
export const RADAR_LABELS: Record<RadarAxis, string> = {
  notes: 'Notes',
  peak: 'Peak',
  tsumami: 'Tsumami',
  tricky: 'Tricky',
  handtrip: 'Hand-Trip',
  onehand: 'One-Hand',
};

/** Returns the radar axis with the highest value (the chart's "character"). */
export function dominantAxis(profile: RadarProfile): RadarAxis {
  let best: RadarAxis = 'notes';
  let bestVal = -Infinity;
  (Object.keys(profile) as RadarAxis[]).forEach(k => {
    if (profile[k] > bestVal) { bestVal = profile[k]; best = k; }
  });
  return best;
}
