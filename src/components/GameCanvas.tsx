import React, { useRef, useEffect, useCallback, useState } from 'react';
import { Chart, Note, LaserSegment } from '@/lib/kshParser';
import {
  GameState, createInitialState, processInput, processMisses,
  calculateScore, calculateExScore, getGrade, getTotalObjects, TIMING_WINDOWS,
  applyLaserJudgment
} from '@/lib/gameEngine';
import { CameraEvent, parseCameraEvents, getCameraState, cameraToTransform, LaserRollState, createLaserRollState, updateLaserRoll, groupEventsByType, EventsByType } from '@/lib/cameraController';
import { LaserState, createLaserState, processLaserTick, getLaserValueAtTime } from '@/lib/laserEngine';
import { InputManager } from '@/lib/inputManager';
import { GameSettings, loadSettings, buildKeyMap, buildKnobKeyMap } from '@/lib/settings';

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

interface GameCanvasProps {
  chart: Chart;
  audioFile: File | null;
  onGameEnd: (state: GameState) => void;
  onBack: () => void;
}

const GameCanvas: React.FC<GameCanvasProps> = ({ chart, audioFile, onGameEnd, onBack }) => {
  const highwayCanvasRef = useRef<HTMLCanvasElement>(null);
  const hudCanvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef<GameState>(createInitialState());
  const laserStateRef = useRef<LaserState>(createLaserState());
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const startTimeRef = useRef<number>(0);
  const gameActiveRef = useRef(false);
  const animFrameRef = useRef<number>(0);
  const inputManagerRef = useRef<InputManager | null>(null);
  const settingsRef = useRef<GameSettings>(loadSettings());
  const cameraEventsRef = useRef<CameraEvent[]>([]);
  const cameraGroupedRef = useRef<EventsByType | null>(null);
  const laserRollRef = useRef<LaserRollState>(createLaserRollState());
  const [countdown, setCountdown] = useState<number | null>(3);
  const judgmentTimeRef = useRef(0);
  const knobPositionsRef = useRef<[number, number]>([0.5, 0.5]);
  const knobDeltasRef = useRef<[number, number]>([0, 0]);
  const lastGameLoopTimeRef = useRef<number>(0);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastMetronomeBeatRef = useRef<number>(-1);

  // Base design dimensions — USC-style 6-column layout
  // Total track = 6 units: [laser lane][4 BT lanes][laser lane]
  const HW_W = 380;
  const HW_H = 1400; // Tall highway for deep perspective
  const TRACK_X = 10; // Left edge of full track (including laser lanes)
  const TRACK_W = 360; // Full track width (6 columns)
  const LANE_W = TRACK_W / 6; // Width of one column (1/6 of track)
  const HIGHWAY_X = TRACK_X + LANE_W; // Left edge of BT area (inside laser lanes)
  const HIGHWAY_W = LANE_W * 4; // BT area width (4 columns)
  const JUDGE_Y = HW_H - 60;
  const HUD_W = 560;
  const HUD_H = 840;
  // Laser mapping: value 0→1 maps across effectiveWidth (5/6 of track), centered
  const LASER_EFFECTIVE_W = LANE_W * 5; // 5/6 of track
  const LASER_EFFECTIVE_X = TRACK_X + LANE_W * 0.5; // offset so 0 and 1 are at laser lane centers
  const LASER_BODY_HALF_W = LANE_W * 0.5; // Fixed horizontal half-width for laser body (1/6 of track / 2)

  // Responsive scaling
  useEffect(() => {
    const updateScale = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const availH = vh - 48;
      const scaleX = vw / HUD_W;
      const scaleY = availH / HUD_H;
      setScale(Math.min(scaleX, scaleY, 2));
    };
    updateScale();
    window.addEventListener('resize', updateScale);
    return () => window.removeEventListener('resize', updateScale);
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

  const getScrollSpeed = useCallback((currentTime: number) => {
    const settings = settingsRef.current;
    if (settings.laneSpeedType === 'CONSTANT') {
      return 0.8 * settings.scrollSpeed;
    }
    const bpm = getCurrentBPM(currentTime);
    return 0.8 * settings.scrollSpeed * (bpm / 120);
  }, [getCurrentBPM]);

  // BT lanes (0-3) sit within HIGHWAY area; FX lanes (4-5) span 2 BT lanes each
  const getLaneX = (lane: number): number => {
    if (lane < 4) return HIGHWAY_X + lane * (HIGHWAY_W / 4) + 2;
    return HIGHWAY_X + (lane - 4) * (HIGHWAY_W / 2) + 2;
  };

  const getLaneW = (lane: number): number => {
    return lane < 4 ? HIGHWAY_W / 4 - 4 : HIGHWAY_W / 2 - 4;
  };

  // Convert laser value (0-1) to screen X using effective width
  const laserToX = (value: number): number => {
    return LASER_EFFECTIVE_X + value * LASER_EFFECTIVE_W;
  };

  const getCurrentTime = useCallback((): number => {
    const settings = settingsRef.current;
    if (audioRef.current && !audioRef.current.paused) {
      return audioRef.current.currentTime * 1000 + (chart.meta.offset || 0) + settings.audioOffset;
    }
    if (!gameActiveRef.current) return 0;
    return performance.now() - startTimeRef.current + (chart.meta.offset || 0) + settings.audioOffset;
  }, [chart.meta.offset]);

  useEffect(() => {
    cameraEventsRef.current = chart.cameraEvents || [];
    cameraGroupedRef.current = groupEventsByType(cameraEventsRef.current);
  }, [chart]);

  // ─── HIGHWAY RENDERING (3D transformed) ───
  const renderHighway = useCallback((ctx: CanvasRenderingContext2D, currentTime: number) => {
    const state = stateRef.current;
    const laserState = laserStateRef.current;
    const scrollSpeed = getScrollSpeed(currentTime);
    const VISIBLE_MS = JUDGE_Y / scrollSpeed;
    const settings = settingsRef.current;

    // Background
    ctx.fillStyle = '#06060e';
    ctx.fillRect(0, 0, HW_W, HW_H);

    // Full track background (including laser lanes)
    const trackGrad = ctx.createLinearGradient(TRACK_X, 0, TRACK_X, HW_H);
    trackGrad.addColorStop(0, 'rgba(8, 8, 20, 0.7)');
    trackGrad.addColorStop(0.5, 'rgba(12, 12, 28, 0.9)');
    trackGrad.addColorStop(1, 'rgba(6, 6, 18, 0.95)');
    ctx.fillStyle = trackGrad;
    ctx.fillRect(TRACK_X, 0, TRACK_W, HW_H);

    // Laser lane tint (subtle colored gutters)
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = '#00BBFF';
    ctx.fillRect(TRACK_X, 0, LANE_W, HW_H);
    ctx.fillStyle = '#FF00AA';
    ctx.fillRect(TRACK_X + TRACK_W - LANE_W, 0, LANE_W, HW_H);
    ctx.globalAlpha = 1;

    // ─── Barlines (measure lines + beat lines) ───
    if (chart.bpmChanges.length > 0) {
      const bpm = getCurrentBPM(currentTime);
      const beatInterval = 60000 / bpm;
      const firstBeat = Math.floor((currentTime) / beatInterval) * beatInterval;

      for (let t = firstBeat - beatInterval; t <= currentTime + VISIBLE_MS + beatInterval; t += beatInterval) {
        const y = JUDGE_Y - (t - currentTime) * scrollSpeed;
        if (y < -10 || y > HW_H) continue;

        const beatInMeasure = Math.round(t / beatInterval) % 4;
        if (beatInMeasure === 0) {
          ctx.strokeStyle = 'rgba(200, 200, 255, 0.5)';
          ctx.lineWidth = 2;
        } else {
          ctx.strokeStyle = 'rgba(40, 40, 80, 0.35)';
          ctx.lineWidth = 1;
        }
        ctx.beginPath();
        ctx.moveTo(TRACK_X, y);
        ctx.lineTo(TRACK_X + TRACK_W, y);
        ctx.stroke();
      }
    }

    // Lane dividers — BT lane separators
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const x = HIGHWAY_X + i * (HIGHWAY_W / 4);
      ctx.strokeStyle = i === 0 || i === 4 ? 'rgba(0, 187, 255, 0.35)' : 'rgba(40, 40, 70, 0.5)';
      ctx.beginPath();
      ctx.moveTo(x, 0); ctx.lineTo(x, HW_H); ctx.stroke();
    }
    // Center divider
    ctx.strokeStyle = 'rgba(255, 102, 0, 0.15)';
    ctx.beginPath();
    ctx.moveTo(HIGHWAY_X + HIGHWAY_W / 2, 0);
    ctx.lineTo(HIGHWAY_X + HIGHWAY_W / 2, HW_H);
    ctx.stroke();

    // Track outer border glow
    for (const side of [TRACK_X, TRACK_X + TRACK_W]) {
      const borderGrad = ctx.createLinearGradient(0, 0, 0, HW_H);
      borderGrad.addColorStop(0, 'rgba(0, 187, 255, 0.05)');
      borderGrad.addColorStop(0.8, 'rgba(0, 187, 255, 0.3)');
      borderGrad.addColorStop(1, 'rgba(0, 187, 255, 0.5)');
      ctx.strokeStyle = borderGrad;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(side, 0); ctx.lineTo(side, HW_H); ctx.stroke();
    }

    // Laser tracks
    for (const laser of chart.lasers) {
      if (laser.points.length < 2) continue;
      const color = laser.side === 0 ? '#00BBFF' : '#FF00AA';
      const isHit = laserState.laserHit[laser.side];
      const LASER_HALF_W = HIGHWAY_W / 8; // ~35px, about one lane width

      // Helper: detect slam segments
      const isSlam = (a: { time: number; value: number }, b: { time: number; value: number }) => {
        const timeDiff = b.time - a.time;
        const valueDiff = Math.abs(b.value - a.value);
        return timeDiff <= 130 && valueDiff > 0.1;
      };

      // Interpolation helper for smooth curves
      const getInterpolatedPoints = (a: { time: number; value: number }, b: { time: number; value: number }) => {
        const pixelDist = Math.abs((b.value - a.value) * HIGHWAY_W);
        const numSteps = Math.max(1, Math.ceil(pixelDist / 8));
        const points: { x: number; y: number }[] = [];
        for (let s = 0; s <= numSteps; s++) {
          const t = s / numSteps;
          const time = a.time + (b.time - a.time) * t;
          const value = a.value + (b.value - a.value) * t;
          points.push({ x: HIGHWAY_X + value * HIGHWAY_W, y: JUDGE_Y - (time - currentTime) * scrollSpeed });
        }
        return points;
      };

      const SLAM_BODY_H = 6; // Thin horizontal slam body
      const SLAM_OVERLAY_H = 8; // Slim slam overlay

      // --- Body fill (including slam connections) ---
      ctx.globalAlpha = isHit ? 0.45 : 0.25;
      ctx.fillStyle = color;
      for (let i = 0; i < laser.points.length - 1; i++) {
        const a = laser.points[i], b = laser.points[i + 1];
        const yA = JUDGE_Y - (a.time - currentTime) * scrollSpeed;
        const yB = JUDGE_Y - (b.time - currentTime) * scrollSpeed;
        if (yA < -100 && yB < -100) continue;
        if (yA > HW_H + 100 && yB > HW_H + 100) continue;

        if (isSlam(a, b)) {
          // Slam body: perfectly horizontal, no extra x-padding beyond the endpoints
          const xA = HIGHWAY_X + a.value * HIGHWAY_W;
          const xB = HIGHWAY_X + b.value * HIGHWAY_W;
          const minX = Math.min(xA, xB);
          const maxX = Math.max(xA, xB);
          ctx.fillRect(minX, yA - SLAM_BODY_H / 2, maxX - minX, SLAM_BODY_H);
        } else {
          // Check if this segment is adjacent to a slam
          const prevIsSlam = i > 0 && isSlam(laser.points[i - 1], a);
          const nextIsSlam = i < laser.points.length - 2 && isSlam(b, laser.points[i + 2]);
          // Use perpendicular offsets so steep angles don't appear thinner
          const pts = getInterpolatedPoints(a, b);
          if (pts.length < 2) continue;
          ctx.beginPath();
          const leftEdge: { x: number; y: number }[] = [];
          const rightEdge: { x: number; y: number }[] = [];
          for (let p = 0; p < pts.length; p++) {
            let dx: number, dy: number;
            if (p === 0 && prevIsSlam) {
              // At slam boundary: use direction from this segment only, don't smooth
              dx = pts[1].x - pts[0].x;
              dy = pts[1].y - pts[0].y;
            } else if (p === pts.length - 1 && nextIsSlam) {
              // At slam boundary: use direction from this segment only, don't smooth
              dx = pts[p].x - pts[p - 1].x;
              dy = pts[p].y - pts[p - 1].y;
            } else if (p === 0) {
              dx = pts[1].x - pts[0].x;
              dy = pts[1].y - pts[0].y;
            } else if (p === pts.length - 1) {
              dx = pts[p].x - pts[p - 1].x;
              dy = pts[p].y - pts[p - 1].y;
            } else {
              dx = pts[p + 1].x - pts[p - 1].x;
              dy = pts[p + 1].y - pts[p - 1].y;
            }
            const len = Math.sqrt(dx * dx + dy * dy);
            let nx: number, ny: number;
            if (len < 0.01) {
              nx = LASER_HALF_W;
              ny = 0;
            } else {
              nx = -dy / len * LASER_HALF_W;
              ny = dx / len * LASER_HALF_W;
              // Ensure minimum horizontal width for steep sweeps
              const minHorizW = LASER_HALF_W * 0.7;
              if (Math.abs(nx) < minHorizW) {
                const scale = minHorizW / Math.max(Math.abs(nx), 0.001);
                nx *= scale;
                ny *= scale;
              }
            }
            leftEdge.push({ x: pts[p].x + nx, y: pts[p].y + ny });
            rightEdge.push({ x: pts[p].x - nx, y: pts[p].y - ny });
          }
          ctx.moveTo(leftEdge[0].x, leftEdge[0].y);
          for (let p = 1; p < leftEdge.length; p++) ctx.lineTo(leftEdge[p].x, leftEdge[p].y);
          for (let p = rightEdge.length - 1; p >= 0; p--) ctx.lineTo(rightEdge[p].x, rightEdge[p].y);
          ctx.closePath();
          ctx.fill();
        }
      }
      // End cap: draw a small rectangle at the last point if it doesn't end in a slam
      {
        const lastPt = laser.points[laser.points.length - 1];
        const prevPt = laser.points[laser.points.length - 2];
        if (!isSlam(prevPt, lastPt)) {
          const yEnd = JUDGE_Y - (lastPt.time - currentTime) * scrollSpeed;
          if (yEnd > -100 && yEnd < HW_H + 100) {
            const xEnd = HIGHWAY_X + lastPt.value * HIGHWAY_W;
            ctx.fillRect(xEnd - LASER_HALF_W, yEnd - 4, LASER_HALF_W * 2, 8);
          }
        }
        // Also draw start cap
        const firstPt = laser.points[0];
        const nextPt = laser.points[1];
        if (!isSlam(firstPt, nextPt)) {
          const yStart = JUDGE_Y - (firstPt.time - currentTime) * scrollSpeed;
          if (yStart > -100 && yStart < HW_H + 100) {
            const xStart = HIGHWAY_X + firstPt.value * HIGHWAY_W;
            ctx.fillRect(xStart - LASER_HALF_W, yStart - 4, LASER_HALF_W * 2, 8);
          }
        }
      }

      // --- Center line (continuous through slams) ---
      ctx.globalAlpha = isHit ? 0.9 : 0.65;
      ctx.strokeStyle = color;
      ctx.lineWidth = isHit ? 5 : 4;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < laser.points.length - 1; i++) {
        const a = laser.points[i], b = laser.points[i + 1];
        const yA = JUDGE_Y - (a.time - currentTime) * scrollSpeed;
        const yB = JUDGE_Y - (b.time - currentTime) * scrollSpeed;
        if (yA < -100 && yB < -100) { started = false; continue; }
        if (yA > HW_H + 100 && yB > HW_H + 100) { started = false; continue; }

        if (isSlam(a, b)) {
          // Connect through slam: draw to start of slam, then horizontal to end
          const xA = HIGHWAY_X + a.value * HIGHWAY_W;
          const xB = HIGHWAY_X + b.value * HIGHWAY_W;
          if (!started) { ctx.moveTo(xA, yA); started = true; } else ctx.lineTo(xA, yA);
          ctx.lineTo(xB, yB);
        } else {
          const pts = getInterpolatedPoints(a, b);
          for (let p = 0; p < pts.length; p++) {
            if (!started && p === 0) { ctx.moveTo(pts[p].x, pts[p].y); started = true; }
            else ctx.lineTo(pts[p].x, pts[p].y);
          }
        }
      }
      ctx.stroke();

      // --- Slam overlays (white bar + arrow on top of the continuous line) ---
      for (let i = 0; i < laser.points.length - 1; i++) {
        const a = laser.points[i], b = laser.points[i + 1];
        if (!isSlam(a, b)) continue;
        const y = JUDGE_Y - (a.time - currentTime) * scrollSpeed;
        if (y < -50 || y > HW_H + 50) continue;
        const xA = HIGHWAY_X + a.value * HIGHWAY_W;
        const xB = HIGHWAY_X + b.value * HIGHWAY_W;
        const minX = Math.min(xA, xB);
        const maxX = Math.max(xA, xB);
        const slamW = maxX - minX;

        ctx.save();
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.9;
        ctx.shadowColor = color;
        ctx.shadowBlur = 8;
        ctx.fillRect(minX - 2, y - SLAM_OVERLAY_H / 2 - 1, slamW + 4, SLAM_OVERLAY_H + 2);
        ctx.shadowBlur = 0;
        ctx.globalAlpha = 1.0;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(minX, y - SLAM_OVERLAY_H / 2 + 1, slamW, SLAM_OVERLAY_H - 2);

        const dir = b.value > a.value ? 1 : -1;
        const arrowX = dir > 0 ? maxX + 8 : minX - 8;
        ctx.beginPath();
        ctx.moveTo(arrowX, y);
        ctx.lineTo(arrowX - dir * 10, y - 8);
        ctx.lineTo(arrowX - dir * 10, y + 8);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.8;
        ctx.fill();
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }

    // Notes - draw FX first, then BT on top so BT remains readable when overlapping
    // Pass 1: FX notes (lanes 4-5)
    for (let i = 0; i < chart.notes.length; i++) {
      const note = chart.notes[i];
      if (note.lane < 4) continue;
      if (state.noteStates.has(i)) continue;
      const noteEndTime = note.time + note.duration;
      if (noteEndTime < currentTime - 200) continue;
      if (note.time > currentTime + VISIBLE_MS) continue;

      const x = getLaneX(note.lane);
      const w = getLaneW(note.lane);

      if (note.duration > 0) {
        const yTop = JUDGE_Y - (noteEndTime - currentTime) * scrollSpeed;
        const yBot = JUDGE_Y - (note.time - currentTime) * scrollSpeed;
        const cTop = Math.max(0, yTop), cBot = Math.min(HW_H, yBot);

        const fxGrad = ctx.createLinearGradient(x, 0, x + w, 0);
        fxGrad.addColorStop(0, 'rgba(255, 120, 0, 0.45)');
        fxGrad.addColorStop(0.5, 'rgba(255, 160, 40, 0.55)');
        fxGrad.addColorStop(1, 'rgba(255, 120, 0, 0.45)');
        ctx.fillStyle = fxGrad;
        ctx.fillRect(x - 1, cTop, w + 2, cBot - cTop);
        ctx.strokeStyle = 'rgba(255, 140, 40, 0.8)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x - 1, cTop, w + 2, cBot - cTop);
        if (yTop > 0) { ctx.fillStyle = '#FF8833'; ctx.fillRect(x - 1, yTop, w + 2, 6); }
        if (yBot < HW_H) { ctx.fillStyle = '#FF8833'; ctx.fillRect(x - 1, yBot - 6, w + 2, 6); }
        ctx.fillStyle = 'rgba(255, 200, 100, 0.15)';
        ctx.fillRect(x + w / 4, cTop, w / 2, cBot - cTop);
      } else {
        const y = JUDGE_Y - (note.time - currentTime) * scrollSpeed;
        if (y < -20 || y > HW_H + 20) continue;
        ctx.fillStyle = '#FF7722';
        ctx.shadowColor = '#FF9944';
        ctx.shadowBlur = 8;
        ctx.fillRect(x, y - 6, w, 12);
        ctx.shadowBlur = 0;
      }
    }
    // Pass 2: BT notes (lanes 0-3) on top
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
        const yTop = JUDGE_Y - (noteEndTime - currentTime) * scrollSpeed;
        const yBot = JUDGE_Y - (note.time - currentTime) * scrollSpeed;
        const cTop = Math.max(0, yTop), cBot = Math.min(HW_H, yBot);

        ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
        ctx.fillRect(x, cTop, w, cBot - cTop);
        ctx.strokeStyle = 'rgba(200, 220, 255, 0.5)';
        ctx.lineWidth = 2;
        ctx.strokeRect(x, cTop, w, cBot - cTop);
        if (yTop > 0) { ctx.fillStyle = '#CCE0FF'; ctx.fillRect(x, yTop, w, 5); }
        if (yBot < HW_H) { ctx.fillStyle = '#CCE0FF'; ctx.fillRect(x, yBot - 5, w, 5); }
      } else {
        const y = JUDGE_Y - (note.time - currentTime) * scrollSpeed;
        if (y < -20 || y > HW_H + 20) continue;
        ctx.fillStyle = '#E8F0FF';
        ctx.shadowColor = '#5588FF';
        ctx.shadowBlur = 6;
        ctx.fillRect(x, y - 4, w, 8);
        ctx.shadowBlur = 0;
      }
    }

    // Judgment line
    const jLineGrad = ctx.createLinearGradient(HIGHWAY_X, 0, HIGHWAY_X + HIGHWAY_W, 0);
    jLineGrad.addColorStop(0, '#00BBFF');
    jLineGrad.addColorStop(0.5, '#FF1155');
    jLineGrad.addColorStop(1, '#FF00AA');
    ctx.fillStyle = jLineGrad;
    ctx.shadowColor = '#FF1155';
    ctx.shadowBlur = 12;
    ctx.fillRect(HIGHWAY_X - 3, JUDGE_Y - 2, HIGHWAY_W + 6, 4);
    ctx.shadowBlur = 0;

    // Knob cursors
    for (let side = 0; side < 2; side++) {
      const knobX = HIGHWAY_X + laserState.cursorPositions[side] * HIGHWAY_W;
      const color = side === 0 ? '#00BBFF' : '#FF00AA';
      const isActive = laserState.laserActive[side];
      const isHit = laserState.laserHit[side];

      if (isActive) {
        const expected = getLaserValueAtTime(chart.lasers, side, currentTime);
        if (expected !== null) {
          const expX = HIGHWAY_X + expected * HIGHWAY_W;
          ctx.strokeStyle = color; ctx.globalAlpha = 0.3; ctx.lineWidth = 2;
          ctx.setLineDash([4, 4]);
          ctx.beginPath(); ctx.moveTo(expX, JUDGE_Y - 15); ctx.lineTo(expX, JUDGE_Y + 15); ctx.stroke();
          ctx.setLineDash([]); ctx.globalAlpha = 1;
        }
      }

      ctx.fillStyle = color;
      ctx.globalAlpha = isActive ? (isHit ? 1.0 : 0.5) : 0.3;
      ctx.beginPath(); ctx.arc(knobX, JUDGE_Y, isHit ? 10 : 7, 0, Math.PI * 2); ctx.fill();
      if (isHit) { ctx.shadowColor = color; ctx.shadowBlur = 15; ctx.fill(); ctx.shadowBlur = 0; }
      ctx.globalAlpha = 1;
    }

    // Key press indicators
    const inputManager = inputManagerRef.current;
    if (inputManager) {
      const keysDown = inputManager.getKeysDown();
      for (let lane = 0; lane < 6; lane++) {
        const keyNames = [...settings.keyBindings.bt, ...settings.keyBindings.fx];
        if (keysDown.has(keyNames[lane]?.toLowerCase())) {
          const lx = getLaneX(lane), lw = getLaneW(lane);
          ctx.fillStyle = lane < 4 ? 'rgba(200, 220, 255, 0.08)' : 'rgba(255, 120, 30, 0.08)';
          ctx.fillRect(lx, 0, lw, JUDGE_Y);
          ctx.fillStyle = lane < 4 ? '#CCE0FF' : '#FF8833';
          ctx.fillRect(lx, JUDGE_Y - 8, lw, 16);
        }
      }
    }

    // Judgment display
    if (state.lastJudgment && currentTime - judgmentTimeRef.current < 400) {
      const j = state.lastJudgment;
      ctx.font = 'bold 22px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = JUDGMENT_COLORS[j.judgment] || '#FFF';
      ctx.shadowColor = JUDGMENT_COLORS[j.judgment] || '#FFF';
      ctx.shadowBlur = 8;
      ctx.fillText(j.judgment, HIGHWAY_X + HIGHWAY_W / 2, JUDGE_Y + 35);
      ctx.shadowBlur = 0;
    }

    // Combo
    if (state.combo > 1) {
      ctx.font = 'bold 44px monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFFFFF';
      ctx.shadowColor = '#FFD700';
      ctx.shadowBlur = 8;
      ctx.fillText(`${state.combo}`, HIGHWAY_X + HIGHWAY_W / 2, JUDGE_Y - 45);
      ctx.font = 'bold 11px monospace';
      ctx.fillStyle = '#AABBCC';
      ctx.fillText('CHAIN', HIGHWAY_X + HIGHWAY_W / 2, JUDGE_Y - 25);
      ctx.shadowBlur = 0;
    }
  }, [chart, getScrollSpeed, getCurrentBPM]);

  // ─── HUD RENDERING (flat overlay — SDVX EXCEED GEAR layout) ───
  const renderHUD = useCallback((ctx: CanvasRenderingContext2D, currentTime: number) => {
    const state = stateRef.current;
    const settings = settingsRef.current;
    const bpm = getCurrentBPM(currentTime);
    const gaugeColors = GAUGE_COLORS[state.gaugeType] || GAUGE_COLORS['EFFECTIVE'];

    ctx.clearRect(0, 0, HUD_W, HUD_H);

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

    // Title + artist (below BPM block)
    ctx.font = 'bold 12px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#FFFFFF';
    const title = chart.meta.title || 'UNKNOWN';
    ctx.fillText(title.length > 20 ? title.substring(0, 19) + '…' : title, LP, 100);
    ctx.font = '11px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#8899AA';
    const artist = chart.meta.artist || '';
    ctx.fillText(artist.length > 22 ? artist.substring(0, 21) + '…' : artist, LP, 116);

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

    ctx.restore();
  }, [chart, getCurrentBPM]);

  // ─── MAIN RENDER ───
  const render = useCallback(() => {
    const currentTime = getCurrentTime();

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

    // Camera transform
    const camState = getCameraState(cameraEventsRef.current, currentTime, cameraGroupedRef.current || undefined);
    
    // Update laser-induced roll
    const laserState = laserStateRef.current;
    laserRollRef.current = updateLaserRoll(
      laserRollRef.current,
      laserState.laserActive,
      [laserState.cursorPositions[0], laserState.cursorPositions[1]],
      1 / 60
    );
    
    const camTransform = cameraToTransform(camState, laserRollRef.current.currentRoll);
    if (containerRef.current) {
      containerRef.current.style.perspective = `${camTransform.perspective}px`;
      containerRef.current.style.perspectiveOrigin = '50% 85%';
    }
    if (highwayCanvasRef.current) {
      highwayCanvasRef.current.style.transform =
        `rotateX(${camTransform.rotateX}deg) rotateZ(${camTransform.rotateZ}deg)`;
      highwayCanvasRef.current.style.transformOrigin = '50% 100%';
    }

    const hwCtx = highwayCanvasRef.current?.getContext('2d');
    if (hwCtx) renderHighway(hwCtx, currentTime);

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
    const now = performance.now();
    const dt = lastGameLoopTimeRef.current > 0 ? Math.min((now - lastGameLoopTimeRef.current) / 1000, 0.1) : 1/60;
    lastGameLoopTimeRef.current = now;
    
    stateRef.current = processMisses(stateRef.current, chart, currentTime);
    // Auto-play lasers: override knob deltas to perfectly track targets
    const settings = settingsRef.current;
    let deltas: [number, number];
    if (settings.autoPlayLasers) {
      deltas = [0, 0];
      for (let side = 0; side < 2; side++) {
        const target = getLaserValueAtTime(chart.lasers, side, currentTime);
        if (target !== null) {
          deltas[side] = target - laserStateRef.current.cursorPositions[side];
        }
      }
      knobDeltasRef.current = [0, 0];
    } else {
      deltas = [...knobDeltasRef.current];
      knobDeltasRef.current = [0, 0];
    }
    const prevLaserState = laserStateRef.current;
    laserStateRef.current = processLaserTick(laserStateRef.current, chart.lasers, currentTime, dt, deltas);
    const newLaserState = laserStateRef.current;
    // Apply laser tick judgments to game state scoring
    for (let side = 0; side < 2; side++) {
      if (newLaserState.laserActive[side]) {
        stateRef.current = applyLaserJudgment(stateRef.current, newLaserState.laserHit[side]);
      }
    }
    inputManagerRef.current?.pollGamepad();
    render();

    const lastNoteTime = chart.notes.length > 0 ? Math.max(...chart.notes.map(n => n.time + n.duration)) : 0;
    const lastLaserTime = chart.lasers.length > 0 ? Math.max(...chart.lasers.map(l => l.points[l.points.length - 1]?.time || 0)) : 0;
    if (currentTime > Math.max(lastNoteTime, lastLaserTime) + 3000) {
      gameActiveRef.current = false;
      onGameEnd(stateRef.current);
      return;
    }
    animFrameRef.current = requestAnimationFrame(gameLoop);
  }, [chart, getCurrentTime, render, onGameEnd]);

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
    stateRef.current = createInitialState(settingsRef.current.gaugeType);
    laserStateRef.current = createLaserState();
    laserRollRef.current = createLaserRollState();
    knobPositionsRef.current = [0.5, 0.5];
    knobDeltasRef.current = [0, 0];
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
    settingsRef.current = settings;
    const inputManager = new InputManager(settings);

    inputManager.onBTPress = (lane) => {
      if (!gameActiveRef.current || pausedRef.current) return;
      const ct = getCurrentTime() + settingsRef.current.inputOffset;
      stateRef.current = processInput(stateRef.current, chart, ct, lane, true);
      judgmentTimeRef.current = getCurrentTime();
    };
    inputManager.onBTRelease = (lane) => {
      if (!gameActiveRef.current || pausedRef.current) return;
      stateRef.current = processInput(stateRef.current, chart, getCurrentTime() + settingsRef.current.inputOffset, lane, false);
    };
    inputManager.onFXPress = (lane) => {
      if (!gameActiveRef.current || pausedRef.current) return;
      stateRef.current = processInput(stateRef.current, chart, getCurrentTime() + settingsRef.current.inputOffset, lane, true);
      judgmentTimeRef.current = getCurrentTime();
    };
    inputManager.onFXRelease = (lane) => {
      if (!gameActiveRef.current || pausedRef.current) return;
      stateRef.current = processInput(stateRef.current, chart, getCurrentTime() + settingsRef.current.inputOffset, lane, false);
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
  }, [chart, getCurrentTime]);

  // Pause key listener
  useEffect(() => {
    const handlePauseKey = (e: KeyboardEvent) => {
      const pauseKey = settingsRef.current.keyBindings.pause || 'Escape';
      if (e.key === pauseKey && gameActiveRef.current && countdown === null) {
        e.preventDefault();
        togglePause();
      }
    };
    window.addEventListener('keydown', handlePauseKey);
    return () => window.removeEventListener('keydown', handlePauseKey);
  }, [togglePause, countdown]);

  // Countdown + start
  useEffect(() => {
    const startCountdown = async () => {
      setCountdown(3);
      await new Promise(r => setTimeout(r, 1000));
      setCountdown(2);
      await new Promise(r => setTimeout(r, 1000));
      setCountdown(1);
      await new Promise(r => setTimeout(r, 1000));
      setCountdown(null);

      if (audioFile) {
        const url = URL.createObjectURL(audioFile);
        const audio = new Audio(url);
        audio.volume = settingsRef.current.masterVolume / 100;
        audioRef.current = audio;
        try { await audio.play(); } catch (err) { console.warn('Audio play failed:', err); }
      }

      const settings = settingsRef.current;
      gameActiveRef.current = true;
      startTimeRef.current = performance.now();
      stateRef.current = createInitialState(settings.gaugeType);
      laserStateRef.current = createLaserState();
      laserRollRef.current = createLaserRollState();
      knobPositionsRef.current = [0.5, 0.5];
      knobDeltasRef.current = [0, 0];
      lastGameLoopTimeRef.current = 0;
      animFrameRef.current = requestAnimationFrame(gameLoop);
    };

    startCountdown();
    return () => {
      gameActiveRef.current = false;
      cancelAnimationFrame(animFrameRef.current);
      if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }
    };
  }, [audioFile, gameLoop]);

  return (
    <div className="flex flex-col items-center justify-center min-h-screen overflow-hidden" style={{ background: '#06060e' }}>
      <div
        ref={wrapperRef}
        className="relative"
        style={{
          width: HUD_W,
          height: HUD_H,
          transform: `scale(${scale})`,
          transformOrigin: 'center center',
        }}
      >
        {/* Highway layer — 3D transformed */}
        <div
          ref={containerRef}
          className="absolute"
          style={{
            left: (HUD_W - HW_W) / 2,
            bottom: 0,
            width: HW_W,
            height: HW_H,
            perspective: '620px',
            perspectiveOrigin: '50% 85%',
            overflow: 'hidden',
          }}
        >
          <canvas
            ref={highwayCanvasRef}
            width={HW_W}
            height={HW_H}
            style={{
              imageRendering: 'crisp-edges',
              transformOrigin: '50% 100%',
              transform: 'rotateX(48deg)',
            }}
          />
        </div>

        {/* HUD overlay */}
        <canvas
          ref={hudCanvasRef}
          width={HUD_W}
          height={HUD_H}
          className="absolute inset-0"
          style={{ pointerEvents: 'none', zIndex: 10 }}
        />

        {/* Countdown */}
        {countdown !== null && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/70 rounded-lg" style={{ zIndex: 20 }}>
            <span className="text-7xl font-bold text-white animate-pulse">{countdown}</span>
          </div>
        )}

        {/* Pause menu overlay */}
        {paused && (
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
      <button
        onClick={onBack}
        className="mt-2 px-4 py-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
        style={{ zIndex: 30 }}
      >
        ← Back to Menu
      </button>
    </div>
  );
};

export default GameCanvas;
