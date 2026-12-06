import React, { useRef, useEffect, useCallback, useState, useMemo } from 'react';
import { Chart, Note, LaserSegment } from '@/lib/kshParser';
import {
  GameState, createInitialState, processInput, processMisses,
  calculateScore, calculateExScore, getGrade, getTotalObjects, TIMING_WINDOWS,
  applyLaserJudgment, processHoldTicks, processLaserScoringTicks
} from '@/lib/gameEngine';
import { CameraRuntime, createCameraRuntime, emptyCameraChart, highwayTransformCss, laneHideAt, nemsysTransformCss, spinTransformCss, stepCamera } from '@/lib/cameraController';
import { drawEgBtChip, drawEgBtHold, drawEgCritLine, drawEgFxChip, drawEgFxHold } from '@/lib/egDraw';
import {
  createEgFx, cursorAlpha, egDraw, egDrawHoldBeams, egLaserBodyAlpha, egNoteMisses, egSpawnJudgment, egSpawnSlam, egTick, laserPhase,
} from '@/lib/egEffects';
import { renderExceedGearHud } from '@/lib/egHud';
import { LaserState, createLaserState, processLaserTick, getLaserValueAtTime, isSlamSegment } from '@/lib/laserEngine';
import { InputManager } from '@/lib/inputManager';
import { AutoPlayMode, GameplaySkinId, GameSettings, loadSettings, buildKeyMap, buildKnobKeyMap } from '@/lib/settings';
import { buttonInputTime, laserInputTime, nextSlamSoundMarks } from '@/lib/laserInput';
import { effectSampleGain, SLAM_SAMPLE_KEY } from '@/lib/effectAudio';
import { EffectPlayer } from '@/lib/effectPlayer';
import SongBackground, { pickTheme } from './SongBackground';
import NemsysHud from './NemsysHud';
import EgConsole from './EgConsole';
import PracticeMenu from './PracticeMenu';
import {
  PracticeSettings, PracticeRun, DEFAULT_PRACTICE, makeInitialRun,
  evaluateSuccess, hasFailedEarly, applyResult, getStartTime, getEndTime,
  getLeadInMs, getLeadInBarsMs,
} from '@/lib/practiceMode';

const JUDGMENT_COLORS: Record<string, string> = {
  'S-CRITICAL': '#FFFF00', 'CRITICAL': '#FFD700', 'NEAR': '#AA88FF', 'ERROR': '#FF2222',
};

const GAUGE_COLORS: Record<string, { fill: string; glow: string }> = {
  'EFFECTIVE': { fill: '#00FF88', glow: '#00FF8855' },
  'EXCESSIVE': { fill: '#FF4444', glow: '#FF444455' },
  'EXCESSIVE+ARS': { fill: '#FF8800', glow: '#FF880055' },
  'MAXXIVE': { fill: '#FF00AA', glow: '#FF00AA55' },
  'MAXXIVE+ARS': { fill: '#AA00FF', glow: '#AA00FF55' },
};

// ─── Hit-effect particle system ───
interface HitParticle {
  x: number; y: number;
  vx: number; vy: number;
  life: number; maxLife: number;
  size: number;
  color: string;
  /** ring = EG splash (no gravity). spark = the classic particle. */
  mode?: 'spark' | 'ring';
  laneW?: number;
}

function spawnHitParticles(lane: number, judgment: string, getLaneX: (l: number) => number, getLaneW: (l: number) => number, judgeY: number, skin?: GameplaySkinId): HitParticle[] {
  if (judgment === 'ERROR') return [];
  const cx = getLaneX(lane) + getLaneW(lane) / 2;
  if (skin === 'exceed-gear') {
    const color = judgment === 'NEAR' ? '#C9B6FF' : judgment === 'CRITICAL' ? '#FFE08A' : '#FFFFFF';
    return [{
      x: cx,
      y: judgeY - 2,
      vx: 0, vy: 0,
      life: 0.34, maxLife: 0.34,
      size: 8,
      color,
      mode: 'ring',
      laneW: getLaneW(lane),
    }];
  }
  const isBT = lane < 4;
  const baseColor = isBT ? [200, 220, 255] : [255, 140, 40];
  const count = judgment === 'S-CRITICAL' ? 22 : judgment === 'CRITICAL' ? 16 : 10;
  const particles: HitParticle[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
    const speed = 120 + Math.random() * 280;
    const life = 0.4 + Math.random() * 0.35;
    const brightness = 0.7 + Math.random() * 0.3;
    particles.push({
      x: cx + (Math.random() - 0.5) * getLaneW(lane) * 0.6,
      y: judgeY + (Math.random() - 0.5) * 8,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 120, // bias upward
      life, maxLife: life,
      size: 3.5 + Math.random() * 4,
      color: `rgba(${Math.round(baseColor[0] * brightness)}, ${Math.round(baseColor[1] * brightness)}, ${Math.round(baseColor[2] * brightness)},`,
    });
  }
  return particles;
}

interface GameCanvasProps {
  chart: Chart;
  audioFile: File | null;
  jacketUrl?: string | null;
  /** Chart-folder audio that is not the song. Custom `fx-*_se` names load from here. */
  sampleFiles?: File[];
  practice?: boolean;
  /** Forces a skin for this session (the ?preview= harness). Does not write settings. */
  skinOverride?: GameplaySkinId;
  /** Forces autoplay for this session. Does not write settings. */
  autoplayOverride?: AutoPlayMode;
  /** Exposes window.__wvPreview.seek for the camera-follow screenshots. */
  previewApi?: boolean;
  onGameEnd: (state: GameState) => void;
  onBack: () => void;
}

const GameCanvas: React.FC<GameCanvasProps> = ({ chart, audioFile, jacketUrl, sampleFiles, practice = false, skinOverride, autoplayOverride, previewApi = false, onGameEnd, onBack }) => {
  const highwayCanvasRef = useRef<HTMLCanvasElement>(null);
  const hudCanvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const spinLayerRef = useRef<HTMLDivElement>(null);
  const trackGroupRef = useRef<HTMLDivElement>(null);
  const nemsysPerspectiveRef = useRef<HTMLDivElement>(null);
  const nemsysContainerRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<GameState>(createInitialState('EFFECTIVE', chart));
  const laserStateRef = useRef<LaserState>(createLaserState());
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const startTimeRef = useRef<number>(0);
  const audioEndedRef = useRef<{ wallMs: number; chartMs: number } | null>(null);
  const gameActiveRef = useRef(false);
  const animFrameRef = useRef<number>(0);
  const inputManagerRef = useRef<InputManager | null>(null);
  const settingsRef = useRef<GameSettings>(loadSettings());
  if (skinOverride) settingsRef.current.gameplaySkin = skinOverride;
  const autoplayOverrideRef = useRef(autoplayOverride);
  autoplayOverrideRef.current = autoplayOverride;
  const cameraRtRef = useRef<CameraRuntime>(createCameraRuntime());
  /** center_split in lane widths. Read while drawing the highway. */
  const centerSplitRef = useRef(0);
  /** 0 visible .. 1 hidden. KSH lane_toggle fade of the track surface. */
  const laneHideRef = useRef(0);
  const [countdown, setCountdown] = useState<number | null>(null);
  // Audio preload progress 0-1 (or null when no audio / already started).
  const [preloadProgress, setPreloadProgress] = useState<number | null>(0);
  const judgmentTimeRef = useRef(0);
  const knobPositionsRef = useRef<[number, number]>([0.5, 0.5]);
  const knobDeltasRef = useRef<[number, number]>([0, 0]);
  const lastGameLoopTimeRef = useRef<number>(0);
  const lastRenderTimeRef = useRef<number>(0);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [hwScale, setHwScale] = useState(1);
  const [isLandscape, setIsLandscape] = useState(false);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastMetronomeBeatRef = useRef<number>(-1);
  const jacketImgRef = useRef<HTMLImageElement | null>(null);
  // Nemsys HUD live state — mutated by input handlers, polled by NemsysHud via RAF.
  const btHeldRef = useRef<boolean[]>([false, false, false, false]);
  const fxHeldRef = useRef<boolean[]>([false, false]);
  const laserActiveRef = useRef<[boolean, boolean]>([false, false]);
  const hitParticlesRef = useRef<HitParticle[]>([]);
  const egFxRef = useRef(createEgFx());
  const effectPlayerRef = useRef<EffectPlayer | null>(null);
  const slamSoundMarksRef = useRef<[number | null, number | null]>([null, null]);

  // Practice mode state
  const [practiceSettings, setPracticeSettings] = useState<PracticeSettings>(() => ({
    ...DEFAULT_PRACTICE,
    enabled: practice,
    // endBar defaults to 0 (= play to end of song)
  }));
  const practiceSettingsRef = useRef<PracticeSettings>(practiceSettings);
  useEffect(() => { practiceSettingsRef.current = practiceSettings; }, [practiceSettings]);
  useEffect(() => {
    if (audioRef.current && practiceSettings.enabled) {
      audioRef.current.playbackRate = practiceSettings.speed;
    }
  }, [practiceSettings.speed, practiceSettings.enabled]);
  const practiceRunRef = useRef<PracticeRun>(makeInitialRun(practiceSettings.speed));
  const [practiceMenuOpen, setPracticeMenuOpen] = useState(false);
  const practiceMenuOpenRef = useRef(false);
  useEffect(() => { practiceMenuOpenRef.current = practiceMenuOpen; }, [practiceMenuOpen]);
  const [, forcePracticeUI] = useState(0);

  // Load jacket image
  useEffect(() => {
    if (jacketUrl) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => { jacketImgRef.current = img; };
      img.src = jacketUrl;
    } else {
      jacketImgRef.current = null;
    }
  }, [jacketUrl]);

  // Slam / clap / FX-chip samples. Gain is master × effect (USC master × slam/FX volume).
  useEffect(() => {
    const player = new EffectPlayer(sampleFiles ?? []);
    effectPlayerRef.current = player;
    const names = new Set<string>([SLAM_SAMPLE_KEY]);
    for (const note of chart.notes) {
      if (note.sample) names.add(note.sample);
    }
    player.preload(names);
    return () => {
      player.dispose();
      if (effectPlayerRef.current === player) effectPlayerRef.current = null;
    };
  }, [chart, sampleFiles]);

  const playNoteEffect = useCallback((note: Note | undefined, judgment: string | undefined) => {
    if (!note?.sample || !judgment || judgment === 'ERROR') return;
    const s = settingsRef.current;
    effectPlayerRef.current?.play(
      note.sample,
      effectSampleGain(s.masterVolume, s.effectVolume, note.sampleVolume ?? 1),
    );
  }, []);

  const playSlamEffect = useCallback(() => {
    const s = settingsRef.current;
    effectPlayerRef.current?.play(SLAM_SAMPLE_KEY, effectSampleGain(s.masterVolume, s.effectVolume, 1));
  }, []);

  // Base design dimensions — USC-style 6-column layout
  // Total track = 6 units: [laser lane][4 BT lanes][laser lane]
  // LASER_OVERFLOW reserves horizontal margin so wide lasers (laserrange_l/r=2x)
  // can extend past the visible track edges without being clipped by the canvas.
  const LASER_OVERFLOW = 180; // ~3 lane widths each side; covers wide=2 + body half
  const TRACK_X = 10 + LASER_OVERFLOW; // Left edge of full track
  const TRACK_W = 360; // Full track width (6 columns)
  const HW_W = 380 + LASER_OVERFLOW * 2;
  const HW_H = 2400; // Tall highway — longer = more notes visible ahead
  const LANE_W = TRACK_W / 6; // Width of one column (1/6 of track)
  const HIGHWAY_X = TRACK_X + LANE_W; // Left edge of BT area (inside laser lanes)
  const HIGHWAY_W = LANE_W * 4; // BT area width (4 columns)
  const JUDGE_Y = HW_H - 60;
  // Room under the canvas so the console (anchored at JUDGE_Y, drawn downward)
  // stays on screen. The critical line was previously flush with the viewport
  // bottom, which pushed the booth outside overflow:hidden.
  const CONSOLE_CLEARANCE = 168;
  const HUD_H = 840;
  // HUD width flexes with viewport aspect so right-anchored text (score, gauge)
  // tracks the actual screen edge instead of letterboxing into empty space.
  const HUD_W = useMemo(() => {
    if (typeof window === 'undefined') return 560;
    const vw = window.innerWidth, vh = window.innerHeight;
    if (vw <= vh) return 560; // portrait — base width
    // landscape: extend HUD to match viewport aspect, capped at 1.6× base
    const target = HUD_H * (vw / vh);
    return Math.min(Math.max(560, target), 560 * 1.6);
  }, [
    // recompute on resize via the resize listener which calls forceUpdate via setScale
    scale,
  ]);
  // Laser mapping: value 0→1 maps across effectiveWidth (5/6 of track), centered
  const LASER_EFFECTIVE_W = LANE_W * 5; // 5/6 of track
  const LASER_EFFECTIVE_X = TRACK_X + LANE_W * 0.5; // offset so 0 and 1 are at laser lane centers
  const LASER_BODY_HALF_W = LANE_W * 0.5; // Fixed horizontal half-width for laser body (1/6 of track / 2)

  // Responsive scaling — HUD always fits viewport. In landscape, highway gets
  // an extra zoom (USC-style) and HUD effectively snaps to viewport edges
  // because it's rendered as a separate scaled layer.
  useEffect(() => {
    const updateScale = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const availH = vh - 48;
      const landscape = vw > vh;
      // In landscape we widen HUD_W to match the viewport aspect, so use
      // height-driven scale so the HUD fills the screen vertically and its
      // (now wider) right-anchored elements naturally hit the screen edge.
      // In portrait keep both-axis fitting to avoid horizontal overflow.
      const hudWForScale = landscape ? Math.min(Math.max(560, 840 * (vw / vh)), 560 * 1.6) : 560;
      const baseScale = landscape
        ? Math.max(0.5, Math.min(availH / HUD_H, vw / hudWForScale, 2))
        : Math.max(0.5, Math.min(vw / hudWForScale, availH / HUD_H, 2));
      setScale(baseScale);
      setIsLandscape(landscape);
      // Landscape gets extra zoom on the highway (USC-style); default bumped
      // so highway feels closer / more "in your face" when there's screen real estate.
      const zoom = landscape ? (settingsRef.current.landscapeZoom || 1.45) : 1;
      setHwScale(baseScale * zoom);
    };
    updateScale();
    window.addEventListener('resize', updateScale);
    window.addEventListener('orientationchange', updateScale);
    return () => {
      window.removeEventListener('resize', updateScale);
      window.removeEventListener('orientationchange', updateScale);
    };
  }, []);

  // Re-apply highway zoom when settings change (e.g. user tweaks landscapeZoom)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'sdvx-web-settings' || e.key === null) {
        settingsRef.current = loadSettings();
        if (skinOverride) settingsRef.current.gameplaySkin = skinOverride;
        inputManagerRef.current?.updateSettings(settingsRef.current);
        const vw = window.innerWidth, vh = window.innerHeight;
        const availH = vh - 48;
        const landscape = vw > vh;
        const hudWForScale = landscape ? Math.min(Math.max(560, 840 * (vw / vh)), 560 * 1.6) : 560;
        const baseScale = landscape
          ? Math.max(0.5, Math.min(availH / HUD_H, vw / hudWForScale, 2))
          : Math.max(0.5, Math.min(vw / hudWForScale, availH / HUD_H, 2));
        setHwScale(baseScale * (landscape ? (settingsRef.current.landscapeZoom || 1.45) : 1));
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Metronome click
  const playMetronomeClick = useCallback((isDownbeat: boolean) => {
    if (!audioCtxRef.current) {
      audioCtxRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
    const ctx = audioCtxRef.current;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = isDownbeat ? 1200 : 800;
    osc.type = 'square';
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.06);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.06);
  }, []);

  const getCurrentBPM = useCallback((time: number): number => {
    let bpm = 120;
    for (const change of chart.bpmChanges) {
      if (change.time <= time) bpm = change.bpm;
      else break;
    }
    return bpm;
  }, [chart.bpmChanges]);

  // Precomputed cumulative beats at each BPM-change boundary so we can convert
  // any chart time → "absolute beats" in O(log N). Used for BPM-aware lane
  // speed: distance between two times in pixels = (beats(b) - beats(a)) * pxPerBeat.
  const bpmTimeline = useMemo(() => {
    const sorted = [...chart.bpmChanges].sort((a, b) => a.time - b.time);
    if (sorted.length === 0 || sorted[0].time > 0) {
      sorted.unshift({ time: 0, bpm: parseFloat(chart.meta.bpm) || 120 });
    }
    const beatsAt: number[] = [0];
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const dtMs = sorted[i].time - prev.time;
      beatsAt.push(beatsAt[i - 1] + (dtMs * prev.bpm) / 60000);
    }
    return { changes: sorted, beatsAt };
  }, [chart.bpmChanges, chart.meta.bpm]);

  const beatsAt = useCallback((time: number): number => {
    const { changes, beatsAt: cumul } = bpmTimeline;
    // binary search for last change with time <= t
    let lo = 0, hi = changes.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (changes[mid].time <= time) lo = mid; else hi = mid - 1;
    }
    const c = changes[lo];
    return cumul[lo] + ((time - c.time) * c.bpm) / 60000;
  }, [bpmTimeline]);

  // Peak BPM in the chart — used by MMOD to derive an effective HI-SPEED
  // multiplier such that scroll speed at peak BPM equals the user's target,
  // and slower sections scroll proportionally slower (still BPM-aware).
  const peakBPM = useMemo(() => {
    let peak = parseFloat(chart.meta.bpm) || 120;
    for (const c of chart.bpmChanges) if (c.bpm > peak) peak = c.bpm;
    return peak || 120;
  }, [chart.bpmChanges, chart.meta.bpm]);

  // Effective HI-SPEED multiplier honoring MMOD/CONSTANT/HI-SPEED.
  const getEffectiveHiSpeed = useCallback((): number => {
    const s = settingsRef.current;
    if (s.laneSpeedType === 'MMOD') {
      // mmodTarget = desired multiplier at peak BPM. Scale so peak BPM × hispeed
      // == mmodTarget × 120 (reference). i.e. hispeed = mmodTarget * 120 / peakBPM.
      return (s.mmodTarget * 120) / peakBPM;
    }
    return s.scrollSpeed;
  }, [peakBPM]);

  // Pixels per beat (constant regardless of BPM — that's the whole point of
  // BPM-aware scrolling). At ss=1, 120 BPM, this matches the legacy 0.8 px/ms.
  const getPxPerBeat = useCallback((): number => {
    return 400 * getEffectiveHiSpeed();
  }, [getEffectiveHiSpeed]);

  // Returns the y-coordinate on the highway for a given chart time, relative
  // to the current playback time. BPM-aware: zones with higher BPM render
  // notes farther apart in pixels, so visual density tracks musical density
  // and BPM changes don't desync notes from audio.
  const timeToY = useCallback((noteTime: number, currentTime: number): number => {
    const settings = settingsRef.current;
    const constant = settings.laneSpeedType === 'CONSTANT';
    if (constant) {
      return JUDGE_Y - (noteTime - currentTime) * 0.8 * settings.scrollSpeed;
    }
    return JUDGE_Y - (beatsAt(noteTime) - beatsAt(currentTime)) * getPxPerBeat();
  }, [beatsAt, getPxPerBeat]);

  // Approximate pixels/ms at currentTime (used to compute VISIBLE_MS bound).
  const getApproxPxPerMs = useCallback((currentTime: number): number => {
    const settings = settingsRef.current;
    const constant = settings.laneSpeedType === 'CONSTANT';
    if (constant) return 0.8 * settings.scrollSpeed;
    const bpm = getCurrentBPM(currentTime);
    return (getPxPerBeat() * bpm) / 60000;
  }, [getCurrentBPM, getPxPerBeat]);

  // BT lanes (0-3) sit within HIGHWAY area; FX lanes (4-5) span 2 BT lanes each.
  // center_split opens a gap of one lane per 100 at the middle of the highway
  // (USC Track::buttonWidth * centerSplit). Left half (BT 0-1, FX-L) shifts
  // left; right half shifts right.
  const splitGap = (): number => centerSplitRef.current * LANE_W;
  const getLaneX = (lane: number): number => {
    const base = lane < 4 ? HIGHWAY_X + lane * (HIGHWAY_W / 4) + 2 : HIGHWAY_X + (lane - 4) * (HIGHWAY_W / 2) + 2;
    const gap = splitGap();
    if (gap === 0) return base;
    const left = lane < 2 || lane === 4;
    return base + (left ? -gap / 2 : gap / 2);
  };

  const getLaneW = (lane: number): number => {
    return lane < 4 ? HIGHWAY_W / 4 - 4 : HIGHWAY_W / 2 - 4;
  };

  const showJudgment = (lane: number, judgment: string) => {
    if ((settingsRef.current.gameplaySkin || 'exceed-gear') !== 'exceed-gear') {
      if (judgment !== 'ERROR') {
        hitParticlesRef.current.push(...spawnHitParticles(lane, judgment, getLaneX, getLaneW, JUDGE_Y));
      }
      return;
    }
    egSpawnJudgment(egFxRef.current, lane, judgment, getLaneX(lane), JUDGE_Y, getLaneW(lane), performance.now());
  };

  // Convert laser value (0-1) to screen X using effective width.
  // `wide` is KSH `laserrange_l/r` multiplier (1 = normal, 2 = wide [-0.5, 1.5]).
  // Wide lasers center on 0.5 and span (wide×) the normal width — values can
  // legally fall outside [0,1] when rendered.
  const laserToX = (value: number, wide: number = 1): number => {
    const centered = (value - 0.5) * wide + 0.5;
    const x = LASER_EFFECTIVE_X + centered * LASER_EFFECTIVE_W;
    const gap = splitGap();
    if (gap === 0) return x;
    const mid = TRACK_X + TRACK_W / 2;
    if (x < mid) return x - gap / 2;
    if (x > mid) return x + gap / 2;
    return x;
  };

  /** Find wide multiplier of the laser segment active for `side` at `time`. */
  const getLaserWideAtTime = (side: number, time: number): number => {
    for (const laser of chart.lasers) {
      if (laser.side !== side) continue;
      if (laser.points.length < 2) continue;
      const first = laser.points[0];
      const last = laser.points[laser.points.length - 1];
      if (time >= first.time && time <= last.time) return laser.wide ?? 1;
    }
    return 1;
  };

  const getCurrentTime = useCallback((): number => {
    const held = (window as unknown as { __wvPreview?: { holdAt: number | null } }).__wvPreview?.holdAt;
    if (typeof held === 'number') return held;
    const settings = settingsRef.current;
    const audio = audioRef.current;
    // KSH `o=` is the audio offset in ms — chartTime = audioTime - o.
    // While audio is playing (or paused mid-song) trust audio.currentTime.
    // When audio.ended fires the element's currentTime gets clamped at duration
    // and stops advancing — that froze the highway before the 3s end-of-chart
    // timeout could trigger. Once ended, extrapolate using performance.now()
    // anchored to the moment we detected the end so time keeps flowing.
    if (audio) {
      if (!audio.ended) {
        audioEndedRef.current = null;
        return audio.currentTime * 1000 - (chart.meta.offset || 0) + settings.audioOffset;
      }
      // audio.ended === true → keep ticking forward
      const endChartMs = audio.duration * 1000 - (chart.meta.offset || 0) + settings.audioOffset;
      if (audioEndedRef.current === null) audioEndedRef.current = { wallMs: performance.now(), chartMs: endChartMs };
      return audioEndedRef.current.chartMs + (performance.now() - audioEndedRef.current.wallMs);
    }
    if (!gameActiveRef.current) return 0;
    return performance.now() - startTimeRef.current - (chart.meta.offset || 0) + settings.audioOffset;
  }, [chart.meta.offset]);

  useEffect(() => {
    cameraRtRef.current = createCameraRuntime();
    centerSplitRef.current = 0;
  }, [chart]);

  // ─── HIGHWAY RENDERING (3D transformed) ───
  const renderHighway = useCallback((ctx: CanvasRenderingContext2D, currentTime: number) => {
    const state = stateRef.current;
    const laserState = laserStateRef.current;
    const pxPerMs = getApproxPxPerMs(currentTime);
    const VISIBLE_MS = JUDGE_Y / Math.max(pxPerMs, 0.0001);
    const settings = settingsRef.current;
    const eg = (settings.gameplaySkin || 'exceed-gear') === 'exceed-gear';
    const meshBottom = eg ? JUDGE_Y : HW_H;
    // Local helper so all per-object Y math goes through BPM-aware mapping
    const yFor = (t: number) => timeToY(t, currentTime);

    // Clear full canvas — side margins (outside the track) stay transparent
    // so the SongBackground shows through behind the highway.
    ctx.clearRect(0, 0, HW_W, HW_H);

    // Lane surface fades with KSH lane_toggle. Notes, lasers and the judge line stay.
    const trackAlpha = 1 - laneHideRef.current;
    ctx.save();
    ctx.globalAlpha = trackAlpha;
    // Full track background (including laser lanes)
    const trackGrad = ctx.createLinearGradient(TRACK_X, 0, TRACK_X, meshBottom);
    if (eg) {
      // Glass panel: the horizon stays thin so the backdrop reads, the
      // near field is dense so chips sit on a lane.
      trackGrad.addColorStop(0, 'rgba(6, 14, 32, 0.22)');
      trackGrad.addColorStop(0.42, 'rgba(8, 14, 32, 0.62)');
      trackGrad.addColorStop(0.82, 'rgba(6, 10, 24, 0.86)');
      trackGrad.addColorStop(1, 'rgba(3, 6, 16, 0.94)');
    } else {
      trackGrad.addColorStop(0, 'rgba(8, 8, 20, 0.82)');
      trackGrad.addColorStop(0.5, 'rgba(12, 12, 28, 0.94)');
      trackGrad.addColorStop(1, 'rgba(6, 6, 18, 0.98)');
    }
    ctx.fillStyle = trackGrad;
    const split = splitGap();
    const trackMid = TRACK_X + TRACK_W / 2;
    if (split === 0) {
      ctx.fillRect(TRACK_X, 0, TRACK_W, meshBottom);
    } else {
      ctx.fillRect(TRACK_X - split / 2, 0, TRACK_W / 2, meshBottom);
      ctx.fillRect(trackMid + split / 2, 0, TRACK_W / 2, meshBottom);
    }

    // Laser lane tint (subtle colored gutters)
    const laserColL = settings.laserColors?.left || '#00BBFF';
    const laserColR = settings.laserColors?.right || '#FF00AA';
    ctx.globalAlpha = eg ? 0.14 : 0.08;
    ctx.fillStyle = laserColL;
    ctx.fillRect(TRACK_X - split / 2, 0, LANE_W, meshBottom);
    ctx.fillStyle = laserColR;
    ctx.fillRect(TRACK_X + TRACK_W - LANE_W + split / 2, 0, LANE_W, meshBottom);
    ctx.globalAlpha = trackAlpha;

    // ─── Barlines (measure lines + beat sublines) ───
    // Drive from chart.bars (authoritative measure starts) so BPM changes and
    // non-4/4 time signatures don't make beats drift in/out as time advances.
    if (chart.bars && chart.bars.length > 0) {
      const bars = chart.bars;
      const tMin = currentTime - 60; // small lead so lines at judge don't pop
      const tMax = currentTime + VISIBLE_MS + 60;

      // Find first bar index that could be visible (bar end >= tMin).
      let i = 0;
      while (i < bars.length - 1 && bars[i + 1] < tMin) i++;

      for (; i < bars.length; i++) {
        const bStart = bars[i];
        if (bStart > tMax) break;
        const bEnd = i + 1 < bars.length
          ? bars[i + 1]
          : bStart + (bars[i] - (bars[i - 1] ?? bars[i])); // fallback to prev measure length
        const measureMs = Math.max(1, bEnd - bStart);

        // Measure line
        const yM = yFor(bStart);
        if (yM >= -2 && yM <= meshBottom) {
          ctx.strokeStyle = eg ? 'rgba(230, 240, 255, 0.72)' : 'rgba(200, 200, 255, 0.55)';
          ctx.lineWidth = eg ? 2 : 3;
          ctx.beginPath();
          if (split === 0) {
            ctx.moveTo(TRACK_X, yM);
            ctx.lineTo(TRACK_X + TRACK_W, yM);
          } else {
            ctx.moveTo(TRACK_X - split / 2, yM);
            ctx.lineTo(trackMid - split / 2, yM);
            ctx.moveTo(trackMid + split / 2, yM);
            ctx.lineTo(TRACK_X + TRACK_W + split / 2, yM);
          }
          ctx.stroke();
        }

        // Beat sublines: subdivide measure into quarters of the local BPM.
        const bpmAtBar = getCurrentBPM(bStart);
        const beatMs = 60000 / bpmAtBar;
        const subdivisions = Math.max(1, Math.round(measureMs / beatMs));
        ctx.strokeStyle = eg ? 'rgba(140, 170, 210, 0.22)' : 'rgba(40, 40, 80, 0.35)';
        ctx.lineWidth = 1;
        for (let k = 1; k < subdivisions; k++) {
          const t = bStart + (measureMs * k) / subdivisions;
          const y = yFor(t);
          if (y < -2 || y > meshBottom) continue;
          ctx.beginPath();
          if (split === 0) {
            ctx.moveTo(TRACK_X, y);
            ctx.lineTo(TRACK_X + TRACK_W, y);
          } else {
            ctx.moveTo(TRACK_X - split / 2, y);
            ctx.lineTo(trackMid - split / 2, y);
            ctx.moveTo(trackMid + split / 2, y);
            ctx.lineTo(TRACK_X + TRACK_W + split / 2, y);
          }
          ctx.stroke();
        }
      }
    }

    // Lane dividers — BT lane separators
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      let x = HIGHWAY_X + i * (HIGHWAY_W / 4);
      if (split !== 0) x += i < 2 ? -split / 2 : i > 2 ? split / 2 : 0;
      if (split !== 0 && i === 2) continue;
      ctx.strokeStyle = eg
        ? (i === 0 || i === 4 ? 'rgba(255, 255, 255, 0.72)' : 'rgba(255, 255, 255, 0.38)')
        : (i === 0 || i === 4 ? 'rgba(0, 187, 255, 0.35)' : 'rgba(40, 40, 70, 0.5)');
      ctx.beginPath();
      ctx.moveTo(x, 0); ctx.lineTo(x, meshBottom); ctx.stroke();
    }
    if (split === 0) {
      ctx.strokeStyle = eg ? 'rgba(255, 140, 40, 0.22)' : 'rgba(255, 102, 0, 0.15)';
      ctx.beginPath();
      ctx.moveTo(HIGHWAY_X + HIGHWAY_W / 2, 0);
      ctx.lineTo(HIGHWAY_X + HIGHWAY_W / 2, meshBottom);
      ctx.stroke();
    }

    if (eg) {
      // Faint speed marks, locked to the beat so the lane feels like it's moving.
      const span = 56;
      const shift = ((beatsAt(currentTime) % 1) + 1) % 1 * span;
      ctx.strokeStyle = 'rgba(150, 190, 230, 0.07)';
      ctx.lineWidth = 1;
      for (let y = meshBottom - shift; y > 0; y -= span) {
        ctx.beginPath();
        ctx.moveTo(HIGHWAY_X, y);
        ctx.lineTo(HIGHWAY_X + HIGHWAY_W, y);
        ctx.stroke();
      }
    }

    for (const side of [TRACK_X - split / 2, TRACK_X + TRACK_W + split / 2]) {
      const borderGrad = ctx.createLinearGradient(0, 0, 0, meshBottom);
      if (eg) {
        borderGrad.addColorStop(0, 'rgba(160, 200, 255, 0.02)');
        borderGrad.addColorStop(0.7, 'rgba(190, 220, 255, 0.28)');
        borderGrad.addColorStop(1, 'rgba(230, 244, 255, 0.85)');
      } else {
        borderGrad.addColorStop(0, 'rgba(0, 187, 255, 0.05)');
        borderGrad.addColorStop(0.8, 'rgba(0, 187, 255, 0.3)');
        borderGrad.addColorStop(1, 'rgba(0, 187, 255, 0.5)');
      }
      ctx.strokeStyle = borderGrad;
      ctx.lineWidth = eg ? 1.5 : 2;
      ctx.beginPath();
      ctx.moveTo(side, 0); ctx.lineTo(side, meshBottom); ctx.stroke();
    }
    ctx.restore();

    // Slam classification — uses shared helper with BPM-scaled threshold so
    // dense curves stay smooth and slow charts still register wide-spaced slams.
    const bpmAt = (t: number) => {
      let bpm = chart.bpmChanges[0]?.bpm ?? 120;
      for (const bp of chart.bpmChanges) {
        if (bp.time <= t) bpm = bp.bpm; else break;
      }
      return bpm;
    };
    const isSlam = (a: { time: number; value: number }, b: { time: number; value: number }) =>
      isSlamSegment(a as any, b as any, bpmAt(a.time));

    // 16th-beat pulse envelope — sharp white pulse on every 1/16 beat boundary,
    // decays linearly within the beat. Used to flash the laser outline glow white.
    const beatsNow = beatsAt(currentTime);
    const sixteenthFrac = (beatsNow * 16) % 1;
    const pulse16 = Math.max(0, 1 - sixteenthFrac * 1.8); // 0..1, peaks at boundary

    // Per-laser body Path2D collected here so we can do a final intersection-
    // highlight pass after notes are drawn. `path` is the union path used for
    // strokes/highlights; `subPaths` are the individual sub-shapes (sweep run,
    // slam rect, tail nub, start cap) filled SEPARATELY on the body layer to
    // avoid nonzero-winding holes when sub-shapes with opposite windings
    // overlap (the dark/black artifact at slam↔sweep joins and self-overlaps).
    const laserBodyPaths: { path: Path2D; subPaths: Path2D[]; side: number; color: string; isHit: boolean; fillAlpha: number; phase: 'upcoming' | 'held' | 'miss' }[] = [];
    // Slam lead-in arrows are deferred until AFTER the stroke / highlight passes
    // so they always render on top of laser bodies and overlapping geometry.
    const slamArrows: { x: number; y: number; color: string }[] = [];

    // Laser tracks — USC-style fixed horizontal width rendering, clipped at judgement line
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, HW_W, JUDGE_Y);
    ctx.clip();
    for (const laser of chart.lasers) {
      if (laser.points.length < 2) continue;
      const color = laser.side === 0 ? laserColL : laserColR;
      const isHit = laserState.laserHit[laser.side];
      const wide = laser.wide ?? 1;
      const HW = LASER_BODY_HALF_W;
      const SLAM_BODY_H = LASER_BODY_HALF_W * 2 + 6; // thick perpendicular bar like USC
      const SLAM_TAIL_PX = 36; // post-slam visual nub when next section is stationary

      // Pre-classify each segment as slam or sweep so join geometry can look ahead.
      const N = laser.points.length;
      const segIsSlam: boolean[] = new Array(N - 1);
      for (let i = 0; i < N - 1; i++) {
        segIsSlam[i] = isSlam(laser.points[i], laser.points[i + 1]);
      }

      /**
       * Compute the join point where a sweep RESUMING after a slam should start.
       * The slam body is a thick horizontal bar centered on yA. To avoid a visible
       * notch between the bar and the next sweep, we project the continuation line
       * (b -> next) back to the bar's TOP edge and start the sweep from there.
       *
       * Returns { x, y } with y === slamTopY. Falls back to (xB, slamTopY) when
       * the continuation cannot reach the top edge (e.g. degenerate timing).
       */
      const slamJoinPoint = (slamIdx: number): { x: number; y: number } => {
        const a = laser.points[slamIdx];
        const b = laser.points[slamIdx + 1];
        const yA = yFor(a.time);
        const slamTopY = yA - SLAM_BODY_H / 2;
        const xB = laserToX(b.value, wide);
        const next = laser.points[slamIdx + 2];
        if (!next) return { x: xB, y: slamTopY };
        const yNext = yFor(next.time);
        const xNext = laserToX(next.value, wide);
        const dy = yNext - yFor(b.time);
        if (Math.abs(dy) < 0.0001) return { x: xB, y: slamTopY };
        const t = (slamTopY - yFor(b.time)) / dy;
        const tc = Math.max(0, Math.min(1, t));
        const joinX = xB + (xNext - xB) * tc;
        return { x: joinX, y: slamTopY };
      };

      // --- Build sweep runs (continuous non-slam segments) ---
      // A run starts AFTER a slam (or at laser head) and ends at the next slam
      // (or laser tail). When a run starts after a slam, its first point uses
      // the projected slam-join coords so the polygon meets the slam bar's top
      // edge cleanly with no gap.
      type Pt = { x: number; y: number };
      type Run = { pts: Pt[] };
      const runs: Run[] = [];
      let currentRun: Run | null = null;

      for (let i = 0; i < N - 1; i++) {
        if (segIsSlam[i]) {
          // A slam terminates the active sweep run. Before closing, project
          // the run's final point UP to the slam's TOP edge so the sweep
          // polygon meets the slam bar at its outer boundary (mirrors the
          // post-slam slamJoinPoint behaviour). Without this the sweep ends
          // at slam centre, leaving its top edge stroke visible INSIDE the
          // slam bar (the "previous segment border in slam" artifact).
          if (currentRun && currentRun.pts.length >= 1) {
            const slamA = laser.points[i];
            const yASlam = yFor(slamA.time);
            const slamTopY = yASlam - SLAM_BODY_H / 2;
            const slamStartX = laserToX(slamA.value, wide);
            // Append a vertical extension up to the slam's top edge at the
            // slam's START x. This keeps the sweep horizontally aligned with
            // where the slam bar begins (no extrapolated x-offset that caused
            // the previous overlap artifact), and makes the sweep top edge
            // coincide with the slam bar boundary so no internal seam shows.
            currentRun.pts.push({ x: slamStartX, y: slamTopY });
          }
          currentRun = null; // slam breaks the sweep
          continue;
        }
        const a = laser.points[i], b = laser.points[i + 1];
        const prevWasSlam = i > 0 && segIsSlam[i - 1];

        // Drop a stationary tail right after a slam — the slam tail nub renders it.
        const isLastSeg = i === N - 2;
        if (prevWasSlam && isLastSeg && Math.abs(b.value - a.value) < 0.001) {
          currentRun = null;
          continue;
        }

        let xA: number, yA: number;
        if (prevWasSlam) {
          const join = slamJoinPoint(i - 1);
          xA = join.x; yA = join.y;
        } else {
          xA = laserToX(a.value, wide);
          yA = yFor(a.time);
        }
        const xB = laserToX(b.value, wide);
        const yB = yFor(b.time);

        if (!currentRun) {
          currentRun = { pts: [{ x: xA, y: yA }] };
          runs.push(currentRun);
        }
        currentRun.pts.push({ x: xB, y: yB });
      }

      // --- Build sub-paths separately (sweep / slam / tail / cap) ---
      // Each is its own Path2D so we can fill them individually on the body
      // layer. This avoids the "opposite winding holes" artifact that occurs
      // when nonzero-rule fill encounters overlapping sub-shapes drawn with
      // mismatched winding orders inside a single Path2D.
      const subPaths: Path2D[] = [];
      // Combined path is still built for the stroke pass and highlight pass,
      // because outline rendering wants one continuous mask.
      const bodyPath = new Path2D();

      const pushSub = (p: Path2D) => {
        subPaths.push(p);
        bodyPath.addPath(p);
      };

      // Sweep run polygons
      for (const run of runs) {
        if (run.pts.length < 2) continue;
        let anyVisible = false;
        for (const p of run.pts) {
          if (p.y > -100 && p.y < HW_H + 100) { anyVisible = true; break; }
        }
        if (!anyVisible) {
          for (let k = 0; k < run.pts.length - 1; k++) {
            const ya = run.pts[k].y, yb = run.pts[k + 1].y;
            if ((ya < -100 && yb > HW_H + 100) || (yb < -100 && ya > HW_H + 100)) {
              anyVisible = true; break;
            }
          }
        }
        if (!anyVisible) continue;

        const sweepP = new Path2D();
        sweepP.moveTo(run.pts[0].x + HW, run.pts[0].y);
        for (let k = 1; k < run.pts.length; k++) {
          sweepP.lineTo(run.pts[k].x + HW, run.pts[k].y);
        }
        for (let k = run.pts.length - 1; k >= 0; k--) {
          sweepP.lineTo(run.pts[k].x - HW, run.pts[k].y);
        }
        sweepP.closePath();
        pushSub(sweepP);
      }

      // Slam bodies + tail nubs
      for (let i = 0; i < N - 1; i++) {
        if (!segIsSlam[i]) continue;
        const a = laser.points[i], b = laser.points[i + 1];
        const yA = yFor(a.time);
        if (yA < -200 || yA > HW_H + 200) continue;
        const xA = laserToX(a.value, wide);
        const xB = laserToX(b.value, wide);
        const slamMinX = Math.min(xA, xB) - HW;
        const slamMaxX = Math.max(xA, xB) + HW;
        const slamTopY = yA - SLAM_BODY_H / 2;
        const slamBotY = yA + SLAM_BODY_H / 2;

        let tailLen = 0;
        const next = laser.points[i + 2];
        if (!next) {
          tailLen = SLAM_TAIL_PX;
        } else {
          const nextIsSlam = segIsSlam[i + 1];
          const nextIsStationary = !nextIsSlam && Math.abs(next.value - b.value) < 0.001;
          if (nextIsStationary) {
            const yNext = yFor(next.time);
            tailLen = Math.min(SLAM_TAIL_PX, Math.max(0, slamTopY - yNext));
          }
        }

        const slamP = new Path2D();
        if (tailLen > 0) {
          const tailMinX = xB - HW;
          const tailMaxX = xB + HW;
          const tailTopY = slamTopY - tailLen;
          slamP.moveTo(slamMinX, slamBotY);
          slamP.lineTo(slamMaxX, slamBotY);
          slamP.lineTo(slamMaxX, slamTopY);
          slamP.lineTo(tailMaxX, slamTopY);
          slamP.lineTo(tailMaxX, tailTopY);
          slamP.lineTo(tailMinX, tailTopY);
          slamP.lineTo(tailMinX, slamTopY);
          slamP.lineTo(slamMinX, slamTopY);
          slamP.closePath();
        } else {
          slamP.rect(slamMinX, slamTopY, slamMaxX - slamMinX, SLAM_BODY_H);
        }
        pushSub(slamP);
        if (eg && isHit && Math.abs(currentTime - a.time) < 90) {
          const key = `${laser.side}:${a.time.toFixed(2)}`;
          if (!egFxRef.current.slamKeys.has(key)) {
            egFxRef.current.slamKeys.add(key);
            egSpawnSlam(
              egFxRef.current,
              (xA + xB) / 2,
              yA,
              Math.abs(xB - xA) / 2 + HW,
              color,
              xB >= xA ? 1 : -1,
              performance.now(),
            );
          }
        }
      }

      // Start cap
      {
        const firstPt = laser.points[0];
        if (!segIsSlam[0]) {
          const yStart = yFor(firstPt.time);
          if (yStart > -100 && yStart < HW_H + 100) {
            const xStart = laserToX(firstPt.value, wide);
            const capP = new Path2D();
            capP.rect(xStart - HW, yStart - 4, HW * 2, 8);
            if (eg) capP.rect(xStart - HW * 0.7, yStart - 28, HW * 1.4, 24);
            pushSub(capP);
          }
        }
      }

      const tStart = laser.points[0].time;
      const tEnd = laser.points[laser.points.length - 1].time;
      const phase = eg ? laserPhase(currentTime, tStart, tEnd, isHit) : 'held' as const;
      const fillAlpha = eg ? egLaserBodyAlpha(phase, performance.now()) : (isHit ? 0.55 : 0.32);
      laserBodyPaths.push({ path: bodyPath, subPaths, side: laser.side, color, isHit, fillAlpha, phase });

      // --- Detached lead-in indicator below laser start (always points up) ---
      // Defer drawing so arrows render on TOP of laser bodies/glow/highlights.
      const headPt = laser.points[0];
      const headY = yFor(headPt.time);
      if (headY > 0 && headY < HW_H && headPt.time > currentTime) {
        slamArrows.push({ x: laserToX(headPt.value, wide), y: headY, color });
      }

      ctx.globalAlpha = 1;
    }

    // ── Per-side body fill pass (union, no alpha doubling) ──
    if (laserBodyPaths.length > 0) {
      const bodyOff = (renderHighway as any)._bodyLayer ||
        ((renderHighway as any)._bodyLayer = document.createElement('canvas'));
      if (bodyOff.width !== HW_W || bodyOff.height !== HW_H) {
        bodyOff.width = HW_W; bodyOff.height = HW_H;
      }
      const bctx = bodyOff.getContext('2d')!;
      for (let side = 0; side < 2; side++) {
        const sideLasers = laserBodyPaths.filter(l => l.side === side);
        if (sideLasers.length === 0) continue;
        // Use the brightest fillAlpha among this side's lasers (so a hit laser
        // still appears brighter than an unhit one).
        let maxAlpha = 0;
        let sideColor = sideLasers[0].color;
        for (const l of sideLasers) { if (l.fillAlpha > maxAlpha) { maxAlpha = l.fillAlpha; sideColor = l.color; } }
        bctx.clearRect(0, 0, HW_W, HW_H);
        bctx.globalCompositeOperation = 'source-over';
        bctx.globalAlpha = 1;
        bctx.fillStyle = sideColor;
        // Fill each sub-shape independently. Source-over at alpha=1 unions
        // them without alpha doubling AND without nonzero-winding holes,
        // because each sub-path is filled in isolation.
        for (const { subPaths } of sideLasers) {
          for (const sp of subPaths) bctx.fill(sp);
        }
        if (eg && sideLasers.some((l) => l.phase === 'held')) {
          // Hot core only while the cursor is on the laser.
          bctx.globalCompositeOperation = 'source-atop';
          bctx.fillStyle = 'rgba(255,255,255,0.38)';
          bctx.fillRect(0, 0, HW_W, HW_H);
          bctx.globalCompositeOperation = 'source-over';
        }
        ctx.save();
        ctx.globalAlpha = maxAlpha;
        ctx.drawImage(bodyOff, 0, 0);
        ctx.restore();
      }
    }

    // ── Laser border / glow pass ──
    // Strategy: draw stroke (glow + crisp outline + white pulse) onto an
    // offscreen layer per side, then erase any stroke pixels that fall
    // INSIDE another same-side laser body using `destination-out`. This
    // removes internal seams (the "black bars" artifact) cleanly without
    // re-filling — re-filling caused alpha doubling that darkened overlaps.
    // Finally composite the masked stroke layer back onto the highway.
    if (laserBodyPaths.length > 0) {
      const off = (renderHighway as any)._strokeLayer ||
        ((renderHighway as any)._strokeLayer = document.createElement('canvas'));
      if (off.width !== HW_W || off.height !== HW_H) {
        off.width = HW_W; off.height = HW_H;
      }
      const octx = off.getContext('2d')!;

      for (let side = 0; side < 2; side++) {
        const sideLasers = laserBodyPaths.filter(l => l.side === side);
        if (sideLasers.length === 0) continue;

        octx.clearRect(0, 0, HW_W, HW_H);
        octx.lineJoin = 'round';
        octx.lineCap = 'round';

        for (const { path, color, isHit, phase } of sideLasers) {
          const glow = !eg ? 0.55 : phase === 'held' ? 0.85 : phase === 'upcoming' ? 0.45 : 0.12;
          const blur = !eg ? 28 : phase === 'held' ? 32 : phase === 'upcoming' ? 14 : 0;
          // Outer soft colored glow — pronounced spill.
          octx.globalCompositeOperation = 'source-over';
          octx.globalAlpha = glow;
          octx.strokeStyle = color;
          octx.shadowColor = color;
          octx.shadowBlur = blur;
          octx.lineWidth = eg && phase === 'held' ? 6 : 4.5;
          octx.stroke(path);

          // Mid colored layer for richer halo.
          octx.globalAlpha = eg ? 0.9 : 0.7;
          octx.shadowBlur = eg ? 16 : 14;
          octx.lineWidth = 3;
          octx.stroke(path);
          octx.shadowBlur = 0;

          // Crisp inner outline.
          octx.globalAlpha = isHit ? 1.0 : 0.9;
          octx.strokeStyle = color;
          octx.lineWidth = 1.75;
          octx.stroke(path);

          // White 1/16-beat pulse — more obvious now.
          if (pulse16 > 0.03) {
            // Wide soft white halo
            octx.globalAlpha = 0.65 * pulse16;
            octx.strokeStyle = '#FFFFFF';
            octx.shadowColor = '#FFFFFF';
            octx.shadowBlur = 22 * pulse16;
            octx.lineWidth = 4;
            octx.stroke(path);
            // Crisp bright core
            octx.globalAlpha = Math.min(1, 0.95 * pulse16);
            octx.shadowBlur = 8 * pulse16;
            octx.lineWidth = 2.25;
            octx.stroke(path);
            octx.shadowBlur = 0;
          }
        }

        // Erase stroke pixels that fall inside ANY same-side body. This kills
        // internal seams (slam ↔ tail, laser ↔ self-overlap, slam nub ↔ slam).
        octx.globalCompositeOperation = 'destination-out';
        octx.globalAlpha = 1;
        octx.shadowBlur = 0;
        for (const { path } of sideLasers) {
          octx.fill(path);
        }

        // Composite masked stroke layer back. The bodies were drawn earlier,
        // so we just paint stroke on top.
        ctx.save();
        ctx.globalCompositeOperation = 'source-over';
        ctx.globalAlpha = 1;
        ctx.drawImage(off, 0, 0);
        ctx.restore();
      }
    }
    ctx.restore(); // End laser clipping region

    // Notes - draw FX first, then BT on top so BT remains readable when overlapping
    // Check which FX longs are currently held
    const fxHeld = [false, false]; // FX-L (lane 4), FX-R (lane 5)
    for (let i = 0; i < chart.notes.length; i++) {
      const note = chart.notes[i];
      if (note.lane < 4 || note.duration <= 0) continue;
      if (currentTime >= note.time && currentTime <= note.time + note.duration) {
        if (state.activeHolds.has(note.lane)) {
          fxHeld[note.lane - 4] = true;
        }
      }
    }

    // Pass 1: FX LONGS (lanes 4-5, duration > 0) — bottom-most so BT renders on top
    for (let i = 0; i < chart.notes.length; i++) {
      const note = chart.notes[i];
      if (note.lane < 4) continue;
      if (note.duration <= 0) continue;
      if (state.noteStates.has(i)) continue;
      const noteEndTime = note.time + note.duration;
      if (noteEndTime < currentTime - 200) continue;
      if (note.time > currentTime + VISIBLE_MS) continue;

      const x = getLaneX(note.lane);
      const w = getLaneW(note.lane);

      {
        const yTop = yFor(noteEndTime);
        const yBot = yFor(note.time);
        const cTop = Math.max(0, yTop), cBot = Math.min(JUDGE_Y, yBot);
        if (cBot <= cTop) continue;

        const isHeld = currentTime >= note.time && currentTime <= noteEndTime && state.activeHolds.has(note.lane);
        if (eg) {
          drawEgFxHold(ctx, x, cTop, cBot, w, isHeld);
          continue;
        }

        // Held FX longs are slightly dimmer than before so overlapping BT chips
        // remain readable on top.
        const fxGrad = ctx.createLinearGradient(x, 0, x + w, 0);
        if (isHeld) {
          fxGrad.addColorStop(0, 'rgba(255, 140, 30, 0.5)');
          fxGrad.addColorStop(0.5, 'rgba(255, 175, 60, 0.62)');
          fxGrad.addColorStop(1, 'rgba(255, 140, 30, 0.5)');
        } else {
          fxGrad.addColorStop(0, 'rgba(255, 120, 0, 0.45)');
          fxGrad.addColorStop(0.5, 'rgba(255, 160, 40, 0.55)');
          fxGrad.addColorStop(1, 'rgba(255, 120, 0, 0.45)');
        }
        ctx.fillStyle = fxGrad;
        ctx.fillRect(x - 1, cTop, w + 2, cBot - cTop);
        ctx.strokeStyle = isHeld ? 'rgba(255, 185, 70, 0.85)' : 'rgba(255, 140, 40, 0.8)';
        ctx.lineWidth = isHeld ? 2.5 : 2;
        ctx.strokeRect(x - 1, cTop, w + 2, cBot - cTop);
        if (yTop > 0 && yTop < JUDGE_Y) { ctx.fillStyle = '#FF8833'; ctx.fillRect(x - 1, yTop, w + 2, 6); }
        if (isHeld) {
          ctx.save();
          ctx.shadowColor = '#FFAA44';
          ctx.shadowBlur = 12;
          ctx.fillStyle = 'rgba(255, 175, 55, 0.18)';
          ctx.fillRect(x - 1, cTop, w + 2, cBot - cTop);
          ctx.restore();
        } else {
          ctx.fillStyle = 'rgba(255, 200, 100, 0.15)';
          ctx.fillRect(x + w / 4, cTop, w / 2, cBot - cTop);
        }
      }
    }

    // Pass 2: FX CHIPS (lanes 4-5, duration === 0) — above FX longs but below BT
    for (let i = 0; i < chart.notes.length; i++) {
      const note = chart.notes[i];
      if (note.lane < 4) continue;
      if (note.duration > 0) continue;
      if (state.noteStates.has(i)) continue;
      if (note.time < currentTime - 200) continue;
      if (note.time > currentTime + VISIBLE_MS) continue;

      const x = getLaneX(note.lane);
      const w = getLaneW(note.lane);
      const y = yFor(note.time);
      if (y < -20 || y > JUDGE_Y) continue;
      if (eg) {
        drawEgFxChip(ctx, x, y, w);
        continue;
      }
      ctx.fillStyle = '#FF7722';
      ctx.shadowColor = '#FF9944';
      ctx.shadowBlur = 8;
      ctx.fillRect(x, y - 7, w, 14);
      ctx.shadowBlur = 0;
    }

    // Pass 3: BT notes (lanes 0-3) — TOP so BT chips remain readable over FX
    for (let i = 0; i < chart.notes.length; i++) {
      const note = chart.notes[i];
      if (note.lane >= 4) continue;
      if (state.noteStates.has(i)) continue;
      const noteEndTime = note.time + note.duration;
      if (noteEndTime < currentTime - 200) continue;
      if (note.time > currentTime + VISIBLE_MS) continue;

      const x = getLaneX(note.lane);
      const w = getLaneW(note.lane);

      if (note.duration > 0) {
        const yTop = yFor(noteEndTime);
        const yBot = yFor(note.time);
        const cTop = Math.max(0, yTop), cBot = Math.min(JUDGE_Y, yBot);
        if (cBot <= cTop) continue;

        const isHeld = currentTime >= note.time && currentTime <= noteEndTime && state.activeHolds.has(note.lane);
        if (eg) {
          drawEgBtHold(ctx, x, cTop, cBot, w, isHeld);
          continue;
        }
        // Inset BT longs so underlying FX longs are visible
        const inset = w * 0.12;
        const bx = x + inset, bw = w - inset * 2;
        ctx.fillStyle = isHeld ? 'rgba(210, 228, 255, 1)' : 'rgba(190, 204, 228, 0.98)';
        ctx.fillRect(bx, cTop, bw, cBot - cTop);
        ctx.strokeStyle = isHeld ? 'rgba(170, 215, 255, 0.95)' : 'rgba(200, 220, 245, 0.8)';
        ctx.lineWidth = 2;
        ctx.strokeRect(bx, cTop, bw, cBot - cTop);
        if (yTop > 0 && yTop < JUDGE_Y) { ctx.fillStyle = 'rgba(232, 244, 255, 1)'; ctx.fillRect(bx, yTop, bw, 5); }
        ctx.fillStyle = isHeld ? 'rgba(210, 235, 255, 0.35)' : 'rgba(210, 228, 245, 0.22)';
        ctx.fillRect(bx + bw / 4, cTop, bw / 2, cBot - cTop);
      } else {
        const y = yFor(note.time);
        if (y < -20 || y > JUDGE_Y) continue;
        if (eg) {
          drawEgBtChip(ctx, x, y, w);
          continue;
        }
        ctx.fillStyle = '#E8F0FF';
        ctx.shadowColor = '#5588FF';
        ctx.shadowBlur = 6;
        ctx.fillRect(x, y - 5, w, 10);
        ctx.shadowBlur = 0;
      }
    }

    // ── Intersection highlight pass ──
    // Draw a bright white shader EXACTLY where laser bodies overlap with BT
    // notes, FX notes, or other lasers. We clip to each laser body Path2D so
    // the white can never spill outside the laser shape.
    if (laserBodyPaths.length > 0) {
      // Precompute visible note rects once (subset of what was drawn above).
      type Rect = { x: number; y: number; w: number; h: number };
      const noteRects: Rect[] = [];
      for (let i = 0; i < chart.notes.length; i++) {
        const note = chart.notes[i];
        if (state.noteStates.has(i)) continue;
        const noteEndTime = note.time + note.duration;
        if (noteEndTime < currentTime - 200) continue;
        if (note.time > currentTime + VISIBLE_MS) continue;
        const x = getLaneX(note.lane);
        const w = getLaneW(note.lane);
        if (note.duration > 0) {
          const yTop = yFor(noteEndTime);
          const yBot = yFor(note.time);
          const cTop = Math.max(0, yTop), cBot = Math.min(JUDGE_Y, yBot);
          if (cBot <= cTop) continue;
          noteRects.push({ x, y: cTop, w, h: cBot - cTop });
        } else {
          const y = yFor(note.time);
          if (y < -20 || y > JUDGE_Y) continue;
          // FX chip is taller than BT chip
          const isFx = note.lane >= 4;
          const h = isFx ? 14 : 10;
          noteRects.push({ x, y: y - h / 2, w, h });
        }
      }

      ctx.save();
      // Clip to overall judge region (lasers were already drawn within this).
      ctx.beginPath();
      ctx.rect(0, 0, HW_W, JUDGE_Y);
      ctx.clip();

      for (let li = 0; li < laserBodyPaths.length; li++) {
        const { path } = laserBodyPaths[li];
        ctx.save();
        ctx.clip(path);
        ctx.globalCompositeOperation = 'source-over';
        ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
        ctx.shadowBlur = 0;
        for (const r of noteRects) ctx.fillRect(r.x, r.y, r.w, r.h);
        for (let lj = 0; lj < laserBodyPaths.length; lj++) {
          if (lj === li) continue;
          if (laserBodyPaths[lj].side === laserBodyPaths[li].side) continue;
          ctx.fill(laserBodyPaths[lj].path);
        }
        ctx.restore();
      }
      ctx.restore();

      // Brighten the GLOW at laser/laser intersections too — re-stroke each
      // laser with white, clipped to union of opposite-side bodies. shadowBlur
      // makes the surrounding glow halo pick up the white tint.
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, HW_W, JUDGE_Y);
      ctx.clip();
      for (let li = 0; li < laserBodyPaths.length; li++) {
        const me = laserBodyPaths[li];
        const others = laserBodyPaths.filter(l => l.side !== me.side);
        if (others.length === 0) continue;
        const clipPath = new Path2D();
        for (const o of others) clipPath.addPath(o.path);
        ctx.save();
        ctx.clip(clipPath);
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = '#FFFFFF';
        ctx.shadowColor = '#FFFFFF';
        ctx.shadowBlur = 18;
        ctx.lineWidth = 3;
        ctx.globalAlpha = 0.35;
        ctx.stroke(me.path);
        ctx.shadowBlur = 0;
        ctx.restore();
      }
      ctx.restore();
    }

    // ── Deferred slam lead-in arrows (on TOP of everything for visibility) ──
    if (slamArrows.length > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, HW_W, JUDGE_Y);
      ctx.clip();
      for (const a of slamArrows) {
        const gap = 14, arrH = 28, arrW = 32, shaftW = 10, shaftLen = 18;
        const tipY = a.y + gap;
        const baseY = tipY + arrH;
        const shaftBottomY = baseY + shaftLen;
        const arrowPath = new Path2D();
        arrowPath.moveTo(a.x, tipY);
        arrowPath.lineTo(a.x - arrW / 2, baseY);
        arrowPath.lineTo(a.x - shaftW / 2, baseY);
        arrowPath.lineTo(a.x - shaftW / 2, shaftBottomY);
        arrowPath.lineTo(a.x + shaftW / 2, shaftBottomY);
        arrowPath.lineTo(a.x + shaftW / 2, baseY);
        arrowPath.lineTo(a.x + arrW / 2, baseY);
        arrowPath.closePath();
        ctx.globalAlpha = 1;
        ctx.fillStyle = a.color;
        ctx.shadowColor = a.color;
        ctx.shadowBlur = 18;
        ctx.fill(arrowPath);
        // White outline for guaranteed contrast against lasers
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 0.95;
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.5;
        ctx.stroke(arrowPath);
      }
      ctx.restore();
    }

    // FX hold indicators at judgement line — only show a glowing bar at the
    // judge line itself. Avoid filling the full lane height (it visibly
    // persisted past the long's end and made the lane look constantly
    // highlighted while held).
    for (let fxIdx = 0; fxIdx < 2; fxIdx++) {
      if (fxHeld[fxIdx]) {
        const lane = fxIdx + 4;
        const lx = getLaneX(lane), lw = getLaneW(lane);
        ctx.save();
        ctx.shadowColor = '#FFAA44';
        ctx.shadowBlur = 12;
        ctx.fillStyle = '#FF8833';
        ctx.fillRect(lx, JUDGE_Y - 6, lw, 12);
        ctx.restore();
      }
    }

    // Judgment line is drawn on this canvas, so it spins and tilts with the deck.
    if (eg) {
      drawEgCritLine(ctx, TRACK_X - split / 2, TRACK_W + split, JUDGE_Y, currentTime, laserColL, laserColR);
    } else {
      const jLineGrad = ctx.createLinearGradient(TRACK_X, 0, TRACK_X + TRACK_W, 0);
      jLineGrad.addColorStop(0, laserColL);
      jLineGrad.addColorStop(0.5, '#FF1155');
      jLineGrad.addColorStop(1, laserColR);
      ctx.fillStyle = jLineGrad;
      ctx.shadowColor = '#FF1155';
      ctx.shadowBlur = 12;
      if (split === 0) {
        ctx.fillRect(TRACK_X - 3, JUDGE_Y - 2, TRACK_W + 6, 4);
      } else {
        ctx.fillRect(TRACK_X - split / 2 - 3, JUDGE_Y - 2, TRACK_W / 2 + 3, 4);
        ctx.fillRect(trackMid + split / 2, JUDGE_Y - 2, TRACK_W / 2 + 3, 4);
      }
      ctx.shadowBlur = 0;
    }

    // Knob cursors — use laser coordinate mapping
    for (let side = 0; side < 2; side++) {
      const sideWide = getLaserWideAtTime(side, currentTime);
      const knobX = laserToX(laserState.cursorPositions[side], sideWide);
      const color = side === 0 ? laserColL : laserColR;
      const isActive = laserState.laserActive[side];
      const isHit = laserState.laserHit[side];

      if (isActive) {
        const expected = getLaserValueAtTime(chart.lasers, side, currentTime);
        if (expected !== null) {
          const expX = laserToX(expected, sideWide);
          ctx.strokeStyle = color; ctx.globalAlpha = 0.3; ctx.lineWidth = 2;
          ctx.setLineDash([4, 4]);
          ctx.beginPath(); ctx.moveTo(expX, JUDGE_Y - 15); ctx.lineTo(expX, JUDGE_Y + 15); ctx.stroke();
          ctx.setLineDash([]); ctx.globalAlpha = 1;
        }
      }

      if (isActive) egFxRef.current.lastLaserMs[side] = performance.now();
      const since = performance.now() - egFxRef.current.lastLaserMs[side];
      const alpha = eg
        ? cursorAlpha(since, isActive, isHit, performance.now())
        : (isActive ? (isHit ? 1 : 0.5) : 0.3);
      // Up-pointing arrow cursor (apex above judge line, base below)
      const aw = isHit ? 14 : 10;
      const ah = isHit ? 18 : 14;
      const apexY = JUDGE_Y - ah * 0.6;
      const baseY = JUDGE_Y + ah * 0.4;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(knobX, apexY);
      ctx.lineTo(knobX + aw, baseY);
      ctx.lineTo(knobX - aw, baseY);
      ctx.closePath();
      ctx.fill();
      if (eg && isHit) {
        ctx.fillStyle = '#FFFFFF';
        ctx.globalAlpha = alpha * 0.9;
        ctx.beginPath();
        ctx.moveTo(knobX, apexY + 3);
        ctx.lineTo(knobX + aw * 0.45, baseY - 2);
        ctx.lineTo(knobX - aw * 0.45, baseY - 2);
        ctx.closePath();
        ctx.fill();
      } else if (isHit) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 15;
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      ctx.restore();
    }

    // Key press indicators — fade out within bottom 1/5 of the highway
    // (full opacity at the judge line, transparent ~20% above it).
    const inputManager = inputManagerRef.current;
    if (inputManager) {
      const keysDown = inputManager.getKeysDown();
      const fadeH = JUDGE_Y * 0.2; // bottom 1/5 of highway
      const fadeTop = JUDGE_Y - fadeH;
      for (let lane = 0; lane < 6; lane++) {
        const keyNames = [...settings.keyBindings.bt, ...settings.keyBindings.fx];
        if (keysDown.has(keyNames[lane]?.toLowerCase())) {
          const lx = getLaneX(lane), lw = getLaneW(lane);
          const tint = lane < 4 ? '200, 220, 255' : '255, 120, 30';
          const grad = ctx.createLinearGradient(0, fadeTop, 0, JUDGE_Y);
          grad.addColorStop(0, `rgba(${tint}, 0)`);
          grad.addColorStop(1, `rgba(${tint}, 0.22)`);
          ctx.fillStyle = grad;
          ctx.fillRect(lx, fadeTop, lw, fadeH);
          // Crisp judge-line bar stays
          ctx.fillStyle = lane < 4 ? '#CCE0FF' : '#FF8833';
          ctx.fillRect(lx, JUDGE_Y - 8, lw, 16);
        }
      }
    }

    // Judgment display
    if (!eg && state.lastJudgment && currentTime - judgmentTimeRef.current < 400) {
      const j = state.lastJudgment;
      ctx.font = 'bold 22px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = JUDGMENT_COLORS[j.judgment] || '#FFF';
      ctx.shadowColor = JUDGMENT_COLORS[j.judgment] || '#FFF';
      ctx.shadowBlur = 8;
      // Above the line: the console now occupies everything under it.
      ctx.fillText(j.judgment, TRACK_X + TRACK_W / 2, JUDGE_Y - 28);
      ctx.shadowBlur = 0;
    }

    // Combo / Chain — moved to HUD (flat overlay) so it doesn't distort with highway perspective

    // ── Hit-effect particles ──
    const dt = 1 / 60; // approximate; fine for visual-only particles
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const alive: HitParticle[] = [];
    for (const p of hitParticlesRef.current) {
      p.life -= dt;
      if (p.life <= 0) continue;
      if (p.mode === 'ring') {
        const t = 1 - p.life / p.maxLife;
        const radius = (p.laneW || 40) * (0.28 + t * 1.2);
        ctx.globalAlpha = (1 - t) * 0.95;
        ctx.lineWidth = 3 * (1 - t) + 0.6;
        ctx.strokeStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = (1 - t) * 0.4;
        ctx.fillStyle = p.color;
        const lw = p.laneW || 40;
        ctx.fillRect(p.x - lw / 2, p.y - 7, lw, 14);
        alive.push(p);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 300 * dt; // gravity
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.shadowColor = p.color + '1)';
      ctx.shadowBlur = 12;
      ctx.fillStyle = p.color + `${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.5 + 0.5 * alpha), 0, Math.PI * 2);
      ctx.fill();
      alive.push(p);
    }
    hitParticlesRef.current = alive;
    ctx.restore();

    if (eg) {
      const nowMs = performance.now();
      const lasers = [0, 1].map((side) => ({
        hit: laserState.laserHit[side],
        x: laserToX(laserState.cursorPositions[side], getLaserWideAtTime(side, currentTime)),
        y: JUDGE_Y,
        color: side === 0 ? laserColL : laserColR,
      }));
      const holds: { lane: number; x: number; y: number; w: number }[] = [];
      for (const lane of state.activeHolds) {
        holds.push({ lane, x: getLaneX(lane), y: JUDGE_Y, w: getLaneW(lane) });
      }
      egTick(egFxRef.current, nowMs, lasers, holds);
      egDrawHoldBeams(ctx, holds);
      egDraw(ctx, egFxRef.current, nowMs);
    }
  }, [chart, timeToY, getApproxPxPerMs, getCurrentBPM]);

  // ─── HUD RENDERING (flat overlay — SDVX EXCEED GEAR layout) ───
  const renderHUD = useCallback((ctx: CanvasRenderingContext2D, currentTime: number) => {
    const state = stateRef.current;
    const settings = settingsRef.current;
    const bpm = getCurrentBPM(currentTime);
    const gaugeColors = GAUGE_COLORS[state.gaugeType] || GAUGE_COLORS['EFFECTIVE'];

    ctx.clearRect(0, 0, HUD_W, HUD_H);

    if ((settings.gameplaySkin || 'exceed-gear') === 'exceed-gear') {
      const nextLaserIn: [number | null, number | null] = [null, null];
      for (let side = 0; side < 2; side++) {
        let next = Infinity;
        for (const laser of chart.lasers) {
          if (laser.side !== side || laser.points.length === 0) continue;
          const startT = laser.points[0].time;
          if (startT > currentTime && startT < next) next = startT;
        }
        nextLaserIn[side] = next === Infinity ? null : next - currentTime;
      }
      const speedLabel = settings.laneSpeedType === 'HI-SPEED' ? 'HI-SPEED' : settings.laneSpeedType;
      const speedValue = settings.laneSpeedType === 'HI-SPEED'
        ? settings.scrollSpeed.toFixed(2)
        : String(Math.round(settings.scrollSpeed * 120));
      renderExceedGearHud(ctx, {
        w: HUD_W,
        h: HUD_H,
        state,
        chart,
        bpm,
        speedLabel,
        speedValue,
        jacket: jacketImgRef.current,
        now: currentTime,
        judgmentAt: judgmentTimeRef.current,
        chainPosition: settings.chainPosition || 'center',
        laserActive: laserStateRef.current.laserActive,
        nextLaserIn,
      });
      return;
    }

    const LP = 16; // left padding
    const RP = HUD_W - 16; // right edge

    // ─── TOP LEFT: Track info (like SDVX) ───
    ctx.save();

    // Difficulty badge + level
    ctx.font = 'bold 11px monospace';
    const diffColors: Record<string, string> = { NOV: '#6644CC', ADV: '#FFAA00', EXH: '#FF2244', MXM: '#FF00AA', INF: '#FF00AA', GRV: '#FF8800' };
    const diffColor = diffColors[chart.meta.difficulty?.toUpperCase()] || '#888';
    ctx.fillStyle = diffColor;
    ctx.fillRect(LP, 16, 44, 16);
    ctx.fillStyle = '#FFF';
    ctx.textAlign = 'left';
    ctx.fillText(`${(chart.meta.difficulty || 'NOV').toUpperCase()}`, LP + 3, 28);
    ctx.font = 'bold 13px monospace';
    ctx.fillText(`${chart.meta.level || '?'}`, LP + 50, 29);

    // BPM
    ctx.font = 'bold 10px monospace';
    ctx.fillStyle = '#556677';
    ctx.fillText('BPM', LP, 54);
    ctx.font = 'bold 18px monospace';
    ctx.fillStyle = '#FFD700';
    ctx.fillText(`${bpm.toFixed(0)}`, LP + 32, 54);

    // Lane speed
    ctx.font = '10px monospace';
    ctx.fillStyle = '#445566';
    ctx.fillText(`${settings.laneSpeedType}▼`, LP, 74);
    ctx.font = 'bold 14px monospace';
    ctx.fillStyle = '#00BBFF';
    if (settings.laneSpeedType === 'HI-SPEED') {
      ctx.fillText(`${settings.scrollSpeed.toFixed(2)}`, LP + 70, 74);
    } else {
      ctx.fillText(`${Math.round(settings.scrollSpeed * 120)}`, LP + 70, 74);
    }

    // Jacket art (below BPM block)
    const jacketSize = 64;
    const jacketY = 88;
    if (jacketImgRef.current) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(LP, jacketY, jacketSize, jacketSize, 4);
      ctx.clip();
      ctx.drawImage(jacketImgRef.current, LP, jacketY, jacketSize, jacketSize);
      ctx.restore();
      ctx.strokeStyle = '#334';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(LP, jacketY, jacketSize, jacketSize, 4);
      ctx.stroke();
    }

    // Title + artist (next to jacket or below BPM)
    const textX = jacketImgRef.current ? LP + jacketSize + 8 : LP;
    const textY = jacketImgRef.current ? jacketY + 14 : 100;
    ctx.font = 'bold 12px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    const title = chart.meta.title || 'UNKNOWN';
    const maxTitleLen = jacketImgRef.current ? 14 : 20;
    ctx.fillText(title.length > maxTitleLen ? title.substring(0, maxTitleLen - 1) + '…' : title, textX, textY);
    ctx.font = '11px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#8899AA';
    const artist = chart.meta.artist || '';
    const maxArtistLen = jacketImgRef.current ? 16 : 22;
    ctx.fillText(artist.length > maxArtistLen ? artist.substring(0, maxArtistLen - 1) + '…' : artist, textX, textY + 16);

    // ─── TOP RIGHT: Score block (SDVX style — SCORE at top, EX SCORE, MAXIMUM CHAIN) ───
    ctx.textAlign = 'right';

    // SCORE label + value
    ctx.font = 'bold 10px monospace';
    ctx.fillStyle = '#556677';
    ctx.fillText('▼SCORE', RP, 20);
    ctx.font = 'bold 28px monospace';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(state.score.toString().padStart(8, '0'), RP, 50);

    // EX SCORE
    ctx.font = 'bold 10px monospace';
    ctx.fillStyle = '#556677';
    ctx.fillText('EX SCORE', RP - 80, 68);
    ctx.font = 'bold 16px monospace';
    ctx.fillStyle = '#FFD700';
    ctx.fillText(state.exScore.toString(), RP, 68);

    // MAXIMUM CHAIN
    ctx.font = 'bold 10px monospace';
    ctx.fillStyle = '#556677';
    ctx.fillText('MAXIMUM CHAIN', RP - 80, 88);
    ctx.font = 'bold 16px monospace';
    ctx.fillStyle = '#00FFAA';
    ctx.fillText(state.maxCombo.toString(), RP, 88);

    // ─── RIGHT SIDE: Gauge bar (SDVX places gauge on right) ───
    const gaugeBarX = RP - 18;
    const gaugeBarY = 130;
    const gaugeBarW = 16;
    const gaugeBarH = 480;

    // Gauge background
    ctx.fillStyle = 'rgba(20, 20, 35, 0.9)';
    ctx.fillRect(gaugeBarX, gaugeBarY, gaugeBarW, gaugeBarH);

    // Gauge fill
    const fillH = (state.gauge / 100) * gaugeBarH;
    const gaugeGrad = ctx.createLinearGradient(0, gaugeBarY + gaugeBarH, 0, gaugeBarY);
    gaugeGrad.addColorStop(0, gaugeColors.fill);
    gaugeGrad.addColorStop(1, gaugeColors.glow);
    ctx.fillStyle = gaugeGrad;
    ctx.fillRect(gaugeBarX, gaugeBarY + gaugeBarH - fillH, gaugeBarW, fillH);

    ctx.strokeStyle = gaugeColors.fill + '66';
    ctx.lineWidth = 1;
    ctx.strokeRect(gaugeBarX, gaugeBarY, gaugeBarW, gaugeBarH);

    // Clear threshold line (70% for EFFECTIVE)
    if (state.gaugeType === 'EFFECTIVE') {
      const clearY = gaugeBarY + gaugeBarH * 0.3;
      ctx.strokeStyle = '#FFFFFF88';
      ctx.lineWidth = 2;
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.moveTo(gaugeBarX - 2, clearY);
      ctx.lineTo(gaugeBarX + gaugeBarW + 2, clearY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Gauge percentage at top of bar
    ctx.font = 'bold 12px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = gaugeColors.fill;
    ctx.fillText(`${Math.floor(state.gauge)}%`, gaugeBarX + gaugeBarW / 2, gaugeBarY - 6);

    // Gauge type label (vertical, right of bar)
    ctx.font = 'bold 9px monospace';
    ctx.fillStyle = gaugeColors.fill;
    ctx.save();
    ctx.translate(gaugeBarX + gaugeBarW + 4, gaugeBarY + gaugeBarH);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'left';
    const gaugeLabel = state.arsFallback ? `ARS → ${state.gaugeType}` : state.gaugeType;
    ctx.fillText(gaugeLabel, 0, 0);
    ctx.restore();

    // ─── BOTTOM: Judgment breakdown ───
    const jX = LP;
    const jY = HUD_H - 90;
    ctx.textAlign = 'left';
    const judgLabels: [string, string][] = [
      ['S-CRITICAL', '#FFFF00'], ['CRITICAL', '#FFD700'], ['NEAR', '#AA88FF'], ['ERROR', '#FF2222']
    ];
    judgLabels.forEach(([label, color], i) => {
      ctx.font = 'bold 9px monospace';
      ctx.fillStyle = color;
      ctx.fillText(label, jX, jY + i * 18);
      ctx.textAlign = 'right';
      ctx.font = 'bold 12px monospace';
      ctx.fillText(`${state.judgments[label as keyof typeof state.judgments]}`, jX + 130, jY + i * 18);
      ctx.textAlign = 'left';
    });

    // Grade (bottom right)
    const grade = getGrade(state.score);
    ctx.font = 'bold 28px monospace';
    ctx.textAlign = 'right';
    ctx.fillStyle = grade === 'S' ? '#FFD700' : grade.startsWith('A') ? '#FF8800' : '#AABBCC';
    ctx.fillText(grade, RP, HUD_H - 40);

    // ─── INCOMING LASER INDICATORS (USC-style) ───
    const laserState = laserStateRef.current;
    const INCOMING_WINDOW_MS = 1500;
    for (let side = 0; side < 2; side++) {
      if (laserState.laserActive[side]) continue;
      let nextStart = Infinity;
      for (const laser of chart.lasers) {
        if (laser.side !== side || laser.points.length === 0) continue;
        const startT = laser.points[0].time;
        if (startT > currentTime && startT < nextStart) nextStart = startT;
      }
      const dt = nextStart - currentTime;
      if (dt < 0 || dt > INCOMING_WINDOW_MS) continue;
      const intensity = 1 - dt / INCOMING_WINDOW_MS;
      const flash = 0.5 + 0.5 * Math.sin(currentTime / 80);
      const alpha = Math.min(1, 0.45 + intensity * 0.55) * (0.65 + 0.35 * flash);
      const color = side === 0 ? '#00BBFF' : '#FF00AA';
      const cy = HUD_H * 0.55;
      const bodyLen = 44;
      const halfH = 24;
      const tipInset = 18;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 18;
      if (side === 0) {
        const ex = 14;
        ctx.beginPath();
        ctx.moveTo(ex, cy);
        ctx.lineTo(ex + bodyLen, cy - halfH);
        ctx.lineTo(ex + bodyLen - tipInset, cy - 10);
        ctx.lineTo(ex + bodyLen - tipInset, cy + 10);
        ctx.lineTo(ex + bodyLen, cy + halfH);
        ctx.closePath();
        ctx.fill();
        ctx.font = 'bold 24px monospace';
        ctx.textAlign = 'left';
        ctx.fillText('L', ex + 10, cy + 8);
      } else {
        const ex = HUD_W - 14;
        ctx.beginPath();
        ctx.moveTo(ex, cy);
        ctx.lineTo(ex - bodyLen, cy - halfH);
        ctx.lineTo(ex - bodyLen + tipInset, cy - 10);
        ctx.lineTo(ex - bodyLen + tipInset, cy + 10);
        ctx.lineTo(ex - bodyLen, cy + halfH);
        ctx.closePath();
        ctx.fill();
        ctx.font = 'bold 24px monospace';
        ctx.textAlign = 'right';
        ctx.fillText('R', ex - 10, cy + 8);
      }
      ctx.restore();
    }

    // ─── CHAIN / COMBO DISPLAY (flat, not perspective-transformed) ───
    if (state.combo > 1) {
      const pos = settings.chainPosition || 'center';
      const cx = HUD_W / 2;
      // Map chain positions to HUD-space Y coords (bottom-anchored highway fills ~60% of HUD_H)
      let cy: number, labelY: number;
      if (pos === 'upper') {
        cy = HUD_H * 0.38; labelY = cy + 22;
      } else if (pos === 'upper+') {
        cy = HUD_H * 0.24; labelY = cy + 22;
      } else if (pos === 'judge-line') {
        cy = HUD_H * 0.82; labelY = cy + 14;
      } else {
        // center — default, roughly middle of visible highway
        cy = HUD_H * 0.58; labelY = cy + 22;
      }
      ctx.save();
      ctx.font = 'bold 44px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFFFFF';
      ctx.shadowColor = '#FFD700';
      ctx.shadowBlur = 8;
      ctx.fillText(`${state.combo}`, cx, cy);
      ctx.font = 'bold 11px monospace';
      ctx.fillStyle = '#AABBCC';
      ctx.fillText('CHAIN', cx, labelY);
      ctx.shadowBlur = 0;
      ctx.restore();
    }

    ctx.restore();
  }, [chart, getCurrentBPM, HUD_W]);

  // ─── MAIN RENDER ───
  const render = useCallback(() => {
    const currentTime = getCurrentTime();
    // Visual offset semantics (matches Settings UI label):
    //   negative value → notes appear EARLIER (compensates audio output latency).
    // A note sits on the judge line when visualTime == note.time, so to render
    // notes earlier (ahead of audio) we must INCREASE visualTime relative to
    // currentTime. With a negative stored value that means subtracting it.
    const visualTime = currentTime - (settingsRef.current.visualOffset || 0);

    // Metronome tick (only when no audio file)
    if (!audioFile && gameActiveRef.current) {
      const bpm = getCurrentBPM(currentTime);
      const beatInterval = 60000 / bpm;
      const currentBeat = Math.floor(currentTime / beatInterval);
      if (currentBeat > lastMetronomeBeatRef.current && currentTime > 0) {
        lastMetronomeBeatRef.current = currentBeat;
        playMetronomeClick(currentBeat % 4 === 0);
      }
    }

    // Camera. Roll eases in real time (USC LerpTo). Zoom / manual tilt are the
    // chart's linear graph sampled at visualTime. Lane spin uses chart time.
    const renderNow = performance.now();
    const renderDt = lastRenderTimeRef.current > 0
      ? Math.min((renderNow - lastRenderTimeRef.current) / 1000, 0.1)
      : 1 / 60;
    lastRenderTimeRef.current = renderNow;
    const camBpm = getCurrentBPM(visualTime);
    const scaledPerspective = 620 / Math.max(scale, 0.5);
    const pose = stepCamera(cameraRtRef.current, chart.camera ?? emptyCameraChart(), {
      timeMs: visualTime,
      dtSec: renderDt,
      beatMs: 60000 / Math.max(1, camBpm),
      lasers: chart.lasers,
      bpmAt: getCurrentBPM,
      trackWidthPx: TRACK_W,
      perspectivePx: scaledPerspective,
      basePitchDeg: 56,
    });
    centerSplitRef.current = pose.centerSplit;
    laneHideRef.current = laneHideAt(chart.camera?.laneToggles ?? [], visualTime);
    const perspectiveStyle = `${pose.perspective}px`;
    if (containerRef.current) {
      containerRef.current.style.perspective = perspectiveStyle;
      containerRef.current.style.perspectiveOrigin = '50% 85%';
    }
    if (nemsysPerspectiveRef.current) {
      nemsysPerspectiveRef.current.style.perspective = perspectiveStyle;
      nemsysPerspectiveRef.current.style.perspectiveOrigin = '50% 85%';
    }
    if (spinLayerRef.current) {
      // Screen-space spin of the projected lane, around the judgement line.
      // The deck and the judgement-bar canvas are children of this wrapper.
      spinLayerRef.current.style.transform = spinTransformCss(pose);
      spinLayerRef.current.style.transformOrigin = `50% ${JUDGE_Y}px`;
    }
    // Pitch, zoom and laser roll live on the track group. The canvas (judgement
    // bar and its hit effects) and the EG deck are both children, so they share it.
    if (trackGroupRef.current) {
      trackGroupRef.current.style.transform = highwayTransformCss(pose);
      trackGroupRef.current.style.transformOrigin = '50% 100%';
    }
    if (nemsysContainerRef.current) {
      nemsysContainerRef.current.style.transform = nemsysTransformCss(pose);
      nemsysContainerRef.current.style.transformOrigin = '50% 0%';
    }
    if (previewApi) {
      const preview = (window as unknown as { __wvPreview?: { ready: boolean; getTime: () => number; frameMs: number[] } }).__wvPreview;
      if (preview) {
        preview.ready = gameActiveRef.current;
        preview.getTime = () => getCurrentTime();
        preview.frameMs.push(renderDt * 1000);
        if (preview.frameMs.length > 180) preview.frameMs.shift();
      }
    }

    const hwCtx = highwayCanvasRef.current?.getContext('2d');
    if (hwCtx) renderHighway(hwCtx, visualTime);

    const hudCtx = hudCanvasRef.current?.getContext('2d');
    if (hudCtx) renderHUD(hudCtx, currentTime);
  }, [getCurrentTime, renderHighway, renderHUD, audioFile, getCurrentBPM, playMetronomeClick]);

  const gameLoop = useCallback(() => {
    if (!gameActiveRef.current) return;
    if (pausedRef.current) {
      animFrameRef.current = requestAnimationFrame(gameLoop);
      return;
    }
    const currentTime = getCurrentTime();
    const laserTime = laserInputTime(currentTime, settingsRef.current.laserOffset);
    const now = performance.now();
    const dt = lastGameLoopTimeRef.current > 0 ? Math.min((now - lastGameLoopTimeRef.current) / 1000, 0.1) : 1/60;
    lastGameLoopTimeRef.current = now;
    
    stateRef.current = processMisses(stateRef.current, chart, currentTime);
    if ((settingsRef.current.gameplaySkin || 'exceed-gear') === 'exceed-gear') {
      const misses: { index: number; lane: number }[] = [];
      stateRef.current.noteStates.forEach((st, index) => {
        if (st !== 'miss') return;
        const note = chart.notes[index];
        if (note) misses.push({ index, lane: note.lane });
      });
      egNoteMisses(egFxRef.current, misses, getLaneX, getLaneW, JUDGE_Y, performance.now());
    }
    const flashed = (window as unknown as { __wvPreview?: { flashes?: { lane: number; judgment: string }[] } }).__wvPreview?.flashes;
    if (flashed && flashed.length) {
      const batch = flashed.splice(0, flashed.length);
      for (const flash of batch) showJudgment(flash.lane, flash.judgment);
    }
    // Auto-play logic — uses autoPlayMode (laser | button | all | off).
    // Legacy back-compat: if autoPlayMode is absent, fall back to autoPlayLasers bool.
    const settings = settingsRef.current;
    const apm = autoplayOverrideRef.current || settings.autoPlayMode || (settings.autoPlayLasers ? 'laser' : 'off');
    const autoLasers = apm === 'laser' || apm === 'all';
    const autoButtons = apm === 'button' || apm === 'all';
    let deltas: [number, number];
    if (autoLasers) {
      deltas = [0, 0];
      for (let side = 0; side < 2; side++) {
        const target = getLaserValueAtTime(chart.lasers, side, laserTime);
        if (target !== null) {
          deltas[side] = target - laserStateRef.current.cursorPositions[side];
        }
      }
      knobDeltasRef.current = [0, 0];
    } else {
      deltas = [...knobDeltasRef.current];
      knobDeltasRef.current = [0, 0];
    }
    laserStateRef.current = processLaserTick(laserStateRef.current, chart.lasers, laserTime, dt, deltas);
    const newLaserState = laserStateRef.current;
    const slamSounds = nextSlamSoundMarks(newLaserState.slamHitSegment, slamSoundMarksRef.current);
    slamSoundMarksRef.current = slamSounds.marks;
    if (slamSounds.play[0]) playSlamEffect();
    if (slamSounds.play[1]) playSlamEffect();
    // Mirror active state for Nemsys HUD knob glow
    laserActiveRef.current = [newLaserState.laserActive[0], newLaserState.laserActive[1]];
    // Apply laser tick judgments at BPM-based intervals (not every frame).
    // Same laser time as the cursor (USC Scoring.cpp laser offset), not button inputOffset.
    stateRef.current = processLaserScoringTicks(
      stateRef.current, chart, laserTime, dt,
      [newLaserState.laserActive[0], newLaserState.laserActive[1]],
      [newLaserState.laserHit[0], newLaserState.laserHit[1]],
    );

    // Autoplay BT/FX: auto-hit chips + auto-hold longs
    if (autoButtons) {
      // Auto-hit chips: process any chip within the CRITICAL window
      for (let ni = 0; ni < chart.notes.length; ni++) {
        const note = chart.notes[ni];
        if (note.duration > 0) continue; // skip longs
        if (stateRef.current.noteStates.has(ni)) continue;
        const diff = Math.abs(currentTime - note.time);
        if (diff <= TIMING_WINDOWS.CRITICAL) {
          const prevJ = stateRef.current.lastJudgment;
          stateRef.current = processInput(stateRef.current, chart, currentTime, note.lane, true);
          const newJ = stateRef.current.lastJudgment;
          if (newJ && newJ !== prevJ) {
            playNoteEffect(newJ.note, newJ.judgment);
            if (newJ.judgment !== 'ERROR') showJudgment(note.lane, newJ.judgment);
          }
        }
      }
      // Auto-hold longs: keep all currently-active longs in activeHolds
      const holds = new Set(stateRef.current.activeHolds);
      for (const note of chart.notes) {
        if (note.duration <= 0) continue;
        if (currentTime >= note.time && currentTime <= note.time + note.duration) {
          holds.add(note.lane);
        }
      }
      stateRef.current = { ...stateRef.current, activeHolds: holds };
    }

    // USC-style hold tick scoring for BT/FX longs
    stateRef.current = processHoldTicks(stateRef.current, chart, currentTime, dt);

    inputManagerRef.current?.pollGamepad();
    // Framerate cap — when set, throttle render() to target FPS while keeping
    // logic running every animation frame so input/scoring stay accurate.
    const cap = settings.framerateCap || 0;
    if (cap > 0) {
      const minFrameMs = 1000 / cap;
      if (now - lastRenderTimeRef.current >= minFrameMs - 0.5) {
        lastRenderTimeRef.current = now;
        render();
      }
    } else {
      render();
    }

    // Practice mode: section end / loop / evaluate
    const ps = practiceSettingsRef.current;
    if (ps.enabled) {
      const endT = getEndTime(chart, ps);
      // Failure-loop: restart immediately when success becomes impossible.
      if (ps.loopMode === 'failure' && hasFailedEarly(stateRef.current, ps)) {
        const updatedRun = applyResult(practiceRunRef.current, false, ps);
        practiceRunRef.current = updatedRun;
        const newSpeed = updatedRun.currentSpeed;
        if (newSpeed !== ps.speed) {
          const next = { ...ps, speed: newSpeed };
          practiceSettingsRef.current = next;
          setPracticeSettings(next);
        }
        jumpToPracticeStart(newSpeed, /* failureLoop */ true);
        forcePracticeUI((n) => n + 1);
        animFrameRef.current = requestAnimationFrame(gameLoop);
        return;
      }
      if (currentTime >= endT) {
        const succeeded = evaluateSuccess(stateRef.current, ps);
        const updatedRun = applyResult(practiceRunRef.current, succeeded, ps);
        practiceRunRef.current = updatedRun;
        const newSpeed = updatedRun.currentSpeed;
        if (newSpeed !== ps.speed) {
          const next = { ...ps, speed: newSpeed };
          practiceSettingsRef.current = next;
          setPracticeSettings(next);
        }
        // Loop at end of section in both 'section-end' and 'failure' modes
        // (failure mode falls through to here when the player completes the section
        // without failing — we still loop so they can try the next attempt).
        if (ps.loopMode !== 'off') {
          jumpToPracticeStart(newSpeed);
          forcePracticeUI((n) => n + 1);
          animFrameRef.current = requestAnimationFrame(gameLoop);
          return;
        } else {
          gameActiveRef.current = false;
          onGameEnd(stateRef.current);
          return;
        }
      }
    } else {
      const lastNoteTime = chart.notes.length > 0 ? Math.max(...chart.notes.map(n => n.time + n.duration)) : 0;
      const lastLaserTime = chart.lasers.length > 0 ? Math.max(...chart.lasers.map(l => l.points[l.points.length - 1]?.time || 0)) : 0;
      const audioEndedFlag = !!(audioRef.current && audioRef.current.ended);
      const grace = audioEndedFlag ? 1500 : 3000;
      if (currentTime > Math.max(lastNoteTime, lastLaserTime) + grace) {
        gameActiveRef.current = false;
        onGameEnd(stateRef.current);
        return;
      }
    }
    animFrameRef.current = requestAnimationFrame(gameLoop);
  }, [chart, getCurrentTime, render, onGameEnd, playNoteEffect, playSlamEffect]);

  /** Reset run state and seek to (startBar - leadIn). When failureLoop=true, use failLeadInBars. */
  const jumpToPracticeStart = useCallback((speedOverride?: number, failureLoop = false) => {
    const ps = practiceSettingsRef.current;
    const speed = speedOverride ?? ps.speed;
    const startT = getStartTime(chart, ps);
    const leadIn = failureLoop
      ? getLeadInBarsMs(chart, startT, ps.failLeadInBars)
      : getLeadInMs(chart, startT, ps.leadInBeats);
    const seekMs = Math.max(0, startT - leadIn);
    stateRef.current = createInitialState(settingsRef.current.gaugeType, chart);
    laserStateRef.current = createLaserState();
    cameraRtRef.current = createCameraRuntime();
    knobDeltasRef.current = [0, 0];
    slamSoundMarksRef.current = [null, null];
    lastGameLoopTimeRef.current = 0;
    lastMetronomeBeatRef.current = -1;
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
      audioRef.current.currentTime = seekMs / 1000;
    } else {
      // non-audio path: shift virtual start so getCurrentTime() returns seekMs now
      startTimeRef.current = performance.now() - seekMs;
    }
  }, [chart]);

  // Pause handling
  const togglePause = useCallback(() => {
    const newPaused = !pausedRef.current;
    pausedRef.current = newPaused;
    setPaused(newPaused);
    if (audioRef.current) {
      if (newPaused) {
        audioRef.current.pause();
      } else {
        audioRef.current.play().catch(() => {});
      }
    }
    if (!newPaused && !audioRef.current) {
      // Adjust startTimeRef for time spent paused
      // (for non-audio timing, we'd need to track pause duration — simplified here)
    }
  }, []);

  const handleResume = useCallback(() => {
    pausedRef.current = false;
    setPaused(false);
    if (audioRef.current) {
      audioRef.current.play().catch(() => {});
    }
  }, []);

  const handleRestart = useCallback(() => {
    pausedRef.current = false;
    setPaused(false);
    gameActiveRef.current = false;
    cancelAnimationFrame(animFrameRef.current);
    if (audioRef.current) { audioRef.current.pause(); audioRef.current.currentTime = 0; }
    // Instant restart — skip countdown
    stateRef.current = createInitialState(settingsRef.current.gaugeType, chart);
    laserStateRef.current = createLaserState();
    cameraRtRef.current = createCameraRuntime();
    knobPositionsRef.current = [0.5, 0.5];
    knobDeltasRef.current = [0, 0];
    slamSoundMarksRef.current = [null, null];
    lastGameLoopTimeRef.current = 0;
    lastMetronomeBeatRef.current = -1;
    
    // Start immediately
    gameActiveRef.current = true;
    startTimeRef.current = performance.now();
    setCountdown(null);
    if (audioRef.current) {
      audioRef.current.play().catch(() => {});
    }
    animFrameRef.current = requestAnimationFrame(gameLoop);
  }, [gameLoop]);

  // Input manager setup
  useEffect(() => {
    const settings = loadSettings();
    if (skinOverride) settings.gameplaySkin = skinOverride;
    settingsRef.current = settings;
    const inputManager = new InputManager(settings);

    inputManager.onBTPress = (lane) => {
      btHeldRef.current[lane] = true;
      if (!gameActiveRef.current || pausedRef.current) return;
      const ct = buttonInputTime(getCurrentTime(), settingsRef.current.inputOffset);
      const prevJ = stateRef.current.lastJudgment;
      stateRef.current = processInput(stateRef.current, chart, ct, lane, true);
      judgmentTimeRef.current = getCurrentTime();
      const newJ = stateRef.current.lastJudgment;
      if (newJ && newJ !== prevJ) {
        playNoteEffect(newJ.note, newJ.judgment);
        if (newJ.judgment !== 'ERROR') showJudgment(lane, newJ.judgment);
      }
    };
    inputManager.onBTRelease = (lane) => {
      btHeldRef.current[lane] = false;
      if (!gameActiveRef.current || pausedRef.current) return;
      stateRef.current = processInput(stateRef.current, chart, buttonInputTime(getCurrentTime(), settingsRef.current.inputOffset), lane, false);
    };
    inputManager.onFXPress = (lane) => {
      fxHeldRef.current[lane - 4] = true;
      if (!gameActiveRef.current || pausedRef.current) return;
      const prevJ = stateRef.current.lastJudgment;
      stateRef.current = processInput(stateRef.current, chart, buttonInputTime(getCurrentTime(), settingsRef.current.inputOffset), lane, true);
      judgmentTimeRef.current = getCurrentTime();
      const newJ = stateRef.current.lastJudgment;
      if (newJ && newJ !== prevJ) {
        playNoteEffect(newJ.note, newJ.judgment);
        if (newJ.judgment !== 'ERROR') showJudgment(lane, newJ.judgment);
      }
    };
    inputManager.onFXRelease = (lane) => {
      fxHeldRef.current[lane - 4] = false;
      if (!gameActiveRef.current || pausedRef.current) return;
      stateRef.current = processInput(stateRef.current, chart, buttonInputTime(getCurrentTime(), settingsRef.current.inputOffset), lane, false);
    };
    inputManager.onKnobTurn = (side, delta) => {
      if (pausedRef.current) return;
      // Accumulate deltas for direction-based laser scoring
      knobDeltasRef.current[side] += delta;
      // Also update raw knob position for reference
      const pos = [...knobPositionsRef.current] as [number, number];
      pos[side] = Math.max(0, Math.min(1, pos[side] + delta));
      knobPositionsRef.current = pos;
    };

    inputManager.attach();
    inputManagerRef.current = inputManager;
    return () => inputManager.detach();
  }, [chart, getCurrentTime, playNoteEffect]);

  // Pause / Practice menu key listener
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const pauseKey = settingsRef.current.keyBindings.pause || 'Escape';
      if (e.key === pauseKey && gameActiveRef.current && countdown === null) {
        e.preventDefault();
        // Close practice menu first if open
        if (practiceMenuOpenRef.current) {
          practiceMenuOpenRef.current = false;
          setPracticeMenuOpen(false);
          pausedRef.current = false;
          setPaused(false);
          if (audioRef.current) audioRef.current.play().catch(() => {});
          return;
        }
        togglePause();
        return;
      }
      // Start key — skip countdown / confirm
      const startKey = settingsRef.current.keyBindings.start || ' ';
      if (e.key === startKey && countdown !== null) {
        e.preventDefault();
        setCountdown(null);
        return;
      }
      // 'P' opens practice menu (only when practice mode active)
      if ((e.key === 'p' || e.key === 'P') && practiceSettingsRef.current.enabled
          && gameActiveRef.current && countdown === null && !pausedRef.current) {
        e.preventDefault();
        practiceMenuOpenRef.current = true;
        setPracticeMenuOpen(true);
        pausedRef.current = true;
        setPaused(true);
        if (audioRef.current) audioRef.current.pause();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [togglePause, countdown]);

  // Countdown + start. Guarded so React StrictMode / dep-change re-runs cannot
  // spawn duplicate Audio instances (which caused songs to play multiple times
  // overlapping for cloud charts where this effect re-ran due to identity changes).
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    let cancelled = false;

    const startCountdown = async () => {
      // Tear down any prior audio defensively before creating a new one.
      if (audioRef.current) {
        try { audioRef.current.pause(); } catch {}
        audioRef.current = null;
      }

      // Preload audio with progress, then start. No 3-2-1 countdown — the
      // loading bar serves as the "wait" gate. If there's no audio file we
      // start instantly.
      if (audioFile) {
        setPreloadProgress(0);
        const url = URL.createObjectURL(audioFile);
        const audio = new Audio();
        audio.preload = 'auto';
        audio.volume = settingsRef.current.masterVolume / 100;
        audio.src = url;
        audioRef.current = audio;

        // Track buffered ratio. Use 'progress' + final 'canplaythrough'.
        const updateProgress = () => {
          try {
            if (audio.duration && audio.buffered.length) {
              const end = audio.buffered.end(audio.buffered.length - 1);
              setPreloadProgress(Math.max(0, Math.min(1, end / audio.duration)));
            }
          } catch {}
        };
        audio.addEventListener('progress', updateProgress);

        await new Promise<void>((resolve) => {
          let done = false;
          const finish = () => { if (done) return; done = true; resolve(); };
          audio.addEventListener('canplaythrough', finish, { once: true });
          audio.addEventListener('error', finish, { once: true });
          // Safety fallback: 20s hard cap so a stuck preload still starts.
          setTimeout(finish, 20000);
          // Kick the load
          try { audio.load(); } catch {}
        });
        audio.removeEventListener('progress', updateProgress);
        setPreloadProgress(1);
        if (cancelled) return;
        // Tiny gap so the full bar paints before we vanish the overlay.
        await new Promise(r => setTimeout(r, 80));
        if (cancelled) return;
        setPreloadProgress(null);
        try { await audio.play(); } catch (err) { console.warn('Audio play failed:', err); }
      } else {
        setPreloadProgress(null);
      }

      const settings = settingsRef.current;
      const ps = practiceSettingsRef.current;
      gameActiveRef.current = true;
      startTimeRef.current = performance.now();
      stateRef.current = createInitialState(settings.gaugeType, chart);
      laserStateRef.current = createLaserState();
      cameraRtRef.current = createCameraRuntime();
      knobPositionsRef.current = [0.5, 0.5];
      knobDeltasRef.current = [0, 0];
      slamSoundMarksRef.current = [null, null];
      lastGameLoopTimeRef.current = 0;
      if (ps.enabled && audioRef.current) {
        const startT = getStartTime(chart, ps);
        const leadIn = getLeadInMs(chart, startT, ps.leadInBeats);
        const seekMs = Math.max(0, startT - leadIn);
        audioRef.current.playbackRate = ps.speed;
        try { audioRef.current.currentTime = seekMs / 1000; } catch {}
        practiceRunRef.current = makeInitialRun(ps.speed);
      } else if (ps.enabled) {
        const startT = getStartTime(chart, ps);
        const leadIn = getLeadInMs(chart, startT, ps.leadInBeats);
        const seekMs = Math.max(0, startT - leadIn);
        startTimeRef.current = performance.now() - seekMs;
        practiceRunRef.current = makeInitialRun(ps.speed);
      }
      animFrameRef.current = requestAnimationFrame(gameLoop);
    };

    startCountdown();
    return () => {
      cancelled = true;
      gameActiveRef.current = false;
      cancelAnimationFrame(animFrameRef.current);
      if (audioRef.current) { try { audioRef.current.pause(); } catch {}; audioRef.current = null; }
      startedRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Screenshot harness: hold the chart clock and step the camera to that time.
  useEffect(() => {
    if (!previewApi) return;
    const w = window as unknown as {
      __wvPreview?: {
        ready: boolean;
        seek: (ms: number) => void;
        getTime: () => number;
        frameMs: number[];
        holdAt: number | null;
        flashes: { lane: number; judgment: string }[];
      };
    };
    w.__wvPreview = {
      ready: false,
      frameMs: [],
      holdAt: null,
      flashes: [],
      getTime: () => 0,
      seek(ms: number) {
        this.holdAt = ms;
        startTimeRef.current = performance.now() - ms;
        // Land on the eased pose at this chart time, not one frame out of zero.
        const rt = createCameraRuntime();
        const frame = 1000 / 60;
        const cam = chart.camera ?? emptyCameraChart();
        const stepTo = (timeMs: number) => stepCamera(rt, cam, {
          timeMs,
          dtSec: frame / 1000,
          beatMs: 60000 / Math.max(1, getCurrentBPM(timeMs)),
          lasers: chart.lasers,
          bpmAt: getCurrentBPM,
          trackWidthPx: TRACK_W,
          perspectivePx: 620,
          basePitchDeg: 56,
        });
        for (let t = 0; t < ms; t += frame) stepTo(Math.min(t, ms));
        stepTo(ms);
        cameraRtRef.current = rt;
        lastRenderTimeRef.current = 0;
      },
    };
    return () => { delete w.__wvPreview; };
  }, [previewApi]);

  // Background theme picked from KSH `bg` field, falling back to deterministic random
  const bgTheme = useMemo(() => {
    const seed = `${chart.meta.title}|${chart.meta.artist}|${chart.meta.difficulty}`;
    return pickTheme(chart.meta.bg, seed);
  }, [chart.meta.bg, chart.meta.title, chart.meta.artist, chart.meta.difficulty]);

  const getBgSpeed = useCallback(() => {
    // Speed factor proportional to current scroll rate (BPM × hispeed).
    const ct = getCurrentTime();
    const bpm = getCurrentBPM(ct);
    return (bpm / 120) * (settingsRef.current.scrollSpeed || 1);
  }, [getCurrentBPM, getCurrentTime]);

  return (
    <div className="flex flex-col items-center justify-center w-screen h-screen overflow-hidden relative" style={{ background: '#06060e' }}>
      <SongBackground theme={bgTheme} getSpeed={getBgSpeed} paused={paused} dim={settingsRef.current.bgDim} />
      {(settingsRef.current.gameplaySkin || 'exceed-gear') === 'exceed-gear' && (
        <div aria-hidden style={{
          position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 0,
          background: 'radial-gradient(ellipse at 50% 68%, rgba(0,0,0,0) 12%, rgba(2,4,16,0.55) 58%, rgba(0,0,0,0.82) 100%)',
        }} />
      )}

      {/* Highway layer — independently scaled (USC-style zoom in landscape).
          In landscape we shift the highway upward so the judge line sits at
          ~70% of viewport, leaving the area below visible (BT/FX hit zone, chain). */}
      <div
        className="absolute left-1/2"
        style={{
          width: HUD_W,
          height: HUD_H,
          top: isLandscape ? '48%' : '52%',
          transform: `translate(-50%, -50%) scale(${hwScale})`,
          transformOrigin: 'center center',
          zIndex: 1,
          pointerEvents: 'none',
        }}
      >
        <div
          className="absolute"
          style={{
            left: (HUD_W - HW_W) / 2,
            bottom: CONSOLE_CLEARANCE,
            width: HW_W,
            height: HW_H,
            overflow: 'visible',
          }}
        >
          {/* Spin is outside the perspective so it turns the projected lane
              in the screen plane, around the critical line. The deck and the
              canvas (judgement bar and its hit effects) are inside it. */}
          <div
            ref={spinLayerRef}
            style={{
              position: 'absolute',
              inset: 0,
              transformOrigin: `50% ${JUDGE_Y}px`,
              pointerEvents: 'none',
            }}
          >
            <div
              ref={containerRef}
              style={{
                width: '100%',
                height: '100%',
                perspective: '620px',
                perspectiveOrigin: '50% 85%',
              }}
            >
              <div
                ref={trackGroupRef}
                style={{
                  width: HW_W,
                  height: HW_H,
                  position: 'relative',
                  transformOrigin: '50% 100%',
                  transform: `rotateX(${isLandscape ? 60 : 56}deg)`,
                  overflow: 'visible',
                }}
              >
                <canvas
                  ref={highwayCanvasRef}
                  width={HW_W}
                  height={HW_H}
                  style={{
                    imageRendering: 'auto',
                    display: 'block',
                  }}
                />
                {(settingsRef.current.gameplaySkin || 'exceed-gear') === 'exceed-gear' && (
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
                )}
              </div>
            </div>
          </div>
          {/* Classic Nemsys stays on the judgement line and does not take the lane spin. */}
          {(settingsRef.current.gameplaySkin || 'exceed-gear') !== 'exceed-gear' && (
            <div
              ref={nemsysPerspectiveRef}
              style={{
                position: 'absolute',
                inset: 0,
                perspective: '620px',
                perspectiveOrigin: '50% 85%',
                pointerEvents: 'none',
              }}
            >
              <div
                ref={nemsysContainerRef}
                style={{
                  position: 'absolute',
                  left: '50%',
                  top: '100%',
                  transformOrigin: '50% 0%',
                  width: HW_W * 0.55,
                  pointerEvents: 'none',
                  zIndex: 5,
                }}
              >
                <NemsysHud
                  btHeldRef={btHeldRef}
                  fxHeldRef={fxHeldRef}
                  laserActiveRef={laserActiveRef}
                  width={HW_W * 0.55}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* HUD layer — snaps to viewport edges in landscape (independent scale) */}
      <div
        ref={wrapperRef}
        className="relative"
        style={{
          width: HUD_W,
          height: HUD_H,
          transform: `scale(${scale})`,
          transformOrigin: 'center center',
          zIndex: 2,
        }}
      >
        {/* HUD overlay */}
        <canvas
          ref={hudCanvasRef}
          width={HUD_W}
          height={HUD_H}
          className="absolute inset-0"
          style={{ pointerEvents: 'none', zIndex: 10 }}
        />

        {/* Countdown (used for the in-game start key skip overlay only). */}
        {countdown !== null && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/70 rounded-lg" style={{ zIndex: 20 }}>
            <span className="text-7xl font-bold text-white animate-pulse">{countdown}</span>
          </div>
        )}

        {/* Audio preload progress — shown before the song starts. */}
        {preloadProgress !== null && (
          <div className="absolute inset-0 flex flex-col items-center justify-center" style={{ zIndex: 25, background: 'rgba(4,4,12,0.88)', backdropFilter: 'blur(6px)' }}>
            <div className="text-[10px] tracking-[0.4em] font-bold mb-3" style={{ color: '#00BBFF' }}>LOADING MUSIC</div>
            <div className="text-base font-bold text-white mb-1 max-w-[80%] truncate text-center px-4">{chart.meta.title || 'Untitled'}</div>
            <div className="text-xs mb-6" style={{ color: '#778' }}>{chart.meta.artist || ''}</div>
            <div className="w-[60%] max-w-[420px] h-2 rounded-full overflow-hidden" style={{ background: '#11142a', border: '1px solid #1d2244' }}>
              <div className="h-full transition-[width] duration-150 ease-out"
                style={{
                  width: `${Math.round(preloadProgress * 100)}%`,
                  background: 'linear-gradient(90deg, #00BBFF, #FF00AA)',
                  boxShadow: '0 0 12px #00BBFFaa',
                }} />
            </div>
            <div className="text-[10px] font-mono mt-2" style={{ color: '#556' }}>{Math.round(preloadProgress * 100)}%</div>
          </div>
        )}

        {/* Practice menu overlay */}
        <PracticeMenu
          open={practiceMenuOpen}
          settings={practiceSettings}
          totalBars={chart.bars?.length ?? 0}
          currentSpeed={practiceRunRef.current.currentSpeed}
          attempts={practiceRunRef.current.attempts}
          consecutiveSuccesses={practiceRunRef.current.consecutiveSuccesses}
          onChange={(s) => setPracticeSettings(s)}
          onClose={() => {
            setPracticeMenuOpen(false);
            practiceMenuOpenRef.current = false;
            pausedRef.current = false;
            setPaused(false);
            if (audioRef.current) audioRef.current.play().catch(() => {});
          }}
          onRestartSection={() => {
            setPracticeMenuOpen(false);
            practiceMenuOpenRef.current = false;
            jumpToPracticeStart();
            practiceRunRef.current = makeInitialRun(practiceSettingsRef.current.speed);
            pausedRef.current = false;
            setPaused(false);
            if (audioRef.current) audioRef.current.play().catch(() => {});
          }}
        />

        {/* Pause menu overlay */}
        {paused && !practiceMenuOpen && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/80 rounded-lg" style={{ zIndex: 25 }}>
            <div className="text-3xl font-bold text-white mb-8 tracking-widest">PAUSED</div>
            <div className="flex flex-col gap-3 w-48">
              <button
                onClick={handleResume}
                className="px-6 py-3 rounded-lg font-bold tracking-wider text-white text-sm"
                style={{ background: 'linear-gradient(135deg, #00BBFF, #0088CC)', border: 'none' }}
              >
                RESUME
              </button>
              <button
                onClick={handleRestart}
                className="px-6 py-3 rounded-lg font-bold tracking-wider text-white text-sm"
                style={{ background: 'linear-gradient(135deg, #FFAA00, #CC8800)', border: 'none' }}
              >
                RESTART
              </button>
              <button
                onClick={() => { pausedRef.current = false; setPaused(false); onBack(); }}
                className="px-6 py-3 rounded-lg font-bold tracking-wider text-sm"
                style={{ background: 'rgba(255,255,255,0.1)', border: '1px solid #333', color: '#AAA' }}
              >
                QUIT
              </button>
            </div>
            <div className="mt-6 text-xs" style={{ color: '#556' }}>
              Press {(settingsRef.current.keyBindings.pause || 'Escape').toUpperCase()} to resume
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default GameCanvas;
