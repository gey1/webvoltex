import { describe, expect, it } from 'vitest';
import { formatTrackTransform } from '@/lib/trackTransform';
import { buildCameraPreviewChart, PREVIEW_MARKS } from '@/lib/previewChart';
import { isSlamSegment } from '@/lib/laserEngine';
import { getDefaultSettings } from '@/lib/settings';

describe('track transform', () => {
  it('keeps rotateX then rotateZ as the highway transform and passes swing and scale through', () => {
    const css = formatTrackTransform({
      translateX: 12,
      translateY: 0,
      scaleX: 1.25,
      scaleY: 1,
      rotateX: 56,
      rotateZ: -8,
    });
    expect(css).toBe('translate(12px, 0px) scale(1.25, 1) rotateX(56deg) rotateZ(-8deg)');
  });

  it('treats a missing swing or lane-split scale as identity', () => {
    const css = formatTrackTransform({ translateY: 0, scaleY: 1, rotateX: 56, rotateZ: 0 });
    expect(css.startsWith('translate(0px, 0px) scale(1, 1) ')).toBe(true);
    expect(css.endsWith('rotateX(56deg) rotateZ(0deg)')).toBe(true);
  });
});

describe('camera preview chart', () => {
  const chart = buildCameraPreviewChart();

  it('has a slam, a full roll, pitch, and a spin that swings back', () => {
    const slams = chart.lasers.flatMap((laser) => {
      const hits = [];
      for (let i = 0; i < laser.points.length - 1; i++) {
        const a = laser.points[i];
        const b = laser.points[i + 1];
        if (isSlamSegment(a, b, 120)) hits.push(a.time);
      }
      return hits;
    });
    expect(slams.length).toBeGreaterThan(0);
    expect(slams[0]).toBeGreaterThanOrEqual(PREVIEW_MARKS.roll);
    expect(slams[0]).toBeLessThanOrEqual(PREVIEW_MARKS.slam);

    expect(chart.camera.tilts.some((t) => t.mode === 3)).toBe(true);
    expect(chart.camera.zoomTop.some((p) => Math.abs(p.end - -0.08) < 1e-9)).toBe(true);
    expect(chart.camera.zoomBottom.some((p) => Math.abs(p.end - 0.12) < 1e-9)).toBe(true);
    expect(chart.camera.spins.map((s) => s.kind)).toEqual(['full', 'swing']);
    expect(chart.camera.spins.map((s) => s.direction)).toEqual([1, -1]);
  });
});

describe('gameplay skin setting', () => {
  it('defaults to the exceed-gear skin', () => {
    expect(getDefaultSettings().gameplaySkin).toBe('exceed-gear');
  });
});
