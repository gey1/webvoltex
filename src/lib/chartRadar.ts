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

  // ── tsumami: laser content. SDVX charts have lots of lasers; only true
  // laser-spam charts max this out. Use a higher denominator + lower slam weight.
  const laserSideMs = [0, 0];
  let laserTravel = 0;
  let slams = 0;
  for (const seg of lasers) {
    if (seg.points.length >= 2) {
      const start = seg.points[0].time;
      const end = seg.points[seg.points.length - 1].time;
      laserSideMs[seg.side] += Math.max(0, end - start);
    }
    for (let i = 1; i < seg.points.length; i++) {
      const a = seg.points[i - 1], b = seg.points[i];
      const dt = b.time - a.time;
      const dv = Math.abs(b.value - a.value);
      if (dt <= 60 && dv >= 0.25) slams++;
      else laserTravel += dv;
    }
  }
  const knobOccupancy = ((laserSideMs[0] + laserSideMs[1]) / 2) / (durSec * 1000);
  const travelRate = laserTravel / durSec;
  const slamRate = slams / durSec;
  // Point-count based weighting inflated dense curves. Use knob occupancy + actual
  // travel + light slam bonus so only true laser-heavy charts approach max.
  const tsumamiAxis = clamp01(
    (knobOccupancy / 0.7) * 0.65 +
    (travelRate / 2.8) * 0.25 +
    (slamRate / 1.4) * 0.1,
  );

  // ── tricky: off-grid against the finest common SDVX subdivision (16th notes).
  // Using an 8th grid mis-flags any straight 16th stream as tricky; using 16th
  // means only true syncopation/triplets/24ths register.
  const bpms = chart.bpmChanges.map(b => b.bpm).sort((a, b) => a - b);
  const bpm = bpms.length ? bpms[Math.floor(bpms.length / 2)] : 120;
  const beatMs = 60000 / bpm;
  const sixteenth = beatMs / 4;
  const grace = Math.max(8, sixteenth * 0.18); // ~18% of a 16th, floored at 8ms
  let irregular = 0;
  for (const n of notes) {
    const phase = ((n.time % sixteenth) + sixteenth) % sixteenth;
    const dist = Math.min(phase, sixteenth - phase);
    if (dist > grace) irregular++;
  }
  const trickyAxis = notes.length ? clamp01((irregular / notes.length) * 1.6) : 0;

  // ── handtrip: simultaneous BT/FX during active laser intervals.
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
  const handtripAxis = notes.length ? clamp01((trips / notes.length) * 1.1) : 0;

  // ── onehand: long laser holds with chips landing inside them.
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
    (oneHandSpan / 1000 / durSec) * 0.35 +
    (oneHandHits / Math.max(1, notes.length)) * 0.55,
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
