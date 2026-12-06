// Dev stills for the gameplay camera. Not linked from the menus.
// Open /camera-lab. Each cell is the real CSS transform on a 2400px highway,
// scaled into a clipped viewport the way the playfield is.

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  createCameraRuntime,
  emptyCameraChart,
  highwayTransformCss,
  laneHideAt,
  spinTransformCss,
  stepCamera,
  type CameraChart,
  type HighwayPose,
  type LaserView,
} from '@/lib/cameraController';
import { parseKSH, type Chart } from '@/lib/kshParser';
import { drawEgCritLine } from '@/lib/egDraw';
import EgConsole from '@/components/EgConsole';
import { loadSettings } from '@/lib/settings';
import { createInitialState } from '@/lib/gameEngine';
import { createLaserState } from '@/lib/laserEngine';

const HW_W = 740;
const HW_H = 2400;
const TRACK_X = 190;
const TRACK_W = 360;
const JUDGE_Y = HW_H - 60;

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

function MetalBar() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = 2;
    const w = TRACK_W + 48;
    const h = 48;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.scale(dpr, dpr);
    drawEgCritLine(ctx, 24, TRACK_W, 24, 0);
  }, []);
  return (
    <canvas
      ref={ref}
      style={{
        position: 'absolute',
        left: TRACK_X - 24,
        top: JUDGE_Y - 24,
        width: TRACK_W + 48,
        height: 48,
        pointerEvents: 'none',
      }}
    />
  );
}

function Deck() {
  const settingsRef = useRef(loadSettings());
  const stateRef = useRef(createInitialState());
  const laserStateRef = useRef(createLaserState());
  const btHeldRef = useRef([false, false, false, false]);
  const fxHeldRef = useRef([false, false]);
  return (
    <div
      data-console-anchor="crit-line"
      style={{
        position: 'absolute',
        left: TRACK_X,
        top: JUDGE_Y,
        width: TRACK_W,
        zIndex: 6,
        pointerEvents: 'none',
      }}
    >
      <EgConsole
        width={TRACK_W}
        settingsRef={settingsRef}
        stateRef={stateRef}
        laserStateRef={laserStateRef}
        btHeldRef={btHeldRef}
        fxHeldRef={fxHeldRef}
      />
    </div>
  );
}

function Frame({
  label,
  pose,
  legacy = false,
  split = 0,
  laneHide = 0,
  stillId,
}: {
  label: string;
  pose: HighwayPose;
  legacy?: boolean;
  split?: number;
  laneHide?: number;
  stillId?: string;
}) {
  const roll = pose.laserRollDeg + pose.spinRollDeg;
  // Legacy rolls the unpitched plane (the bug). The real path pitches inside
  // a perspective, then spins that projection in the screen plane.
  const inner = legacy
    ? `rotateX(${pose.rotateX}deg) rotateZ(${roll}deg)`
    : highwayTransformCss({ ...pose, spinRollDeg: 0 });
  const outer = legacy ? 'none' : spinTransformCss(pose);
  const gap = split * 60;
  const large = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('compare') === '1';
  const fit = large ? 0.32 : 0.155;
  const cellW = large ? 380 : 240;
  const cellH = large ? 480 : 340;
  return (
    <figure data-testid="camera-frame" data-still={stillId} style={{ margin: 0, width: cellW }}>
      <div style={{
        width: cellW, height: cellH, overflow: 'hidden', position: 'relative',
        background: '#07070f', border: '1px solid #2a3550',
      }}>
        <div style={{
          position: 'absolute', left: '50%', bottom: large ? 96 : 56,
          width: HW_W, height: HW_H,
          transform: `translateX(-50%) scale(${fit})`,
          transformOrigin: 'bottom center',
        }}>
          <div
            data-spin-layer
            style={{
              position: 'absolute',
              inset: 0,
              transform: outer,
              transformOrigin: `50% ${JUDGE_Y}px`,
            }}
          >
            <div style={{ width: '100%', height: '100%', perspective: `${pose.perspective}px`, perspectiveOrigin: '50% 85%' }}>
              <div
                data-track-group
                style={{
                  width: '100%',
                  height: '100%',
                  position: 'relative',
                  transform: inner,
                  transformOrigin: '50% 100%',
                }}
              >
                <div style={{
                  position: 'absolute',
                  left: TRACK_X,
                  top: 0,
                  width: TRACK_W,
                  height: JUDGE_Y,
                  background: gap === 0
                    ? 'linear-gradient(rgba(6,14,32,0.22), rgba(8,14,32,0.62) 42%, rgba(6,10,24,0.86) 82%, rgba(3,6,16,0.94))'
                    : 'linear-gradient(rgba(6,14,32,0.7), rgba(3,6,16,0.94)), linear-gradient(rgba(6,14,32,0.7), rgba(3,6,16,0.94))',
                  backgroundRepeat: 'no-repeat',
                  backgroundSize: gap === 0 ? '100% 100%' : `calc(50% - ${gap / 2}px) 100%, calc(50% - ${gap / 2}px) 100%`,
                  backgroundPosition: gap === 0 ? '0 0' : 'left top, right top',
                  boxShadow: 'inset 0 0 0 2px rgba(230,244,255,0.45)',
                  opacity: 1 - laneHide,
                }}>
                  <div style={{ position: 'absolute', left: '16.7%', right: '16.7%', top: 0, bottom: 0, display: 'flex' }}>
                    {[0, 1, 2, 3].map(i => (
                      <div key={i} style={{ flex: 1, borderLeft: '1px solid rgba(255,255,255,0.38)' }} />
                    ))}
                  </div>
                  <div style={{
                    position: 'absolute', left: '18%', right: '18%', top: 36, height: 18,
                    background: 'linear-gradient(#fff, #7e9bc4)',
                  }} />
                </div>
                <MetalBar />
                <Deck />
              </div>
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
  const compareOnly = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('compare') === '1';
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
      {compareOnly ? null : (
        <>
          <p style={{ margin: '0 0 16px', color: '#8ea0c4', font: '13px/1.4 ui-sans-serif, system-ui', maxWidth: 720 }}>
            Each cell clips like the playfield. Roll eases from 0° to −10°. Zoom pitch walks from 56° toward ~43°.
            A full spin stays inside the cell. The old rotate-then-pitch order at 90° does not.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
            {cells.map(cell => (
              <Frame key={cell.label} label={cell.label} pose={cell.pose} legacy={cell.legacy} split={cell.split} />
            ))}
          </div>
        </>
      )}
      <LocalChartStills />
    </main>
  );
}

/** Chart-clock seconds from the start of the chart, not the audio offset. */
const LOCAL_STILLS: { file: string; seconds: number[] }[] = [
  { file: 'Break The Speakers [MXM 19].ksh', seconds: [27.1, 27.4, 33.9, 123.4, 129] },
  { file: 'OUTRAGE [MXM 19].ksh', seconds: [18, 38.1, 69.4, 80.5] },
  { file: "HeaveИ's Rain [MXM 20].ksh", seconds: [46.7, 129.3, 129.9] },
  { file: 'Λkasha [MXM 20].ksh', seconds: [18, 63.3, 120.7] },
  { file: 'NEMSYS ARENA World Hexathlon [MXM 20].ksh', seconds: [12.6, 44.2, 51.2, 114.7] },
  { file: 'Invitation from Mr.C [MXM 19].ksh', seconds: [36, 37.3, 63.7, 64.7, 69.9] },
];

function bpmAt(chart: Chart, time: number): number {
  let bpm = chart.bpmChanges[0]?.bpm ?? 120;
  for (const b of chart.bpmChanges) {
    if (b.time <= time) bpm = b.bpm;
    else break;
  }
  return bpm;
}

function stillsAt(chart: Chart, seconds: number[]): { label: string; pose: HighwayPose; laneHide: number; stillId: string }[] {
  const rt = createCameraRuntime();
  const frame = 1000 / 30;
  let cursor = 0;
  const step = (timeMs: number, dtSec: number) => {
    const bpm = bpmAt(chart, timeMs);
    return stepCamera(rt, chart.camera, {
      timeMs,
      dtSec,
      beatMs: 60000 / Math.max(1, bpm),
      lasers: chart.lasers,
      bpmAt: (t) => bpmAt(chart, t),
      trackWidthPx: 360,
      perspectivePx: 620,
      basePitchDeg: 56,
    });
  };
  const cells: { label: string; pose: HighwayPose; laneHide: number; stillId: string }[] = [];
  for (const sec of seconds) {
    const target = sec * 1000;
    while (cursor + frame < target - 0.01) {
      cursor += frame;
      step(cursor, frame / 1000);
    }
    const pose = step(target, Math.max(0, (target - cursor) / 1000));
    cursor = target;
    const hide = laneHideAt(chart.camera.laneToggles, target);
    const slug = (chart.meta.title || 'chart').replace(/\s+/g, '-');
    cells.push({
      stillId: `${slug}-${sec}`,
      laneHide: hide,
      pose,
      label: `chart ${sec.toFixed(1)}s  pitch ${pose.rotateX.toFixed(1)}°  roll ${pose.laserRollDeg.toFixed(1)}°  spin ${pose.spinRollDeg.toFixed(0)}°  z ${pose.translateZ.toFixed(0)}  hide ${hide.toFixed(2)}`,
    });
  }
  return cells;
}

function LocalChartStills() {
  const [groups, setGroups] = useState<{ title: string; cells: { label: string; pose: HighwayPose; laneHide: number; stillId: string }[] }[]>([]);
  const [note, setNote] = useState('Looking for a local chart dump…');
  const only = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('still') : null;
  const wanted = only ? new Set(only.split(',').map((s) => s.trim()).filter(Boolean)) : null;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const loaded: { title: string; cells: { label: string; pose: HighwayPose; laneHide: number; stillId: string }[] }[] = [];
      for (const spec of LOCAL_STILLS) {
        const res = await fetch(`/local-charts/ksh/${encodeURIComponent(spec.file)}`);
        if (!res.ok) {
          if (!cancelled) setNote('No local charts mounted. Stills above are the synthetic set.');
          return;
        }
        const chart = parseKSH(await res.text());
        const cells = stillsAt(chart, spec.seconds).filter((cell) => !wanted || wanted.has(cell.stillId));
        if (cells.length) loaded.push({ title: chart.meta.title || spec.file, cells });
      }
      if (!cancelled) {
        setGroups(loaded);
        setNote('Times are seconds from the start of the chart, before the KSH audio offset.');
      }
    })();
    return () => { cancelled = true; };
  }, []);

  if (groups.length === 0) {
    return <p style={{ color: '#8ea0c4', font: '13px ui-sans-serif, system-ui' }}>{note}</p>;
  }
  return (
    <section>
      <h2 style={{ font: '600 16px ui-sans-serif, system-ui', margin: '28px 0 8px' }}>Local charts</h2>
      <p style={{ margin: '0 0 16px', color: '#8ea0c4', font: '13px/1.4 ui-sans-serif, system-ui', maxWidth: 720 }}>{note}</p>
      {groups.map(group => (
        <div key={group.title}>
          <h3 style={{ font: '600 14px ui-sans-serif, system-ui', margin: '18px 0 8px' }}>{group.title}</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
            {group.cells.map(cell => (
              <Frame key={cell.stillId} label={cell.label} pose={cell.pose} laneHide={cell.laneHide} stillId={cell.stillId} />
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
