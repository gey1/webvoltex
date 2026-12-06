// Synthetic chart for checking that the console stays on the critical line
// through laser roll, a slam, pitch/zoom, a spin, and a swing back.
// Not a song. Open with ?preview=camera (EXCEED GEAR skin) or ?preview=classic.
import { Chart, parseKSH } from '@/lib/kshParser';

/** Chart times (ms) where each camera motion is readable. 120 BPM, 16 ticks/bar. */
export const PREVIEW_MARKS = {
  notes: 700,
  roll: 3000,
  slam: 4080,
  tilt: 7200,
  spin: 8600,
  swing: 10800,
} as const;

function repeat(line: string, n: number): string[] {
  return Array.from({ length: n }, () => line);
}

function bar(commands: string[], lines: string[]): string {
  return [...commands, ...lines, '--'].join('\n');
}

export function buildCameraPreviewKsh(): string {
  const header = [
    'title=Camera Preview',
    'artist=webvoltex',
    't=120',
    'difficulty=EXH',
    'level=16',
    'bg=horizon',
    'o=0',
    '--',
  ].join('\n');

  // Bar 0 (0–2000): chips, BT hold, FX hold. Camera at rest.
  const notes = bar(
    ['tilt=normal'],
    [
      '1000|20|--',
      '0100|00|--',
      '0010|00|--',
      '0001|02|--',
      '2200|10|--',
      ...repeat('2200|10|--', 5),
      '0000|00|--',
      '1111|22|--',
      ...repeat('0000|00|--', 4),
    ],
  );

  // Bar 1 (2000–4000): left laser held at the far left. tilt=biggest rolls the highway.
  const roll = bar(
    ['tilt=biggest'],
    [
      '0000|00|0-',
      ...repeat('0000|00|:-', 14),
      '0000|00|0-',
    ],
  );

  // Bar 2 (4000–6000): the next value is adjacent and not ':', so it is a slam,
  // then the sweep sits on the right. Right laser enters beside it.
  const slam = bar(
    ['tilt=biggest'],
    [
      '1000|20|o0',
      ...repeat('0000|00|::', 14),
      '0100|02|pp',
    ],
  );

  // Bar 3 (6000–8000): lasers end. Pitch and zoom ease in over the bar.
  const tilt = bar(
    ['tilt=normal', 'zoom_top=-8;2000', 'zoom_bottom=12;2000'],
    [
      '0000|00|--',
      '1000|20|--',
      '0100|00|--',
      '0010|02|--',
      '0001|00|--',
      '1111|22|--',
      '2000|10|--',
      ...repeat('2000|10|--', 4),
      '0000|00|--',
      ...repeat('0000|00|--', 4),
    ],
  );

  // Bar 4 (8000–10000): zoom returns, rotation_speed adds a spin.
  const spin = bar(
    ['rotation_speed=8', 'zoom_top=0;600', 'zoom_bottom=0;600'],
    [
      '1000|00|--',
      '0100|00|--',
      '0010|20|--',
      '0001|02|--',
      '1111|00|--',
      ...repeat('0000|00|--', 11),
    ],
  );

  // Bar 5 (10000–12000): spin returns (a swing) and both lasers sit on the right.
  const swing = bar(
    ['rotation_speed=-8', 'tilt=normal'],
    [
      '0000|00|pp',
      ...repeat('0010|00|::', 8),
      ...repeat('0000|00|::', 7),
    ],
  );

  return [header, notes, roll, slam, tilt, spin, swing].join('\n');
}

export function buildCameraPreviewChart(): Chart {
  return parseKSH(buildCameraPreviewKsh());
}
