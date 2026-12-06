import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';
import {
  MAX_ROLL_ANGLE,
  PITCH_UNIT,
  USC_SWING_PEAK_DEG,
  ZOOM_POW,
  createCameraRuntime,
  emptyCameraChart,
  graphValueAt,
  highwayTransformCss,
  insertGraph,
  laneHideAt,
  laserRollContribution,
  pitchScale,
  projectHighwayPoint,
  spinLengthToMs,
  stepCamera,
  swingRoll,
  zoomBottomTranslateZ,
  type CameraChart,
  type LaserView,
} from '@/lib/cameraController';
import { parseKSH } from '@/lib/kshParser';
import { isSlamSegment } from '@/lib/laserEngine';

function ksh(name: string): string {
  return readFileSync(`src/test/fixtures/camera/${name}`, 'utf8');
}

function poseAt(
  chart: CameraChart,
  time: number,
  lasers: LaserView[] = [],
  dt = 1 / 60,
  rt = createCameraRuntime(),
) {
  return stepCamera(rt, chart, {
    timeMs: time,
    dtSec: dt,
    beatMs: 500,
    lasers,
    trackWidthPx: 360,
    perspectivePx: 620,
    basePitchDeg: 56,
  });
}

/** Step `rt` from 0 to `time` in fixed frames so roll easing actually runs. */
function play(
  chart: CameraChart,
  time: number,
  lasers: LaserView[],
  frameMs = 1000 / 60,
) {
  const rt = createCameraRuntime();
  let pose = poseAt(chart, 0, lasers, frameMs / 1000, rt);
  for (let t = frameMs; t <= time + 0.1; t += frameMs) {
    pose = stepCamera(rt, chart, {
      timeMs: Math.min(t, time),
      dtSec: frameMs / 1000,
      beatMs: 500,
      lasers,
      trackWidthPx: 360,
      perspectivePx: 620,
      basePitchDeg: 56,
    });
  }
  return { rt, pose };
}

describe('USC pitch and zoom formulas', () => {
  it('matches PitchScaleFunc for landscape', () => {
    const cases: [number, number][] = [
      [0, 0],
      [1, 0.8497316636851521],
      [-1, -0.7625],
      [3, 2.549194991055456],
      [5.59, 4.75],
      [6, 5.213728550701096],
      [12, 12],
      [24, 24],
      [-12, -12],
      [-24, -24],
    ];
    for (const [input, expected] of cases) {
      expect(pitchScale(input)).toBeCloseTo(expected, 6);
    }
    expect(pitchScale(1) * PITCH_UNIT).toBeCloseTo(12.74597, 3);
  });

  it('matches GetZoomedTransform distance change', () => {
    expect(ZOOM_POW).toBeCloseTo(1.65);
    // p=1: translateZ = -P * (pow(ZOOM_POW, -1^1.35) - 1)
    expect(zoomBottomTranslateZ(1, 620)).toBeCloseTo(244.2424, 2);
    expect(zoomBottomTranslateZ(-1, 620)).toBeCloseTo(-320.854, 2);
    expect(zoomBottomTranslateZ(0, 620)).toBeCloseTo(0, 5);
  });

  it('Swing peaks near 58°, which EG half-spins scale to the chart degree', () => {
    let peak = 0;
    for (let i = 0; i <= 2000; i++) peak = Math.max(peak, swingRoll(i / 2000));
    expect(peak * 360).toBeCloseTo(USC_SWING_PEAK_DEG, 2);
    expect(peak * 360).toBeGreaterThan(57);
    expect(peak * 360).toBeLessThan(59);
  });
});

describe('ksh camera graphs', () => {
  it('linearly interpolates zoom between commands and slams same-tick pairs', () => {
    const parsed = parseKSH(ksh('zoom.ksh'));
    const chart = parsed.camera;
    expect(chart.ver).toBe(171);
    expect(chart.legacyZoomClamp).toBe(false);
    const bottom = chart.zoomBottom;
    expect(bottom.map(p => [p.time, p.start, p.end])).toEqual([
      [0, 0, 0],
      [2000, 1, 1],
      [4000, 1, -1],
    ]);
    expect(graphValueAt(bottom, 1000)).toBeCloseTo(0.5, 5);
    expect(graphValueAt(bottom, 2000)).toBeCloseTo(1, 5);
    expect(graphValueAt(bottom, 3000)).toBeCloseTo(1, 5);
    expect(graphValueAt(bottom, 4000)).toBeCloseTo(-1, 5);
    // Values are chart-units / 100. The old parser stored 100 and then clamped the pitch.
    expect(chart.zoomTop[1].end).toBeCloseTo(1, 5);
    expect(chart.zoomSide[1].end).toBeCloseTo(1, 5);
  });

  it('does not snap a zoom change inside one frame', () => {
    const chart = parseKSH(ksh('zoom.ksh')).camera;
    const early = poseAt(chart, 0);
    const mid = poseAt(chart, 1000);
    const late = poseAt(chart, 2000);
    // zoom_top 0 → 1 adds ~12.7° of pitch, subtracted from the 56° base.
    expect(early.rotateX).toBeCloseTo(56, 3);
    expect(mid.rotateX).toBeCloseTo(56 - pitchScale(0.5) * PITCH_UNIT, 3);
    expect(late.rotateX).toBeCloseTo(56 - pitchScale(1) * PITCH_UNIT, 3);
    expect(Math.abs(mid.rotateX - early.rotateX)).toBeGreaterThan(4);
    expect(Math.abs(late.rotateX - mid.rotateX)).toBeGreaterThan(4);
    // zoom_bottom 0.5 is partway to the p=1 dolly, not an instant jump to it.
    expect(mid.translateZ).toBeCloseTo(zoomBottomTranslateZ(0.5, 620), 2);
    expect(mid.translateZ).toBeLessThan(zoomBottomTranslateZ(1, 620) - 50);
  });

  it('shifts zoom_side and opens center_split', () => {
    const zoom = parseKSH(ksh('zoom.ksh')).camera;
    const atSide = poseAt(zoom, 2000);
    expect(atSide.zoomSidePx).toBeGreaterThan(100);
    expect(atSide.zoomSidePx).toBeCloseTo(1 * ((5 * 100) / (6 * 116) / 2) * 360, 3);

    const split = parseKSH(ksh('split.ksh')).camera;
    expect(graphValueAt(split.centerSplit, 1000)).toBeCloseTo(0.5, 5);
    expect(graphValueAt(split.centerSplit, 2000)).toBeCloseTo(1, 5);
    // Same-tick pair jumps back to 0.
    expect(split.centerSplit[2]).toMatchObject({ time: 4000, start: 1, end: 0 });
    expect(graphValueAt(split.centerSplit, 4000)).toBeCloseTo(0, 5);
  });

  it('clamps zoom to ±300 when ver is missing or below 167', () => {
    const chart = parseKSH(ksh('legacy-zoom.ksh'));
    expect(chart.camera.ver).toBeNull();
    expect(chart.camera.legacyZoomClamp).toBe(true);
    expect(chart.camera.zoomTop[0].end).toBeCloseTo(3, 5);
  });

  it('parses tilt modes, deprecated names, keep, and manual degrees', () => {
    const chart = parseKSH(ksh('tilt.ksh'));
    const modes = chart.camera.tilts.map(t => `${t.time}:${t.mode}${t.keep ? 'k' : ''}`);
    expect(modes).toEqual([
      '0:1',
      '2000:2',
      '4000:3',
      '6000:0',
      '8000:1k',
      '10000:2',       // deprecated `big`
      '12000:2k',      // deprecated `keep` = keep_bigger
      '14000:4',
      '16000:4', // tilt=0
      '16000:4', // tilt=6, same tick, graph slam
    ]);
    // tilt=6 is -60°. Stored in roll units (degrees/360).
    const manual = chart.camera.manualTilt;
    const slam = manual[manual.length - 1];
    expect(slam.time).toBe(16000);
    expect(slam.start).toBeCloseTo(0, 5);
    expect(slam.end).toBeCloseTo(6 * -(10 / 360), 5);
  });
});

describe('laser roll', () => {
  const heldRight: LaserView[] = [{
    side: 0,
    points: [
      { time: 0, value: 1 },
      { time: 8000, value: 1 },
    ],
  }];

  it('uses USC side contributions, not (position - 0.5)', () => {
    expect(laserRollContribution(0, 0)).toBeCloseTo(0);
    expect(laserRollContribution(0, 1)).toBeCloseTo(-1);
    expect(laserRollContribution(1, 0)).toBeCloseTo(1);
    expect(laserRollContribution(1, 1)).toBeCloseTo(0);
    // Both centred cancels. Both at the outer edges is the slow-tilt pose and also cancels.
    expect(laserRollContribution(0, 0.5) + laserRollContribution(1, 0.5)).toBeCloseTo(0);
  });

  it('eases toward the laser instead of snapping', () => {
    const chart = emptyCameraChart();
    chart.legacyZoomClamp = false;
    const snap = play(chart, 16, heldRight);
    const settled = play(chart, 800, heldRight);
    // Full normal roll is -10°. One frame must still be on the way.
    expect(snap.pose.laserRollDeg).toBeLessThan(-0.2);
    expect(snap.pose.laserRollDeg).toBeGreaterThan(-3);
    expect(settled.pose.laserRollDeg).toBeCloseTo(-10, 1);
    expect(settled.rt.rollIntensity).toBeCloseTo(MAX_ROLL_ANGLE);
  });

  it('scales roll by normal / bigger / biggest and zeroes it', () => {
    const chart = parseKSH(ksh('tilt.ksh')).camera;
    // t=2000 switches to bigger (17.5°). One frame later the roll has left
    // -10° but has not jumped to the new target.
    const justBigger = play(chart, 2016, heldRight);
    const biggerSettled = play(chart, 3200, heldRight);
    const biggest = play(chart, 5200, heldRight);
    const zero = play(chart, 7200, heldRight);
    expect(justBigger.pose.laserRollDeg).toBeLessThan(-10.3);
    expect(justBigger.pose.laserRollDeg).toBeGreaterThan(-14);
    expect(biggerSettled.pose.laserRollDeg).toBeCloseTo(-17.5, 0);
    expect(biggest.pose.laserRollDeg).toBeCloseTo(-25, 0);
    expect(Math.abs(zero.pose.laserRollDeg)).toBeLessThan(1);
  });

  it('keep holds the roll when the laser comes back', () => {
    const chart = emptyCameraChart();
    chart.tilts.push({ time: 0, mode: 1, keep: true });
    const sweep: LaserView[] = [{
      side: 0,
      points: [
        { time: 0, value: 1 },
        { time: 900, value: 1 },
        { time: 1100, value: 0 },
        { time: 3000, value: 0 },
      ],
    }];
    expect(isSlamSegment(sweep[0].points[1], sweep[0].points[2], 120)).toBe(false);
    const kept = play(chart, 2000, sweep);
    expect(kept.pose.laserRollDeg).toBeCloseTo(-10, 0);

    const released = emptyCameraChart();
    released.tilts.push({ time: 0, mode: 1, keep: false });
    const followed = play(released, 2000, sweep);
    expect(followed.pose.laserRollDeg).toBeGreaterThan(-4);
  });

  it('returns to centre slowly when both laser outputs are zero', () => {
    const chart = emptyCameraChart();
    const rt = createCameraRuntime();
    rt.critLineRoll = -MAX_ROLL_ANGLE;
    rt.actualRoll = -MAX_ROLL_ANGLE;
    const pose = stepCamera(rt, chart, {
      timeMs: 100,
      dtSec: 0.1,
      beatMs: 500,
      lasers: [],
      trackWidthPx: 360,
      perspectivePx: 620,
    });
    // Slow tilt divides the 40°/s crit speed by 4 once |roll| > 1° → 10°/s.
    // 0.1s from -10° lands near -9°, not -6° (the unslowed step).
    expect(pose.laserRollDeg).toBeGreaterThan(-9.6);
    expect(pose.laserRollDeg).toBeLessThan(-8.2);
  });

  it('kicks on a terminal slam and then releases', () => {
    const chart = emptyCameraChart();
    const lasers: LaserView[] = [{
      side: 0,
      points: [
        { time: 0, value: 0 },
        { time: 400, value: 0 },
        { time: 400, value: 1 },
      ],
    }];
    expect(isSlamSegment(lasers[0].points[1], lasers[0].points[2], 120)).toBe(true);
    const during = play(chart, 450, lasers);
    const after = play(chart, 900, lasers);
    expect(during.pose.laserRollDeg).toBeLessThan(-0.4);
    expect(during.pose.laserRollDeg).toBeGreaterThan(-8);
    expect(Math.abs(after.pose.laserRollDeg)).toBeLessThan(Math.abs(during.pose.laserRollDeg));
  });

  it('parses a laser sweep without treating later characters as extra points', () => {
    const chart = parseKSH(ksh('lasers.ksh'));
    const left = chart.lasers.filter(l => l.side === 0);
    expect(left.length).toBeGreaterThan(0);
    const values = left[0].points.map(p => p.value);
    expect(values[0]).toBeCloseTo(0);
    expect(values[values.length - 1]).toBeCloseTo(1);
    // Continuation ticks must not insert samples.
    expect(left[0].points.length).toBe(2);
  });
});

describe('lane spin and swing', () => {
  it('parses @( @) @< S< and does not eat the length digits as laser positions', () => {
    const chart = parseKSH(ksh('spins.ksh'));
    expect(chart.camera.spins).toHaveLength(4);
    const [fullL, fullR, half, swing] = chart.camera.spins;
    expect(fullL).toMatchObject({ kind: 'full', direction: -1, rotations: 1 });
    expect(fullL.durationMs).toBeCloseTo(spinLengthToMs(192, 120), 3);
    expect(fullR).toMatchObject({ kind: 'full', direction: 1, rotations: 2 });
    expect(fullR.durationMs).toBeCloseTo(spinLengthToMs(96, 120), 3);
    expect(half).toMatchObject({ kind: 'half', direction: -1, maxDegrees: 90 });
    expect(swing).toMatchObject({ kind: 'swing', direction: -1, amplitude: 250, frequency: 3, decay: 2 });

    for (const laser of chart.lasers) {
      for (const p of laser.points) {
        expect(p.value).toBeGreaterThanOrEqual(0);
        expect(p.value).toBeLessThanOrEqual(1);
      }
      // Duration digits (1, 9, 2) must not become laser samples.
      expect(laser.points.length).toBeLessThanOrEqual(2);
    }
  });

  it('unwinds a full spin through more than 20° and a 2-rotation spin through 540°', () => {
    const parsed = parseKSH(ksh('spins.ksh'));
    const chart = parsed.camera;
    const full = chart.spins[0];
    // progress 0.375 → halfway through the 0.375 spin phase → 180°.
    const mid = poseAt(chart, full.time + full.durationMs * 0.375);
    expect(mid.spinRollDeg).toBeCloseTo(180, 1);
    expect(Math.abs(mid.spinRollDeg)).toBeGreaterThan(20);

    const twice = chart.spins[1];
    // Remaining fraction 0.75 of a 2-turn spin is -540°.
    const deep = poseAt(chart, twice.time + twice.durationMs * 0.1875);
    expect(deep.spinRollDeg).toBeCloseTo(-540, 0);
  });

  it('peaks a half-spin at the chart degree, not USC Swing\'s fixed ~58°', () => {
    const chart = parseKSH(ksh('spins.ksh')).camera;
    const half = chart.spins[2];
    let peak = 0;
    const rt = createCameraRuntime();
    for (let t = half.time; t < half.time + half.durationMs; t += 16) {
      const pose = stepCamera(rt, chart, {
        timeMs: t,
        dtSec: 0.016,
        beatMs: 500,
        lasers: [],
        trackWidthPx: 360,
        perspectivePx: 620,
      });
      peak = Math.max(peak, Math.abs(pose.spinRollDeg));
    }
    expect(peak).toBeGreaterThan(85);
    expect(peak).toBeLessThan(95);
  });

  it('swings sideways and does not roll the highway away', () => {
    const chart = parseKSH(ksh('spins.ksh')).camera;
    const swing = chart.spins[3];
    let peak = 0;
    let maxRoll = 0;
    const rt = createCameraRuntime();
    const dur = swing.durationMs * 0.5;
    for (let t = swing.time; t < swing.time + dur * 2; t += 16) {
      const pose = stepCamera(rt, chart, {
        timeMs: t,
        dtSec: 0.016,
        beatMs: 500,
        lasers: [],
        trackWidthPx: 360,
        perspectivePx: 620,
      });
      peak = Math.max(peak, Math.abs(pose.swingPx));
      maxRoll = Math.max(maxRoll, Math.abs(pose.spinRollDeg));
    }
    expect(peak).toBeGreaterThan(40);
    expect(maxRoll).toBeLessThan(1);
  });

  it('keeps a 90° spin inside the view and the old transform order does not', () => {
    const pose = {
      rotateX: 56,
      laserRollDeg: 0,
      spinRollDeg: 90,
      zoomSidePx: 0,
      swingPx: 0,
      translateZ: 0,
      shakeDeg: 0,
      centerSplit: 0,
      perspective: 620,
    };
    const far = projectHighwayPoint(pose, 0, 2400, 'usc');
    const farLegacy = projectHighwayPoint(pose, 0, 2400, 'legacy');
    const near = projectHighwayPoint(pose, 0, 400, 'usc');
    expect(Math.abs(far.x)).toBeLessThan(450);
    expect(Math.abs(near.x)).toBeLessThan(250);
    expect(Math.abs(farLegacy.x)).toBeGreaterThan(2000);
    const css = highwayTransformCss(pose);
    expect(css.indexOf('rotateX')).toBeGreaterThan(css.indexOf('rotateZ'));
  });
});

function slamMeasure(lines: string[]): string {
  const body = [...lines];
  while (body.length < 32) body.push('0000|00|--');
  return body.join('\n') + '\n--\n';
}

describe('spins stay on the slam they were written on', () => {
  it('does not leak a spin onto a later slam after the laser ends', () => {
    const kshText = [
      'title=spin-leak',
      't=120',
      'ver=171',
      '--',
      slamMeasure(['0000|00|0-@(192', '0000|00|--']),
      slamMeasure(['0000|00|0-', '0000|00|o-']),
    ].join('\n');
    expect(parseKSH(kshText).camera.spins).toHaveLength(0);
  });

  it('keeps one spin when both lasers slam on the suffix tick', () => {
    const kshText = ['title=both', 't=120', 'ver=171', '--', slamMeasure(['0000|00|0o@(192', '0000|00|o0'])].join('\n');
    const spins = parseKSH(kshText).camera.spins;
    expect(spins).toHaveLength(1);
    expect(spins[0]).toMatchObject({ kind: 'full', direction: -1 });
  });
});

describe('zoom dolly and lane toggle', () => {
  it('does not clamp zoom_bottom=-200', () => {
    const chart = parseKSH('title=z\nt=120\nver=171\n--\nzoom_bottom=-200\n0000|00|--\n').camera;
    const pose = poseAt(chart, 0);
    expect(pose.translateZ).toBeCloseTo(zoomBottomTranslateZ(-2, 620), 1);
    expect(pose.translateZ).toBeLessThan(-840);
  });

  it('fades the highway out and back on lane_toggle', () => {
    const chart = parseKSH(
      'title=lane\nt=120\nver=171\n--\nlane_toggle=192\n0000|00|--\n0000|00|--\n0000|00|--\n0000|00|--\n--\nlane_toggle=192\n0000|00|--\n',
    ).camera;
    expect(chart.laneToggles).toHaveLength(2);
    expect(chart.laneToggles[0].durationMs).toBeCloseTo(2000, 0);
    expect(laneHideAt(chart.laneToggles, 0)).toBeCloseTo(0, 2);
    expect(laneHideAt(chart.laneToggles, 1000)).toBeCloseTo(0.5, 2);
    expect(laneHideAt(chart.laneToggles, 2000)).toBeCloseTo(1, 2);
    expect(laneHideAt(chart.laneToggles, 3000)).toBeCloseTo(0.5, 2);
  });
});

describe('camera step cost', () => {
  it('stays cheap across a few thousand frames', () => {
    const chart = emptyCameraChart();
    chart.legacyZoomClamp = false;
    for (let i = 0; i < 80; i++) insertGraph(chart.zoomTop, i * 200, (i % 5) / 5);
    for (let i = 0; i < 40; i++) insertGraph(chart.zoomBottom, i * 400, (i % 3) - 1);
    const lasers: LaserView[] = [];
    for (let i = 0; i < 60; i++) {
      lasers.push({
        side: (i % 2) as 0 | 1,
        points: [
          { time: i * 150, value: 0.2 },
          { time: i * 150 + 120, value: 0.8 },
        ],
      });
    }
    const rt = createCameraRuntime();
    const started = performance.now();
    for (let f = 0; f < 2400; f++) {
      stepCamera(rt, chart, {
        timeMs: f * 16,
        dtSec: 0.016,
        beatMs: 500,
        lasers,
        trackWidthPx: 360,
        perspectivePx: 620,
      });
    }
    expect(performance.now() - started).toBeLessThan(400);
  });
});
