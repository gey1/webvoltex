// Dev stills for the gameplay camera. Not linked from the menus.
// Open /camera-lab. Each cell is the real CSS transform on a 2400px highway,
// scaled into a clipped viewport the way the playfield is.

import { useMemo } from 'react';
import {
  createCameraRuntime,
  emptyCameraChart,
  highwayTransformCss,
  spinTransformCss,
  stepCamera,
  type CameraChart,
  type HighwayPose,
  type LaserView,
} from '@/lib/cameraController';
import { parseKSH } from '@/lib/kshParser';

const HW_W = 740;
const HW_H = 2400;

function runPose(chart: CameraChart, time: number, lasers: LaserView[], frameMs = 1000 / 60): HighwayPose {
  const rt = createCameraRuntime();
  let pose = stepCamera(rt, chart, {
    timeMs: 0, dtSec: frameMs / 1000, beatMs: 500, lasers,
    trackWidthPx: 360, perspectivePx: 620, basePitchDeg: 56,
  });
  for (let t = frameMs; t <= time + 0.01; t += frameMs) {
    pose = stepCamera(rt, chart, {
      timeMs: Math.min(t, time), dtSec: frameMs / 1000, beatMs: 500, lasers,
      trackWidthPx: 360, perspectivePx: 620, basePitchDeg: 56,
    });
  }
  return pose;
}

function Frame({
  label,
  pose,
  legacy = false,
  split = 0,
}: {
  label: string;
  pose: HighwayPose;
  legacy?: boolean;
  split?: number;
}) {
  const roll = pose.laserRollDeg + pose.spinRollDeg;
  // Legacy rolls the unpitched plane (the bug). The real path pitches inside
  // a perspective, then spins that projection in the screen plane.
  const inner = legacy
    ? `rotateX(${pose.rotateX}deg) rotateZ(${roll}deg)`
    : highwayTransformCss({ ...pose, spinRollDeg: 0 });
  const outer = legacy ? 'none' : spinTransformCss(pose);
  const gap = split * 60;
  return (
    <figure data-testid="camera-frame" style={{ margin: 0, width: 220 }}>
      <div style={{
        width: 220, height: 300, overflow: 'hidden', position: 'relative',
        background: '#07070f', border: '1px solid #2a3550',
      }}>
        <div style={{
          position: 'absolute', left: '50%', bottom: 28,
          width: HW_W, height: HW_H,
          transform: `translateX(-50%) scale(0.155) ${outer === 'none' ? '' : outer}`,
          transformOrigin: 'bottom center',
        }}>
          <div style={{ width: '100%', height: '100%', perspective: `${pose.perspective}px`, perspectiveOrigin: '50% 85%' }}>
            <div style={{
              width: '100%', height: '100%',
              transform: inner,
              transformOrigin: '50% 100%',
              background: gap === 0
                ? 'linear-gradient(#12182c, #1c2744 40%, #24345c)'
                : `linear-gradient(#12182c, #1c2744), linear-gradient(#12182c, #1c2744)`,
              backgroundRepeat: 'no-repeat',
              backgroundSize: gap === 0 ? '100% 100%' : `calc(50% - ${gap / 2}px) 100%, calc(50% - ${gap / 2}px) 100%`,
              backgroundPosition: gap === 0 ? '0 0' : `left top, right top`,
              boxShadow: 'inset 0 0 0 8px rgba(0,180,255,0.35)',
            }}>
              <div style={{ position: 'absolute', left: '18%', right: '18%', top: 0, bottom: 0, display: 'flex' }}>
                {[0, 1, 2, 3].map(i => (
                  <div key={i} style={{ flex: 1, borderLeft: '2px solid rgba(80,110,180,0.45)' }} />
                ))}
              </div>
              <div style={{
                position: 'absolute', left: '8%', right: '8%', top: 36, height: 28,
                background: '#ffd24a', boxShadow: '0 0 24px #ffd24a',
              }} />
              <div style={{
                position: 'absolute', left: 0, right: 0, bottom: 48, height: 10,
                background: 'linear-gradient(90deg, #00bbff, #ff1155, #ff00aa)',
                boxShadow: '0 0 18px #ff1155',
              }} />
            </div>
          </div>
        </div>
      </div>
      <figcaption style={{ color: '#c9d6ee', font: '12px/1.35 ui-sans-serif, system-ui', marginTop: 6, minHeight: 34 }}>
        {label}
      </figcaption>
    </figure>
  );
}

export default function CameraLab() {
  const cells = useMemo(() => {
    const rollChart = emptyCameraChart();
    const laser: LaserView[] = [{ side: 0, points: [{ time: 0, value: 1 }, { time: 5000, value: 1 }] }];
    const zoom = parseKSH(`title=z\nt=120\nver=171\n--\nzoom_top=0\nzoom_bottom=0\nzoom_side=0\n0000|00|--\n0000|00|--\n0000|00|--\n0000|00|--\n--\nzoom_top=100\nzoom_bottom=100\nzoom_side=100\n0000|00|--\n`).camera;
    const spin = parseKSH(`title=s\nt=120\nver=171\n--\n0000|00|0-@(192\n0000|00|o-\n${'0000|00|--\n'.repeat(30)}--\n0000|00|0-@<192;90\n0000|00|o-\n${'0000|00|--\n'.repeat(30)}--\n0000|00|-oS<192\n0000|00|-0\n${'0000|00|--\n'.repeat(30)}`).camera;
    const full = spin.spins[0];
    const half = spin.spins[1];
    const swing = spin.spins[2];
    const split = parseKSH(`title=c\nt=120\nver=171\n--\ncenter_split=100\n0000|00|--\n`).camera;

    const roll = (ms: number) => runPose(rollChart, ms, laser);
    const at = (chart: CameraChart, ms: number) => runPose(chart, ms, []);

    return [
      { label: `Roll 0ms  ${roll(0).laserRollDeg.toFixed(1)}°`, pose: roll(0) },
      { label: `Roll 80ms  ${roll(80).laserRollDeg.toFixed(1)}°`, pose: roll(80) },
      { label: `Roll 200ms  ${roll(200).laserRollDeg.toFixed(1)}°`, pose: roll(200) },
      { label: `Roll 800ms  ${roll(800).laserRollDeg.toFixed(1)}°`, pose: roll(800) },
      { label: `Zoom start  pitch ${at(zoom, 0).rotateX.toFixed(1)}°`, pose: at(zoom, 0) },
      { label: `Zoom halfway  pitch ${at(zoom, 1000).rotateX.toFixed(1)}°`, pose: at(zoom, 1000) },
      { label: `Zoom arrived  pitch ${at(zoom, 2000).rotateX.toFixed(1)}°  side ${at(zoom, 2000).zoomSidePx.toFixed(0)}px`, pose: at(zoom, 2000) },
      { label: `Full spin 0%  ${at(spin, full.time).spinRollDeg.toFixed(0)}°`, pose: at(spin, full.time) },
      { label: `Full spin 25%  ${at(spin, full.time + full.durationMs * 0.25).spinRollDeg.toFixed(0)}°`, pose: at(spin, full.time + full.durationMs * 0.25) },
      { label: `Full spin 50%  ${at(spin, full.time + full.durationMs * 0.375).spinRollDeg.toFixed(0)}°`, pose: at(spin, full.time + full.durationMs * 0.375) },
      { label: `Full spin 75%  ${at(spin, full.time + full.durationMs * 0.55).spinRollDeg.toFixed(0)}°`, pose: at(spin, full.time + full.durationMs * 0.55) },
      { label: 'OLD order at 90° — leaves the frame', pose: { ...at(spin, full.time), spinRollDeg: 90, laserRollDeg: 0 }, legacy: true },
      { label: `Half-spin peak  ${at(spin, half.time + half.durationMs * 0.34).spinRollDeg.toFixed(0)}°`, pose: at(spin, half.time + half.durationMs * 0.34) },
      { label: `Swing  ${at(spin, swing.time + swing.durationMs * 0.15).swingPx.toFixed(0)}px`, pose: at(spin, swing.time + swing.durationMs * 0.15) },
      { label: 'center_split = 100', pose: at(split, 0), split: 1 },
    ];
  }, []);

  return (
    <main style={{ background: '#05050c', minHeight: '100vh', color: '#e8eefc', padding: 20 }}>
      <h1 style={{ font: '600 18px ui-sans-serif, system-ui', margin: '0 0 8px' }}>Camera lab</h1>
      <p style={{ margin: '0 0 16px', color: '#8ea0c4', font: '13px/1.4 ui-sans-serif, system-ui', maxWidth: 720 }}>
        Each cell clips like the playfield. Roll eases from 0° to −10°. Zoom pitch walks from 56° toward ~43°.
        A full spin stays inside the cell. The old rotate-then-pitch order at 90° does not.
      </p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
        {cells.map(cell => (
          <Frame key={cell.label} label={cell.label} pose={cell.pose} legacy={cell.legacy} split={cell.split} />
        ))}
      </div>
    </main>
  );
}
