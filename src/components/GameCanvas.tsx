import React, { useRef, useEffect, useCallback, useState } from 'react';
import { Chart, Note, LaserSegment } from '@/lib/kshParser';
import {
  GameState, createInitialState, processInput, processMisses,
  calculateScore, getGrade, TIMING_WINDOWS
} from '@/lib/gameEngine';
import { CameraEvent, parseCameraEvents, getCameraState, cameraToTransform } from '@/lib/cameraController';
import { LaserState, createLaserState, processLaserInput, getLaserValueAtTime } from '@/lib/laserEngine';
import { InputManager } from '@/lib/inputManager';
import { GameSettings, loadSettings, buildKeyMap, buildKnobKeyMap } from '@/lib/settings';

const LANE_COLORS = ['#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FF6600', '#FF6600'];
const JUDGMENT_COLORS: Record<string, string> = {
  'S-CRITICAL': '#FFFF00', 'CRITICAL': '#FFD700', 'NEAR': '#AA88FF', 'ERROR': '#FF2222',
};

interface GameCanvasProps {
  chart: Chart;
  audioFile: File | null;
  onGameEnd: (state: GameState) => void;
  onBack: () => void;
}

const GameCanvas: React.FC<GameCanvasProps> = ({ chart, audioFile, onGameEnd, onBack }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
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
  const [countdown, setCountdown] = useState<number | null>(3);
  const judgmentTimeRef = useRef(0);
  const knobPositionsRef = useRef<[number, number]>([0.5, 0.5]);

  const CANVAS_W = 400;
  const CANVAS_H = 700;
  const HIGHWAY_X = 60;
  const HIGHWAY_W = 280;
  const JUDGE_Y = CANVAS_H - 80;

  const getScrollSpeed = useCallback(() => {
    return 0.6 * settingsRef.current.scrollSpeed;
  }, []);

  const getLaneX = (lane: number): number => {
    if (lane < 4) return HIGHWAY_X + lane * (HIGHWAY_W / 4) + 2;
    return HIGHWAY_X + (lane - 4) * (HIGHWAY_W / 2) + 2;
  };

  const getLaneW = (lane: number): number => {
    return lane < 4 ? HIGHWAY_W / 4 - 4 : HIGHWAY_W / 2 - 4;
  };

  const getCurrentTime = useCallback((): number => {
    const settings = settingsRef.current;
    if (audioRef.current && !audioRef.current.paused) {
      return audioRef.current.currentTime * 1000 + (chart.meta.offset || 0) + settings.audioOffset;
    }
    if (!gameActiveRef.current) return 0;
    return performance.now() - startTimeRef.current + (chart.meta.offset || 0) + settings.audioOffset;
  }, [chart.meta.offset]);

  // Parse camera events from chart source
  useEffect(() => {
    // Camera events are parsed from the raw chart data
    // For now we'll use the chart's laser data to create dynamic camera movement
    cameraEventsRef.current = [];
  }, [chart]);

  const render = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const currentTime = getCurrentTime();
    const state = stateRef.current;
    const laserState = laserStateRef.current;
    const scrollSpeed = getScrollSpeed();
    const VISIBLE_MS = JUDGE_Y / scrollSpeed;

    // Get camera state
    const camState = getCameraState(cameraEventsRef.current, currentTime);
    const camTransform = cameraToTransform(camState);

    // Apply CSS transform to container for 3D perspective
    if (containerRef.current) {
      containerRef.current.style.perspective = `${camTransform.perspective}px`;
      containerRef.current.style.perspectiveOrigin = '50% 80%';
    }
    if (canvasRef.current) {
      canvasRef.current.style.transform = 
        `rotateX(${camTransform.rotateX}deg) rotateZ(${camTransform.rotateZ}deg) scaleY(${camTransform.scaleY}) translateY(${camTransform.translateY}px)`;
      canvasRef.current.style.transformOrigin = '50% 100%';
    }

    // Background
    ctx.fillStyle = '#0a0a12';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Highway background
    const grad = ctx.createLinearGradient(HIGHWAY_X, 0, HIGHWAY_X, CANVAS_H);
    grad.addColorStop(0, 'rgba(15, 15, 30, 0.6)');
    grad.addColorStop(0.7, 'rgba(20, 20, 40, 0.9)');
    grad.addColorStop(1, 'rgba(10, 10, 25, 0.95)');
    ctx.fillStyle = grad;
    ctx.fillRect(HIGHWAY_X, 0, HIGHWAY_W, CANVAS_H);

    // Beat lines
    if (chart.bpmChanges.length > 0) {
      const bpm = chart.bpmChanges[chart.bpmChanges.length - 1].bpm;
      const beatInterval = 60000 / bpm;
      const firstBeat = Math.floor((currentTime - VISIBLE_MS) / beatInterval) * beatInterval;
      ctx.strokeStyle = 'rgba(60, 60, 100, 0.3)';
      ctx.lineWidth = 1;
      for (let t = firstBeat; t <= currentTime + 200; t += beatInterval) {
        const y = JUDGE_Y - (t - currentTime) * scrollSpeed;
        if (y < 0 || y > CANVAS_H) continue;
        ctx.beginPath();
        ctx.moveTo(HIGHWAY_X, y);
        ctx.lineTo(HIGHWAY_X + HIGHWAY_W, y);
        ctx.stroke();
      }
    }

    // Lane dividers
    ctx.strokeStyle = 'rgba(60, 60, 100, 0.4)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const x = HIGHWAY_X + i * (HIGHWAY_W / 4);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, CANVAS_H);
      ctx.stroke();
    }

    // Highway border glow
    ctx.strokeStyle = 'rgba(0, 187, 255, 0.3)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(HIGHWAY_X, 0);
    ctx.lineTo(HIGHWAY_X, CANVAS_H);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(HIGHWAY_X + HIGHWAY_W, 0);
    ctx.lineTo(HIGHWAY_X + HIGHWAY_W, CANVAS_H);
    ctx.stroke();

    // Draw laser tracks
    for (const laser of chart.lasers) {
      if (laser.points.length < 2) continue;
      const color = laser.side === 0 ? '#00BBFF' : '#FF00AA';
      const isHit = laserState.laserHit[laser.side];

      // Draw laser body (filled area)
      ctx.globalAlpha = isHit ? 0.4 : 0.2;
      ctx.fillStyle = color;
      
      for (let i = 0; i < laser.points.length - 1; i++) {
        const a = laser.points[i];
        const b = laser.points[i + 1];
        const yA = JUDGE_Y - (a.time - currentTime) * scrollSpeed;
        const yB = JUDGE_Y - (b.time - currentTime) * scrollSpeed;
        
        if (yA < -100 && yB < -100) continue;
        if (yA > CANVAS_H + 100 && yB > CANVAS_H + 100) continue;

        const xA = HIGHWAY_X + a.value * HIGHWAY_W;
        const xB = HIGHWAY_X + b.value * HIGHWAY_W;
        const halfW = 12;

        ctx.beginPath();
        ctx.moveTo(xA - halfW, yA);
        ctx.lineTo(xA + halfW, yA);
        ctx.lineTo(xB + halfW, yB);
        ctx.lineTo(xB - halfW, yB);
        ctx.closePath();
        ctx.fill();
      }

      // Laser center line
      ctx.globalAlpha = isHit ? 0.9 : 0.6;
      ctx.strokeStyle = color;
      ctx.lineWidth = isHit ? 4 : 3;
      ctx.beginPath();
      let started = false;
      for (const pt of laser.points) {
        const y = JUDGE_Y - (pt.time - currentTime) * scrollSpeed;
        if (y < -100 || y > CANVAS_H + 100) continue;
        const x = HIGHWAY_X + pt.value * HIGHWAY_W;
        if (!started) { ctx.moveTo(x, y); started = true; }
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      // Laser slam (instant direction change) highlight
      for (let i = 0; i < laser.points.length - 1; i++) {
        const a = laser.points[i];
        const b = laser.points[i + 1];
        if (b.time - a.time < 5 && Math.abs(b.value - a.value) > 0.1) {
          const y = JUDGE_Y - (a.time - currentTime) * scrollSpeed;
          if (y < -50 || y > CANVAS_H + 50) continue;
          const xA = HIGHWAY_X + a.value * HIGHWAY_W;
          const xB = HIGHWAY_X + b.value * HIGHWAY_W;
          ctx.fillStyle = color;
          ctx.globalAlpha = 0.6;
          ctx.fillRect(Math.min(xA, xB) - 2, y - 8, Math.abs(xB - xA) + 4, 16);
        }
      }
      ctx.globalAlpha = 1;
    }

    // Draw notes
    for (let i = 0; i < chart.notes.length; i++) {
      const note = chart.notes[i];
      if (state.noteStates.has(i)) continue;

      const noteEndTime = note.time + note.duration;
      if (noteEndTime < currentTime - 200) continue;
      if (note.time > currentTime + VISIBLE_MS) continue;

      const x = getLaneX(note.lane);
      const w = getLaneW(note.lane);

      if (note.duration > 0) {
        const yTop = JUDGE_Y - (noteEndTime - currentTime) * scrollSpeed;
        const yBot = JUDGE_Y - (note.time - currentTime) * scrollSpeed;
        const clampTop = Math.max(0, yTop);
        const clampBot = Math.min(CANVAS_H, yBot);

        ctx.fillStyle = note.lane < 4 ? 'rgba(255, 255, 255, 0.25)' : 'rgba(255, 102, 0, 0.25)';
        ctx.fillRect(x, clampTop, w, clampBot - clampTop);

        ctx.strokeStyle = LANE_COLORS[note.lane];
        ctx.lineWidth = 2;
        ctx.strokeRect(x, clampTop, w, clampBot - clampTop);

        if (yTop > 0) {
          ctx.fillStyle = LANE_COLORS[note.lane];
          ctx.fillRect(x, yTop, w, 6);
        }
        if (yBot < CANVAS_H) {
          ctx.fillStyle = LANE_COLORS[note.lane];
          ctx.fillRect(x, yBot - 6, w, 6);
        }
      } else {
        const y = JUDGE_Y - (note.time - currentTime) * scrollSpeed;
        if (y < -20 || y > CANVAS_H + 20) continue;

        if (note.lane < 4) {
          ctx.fillStyle = '#FFFFFF';
          ctx.shadowColor = '#88AAFF';
          ctx.shadowBlur = 8;
          ctx.fillRect(x, y - 5, w, 10);
          ctx.shadowBlur = 0;
        } else {
          ctx.fillStyle = '#FF6600';
          ctx.shadowColor = '#FF8800';
          ctx.shadowBlur = 10;
          ctx.fillRect(x, y - 7, w, 14);
          ctx.shadowBlur = 0;
        }
      }
    }

    // Judgment line
    ctx.fillStyle = '#FF1155';
    ctx.shadowColor = '#FF1155';
    ctx.shadowBlur = 15;
    ctx.fillRect(HIGHWAY_X - 5, JUDGE_Y - 2, HIGHWAY_W + 10, 4);
    ctx.shadowBlur = 0;

    // Knob position indicators at judgment line
    for (let side = 0; side < 2; side++) {
      const knobX = HIGHWAY_X + knobPositionsRef.current[side] * HIGHWAY_W;
      const color = side === 0 ? '#00BBFF' : '#FF00AA';
      const isActive = laserState.laserActive[side];
      const isHit = laserState.laserHit[side];

      if (isActive) {
        // Draw expected position marker
        const expected = getLaserValueAtTime(chart.lasers, side, currentTime);
        if (expected !== null) {
          const expX = HIGHWAY_X + expected * HIGHWAY_W;
          ctx.strokeStyle = color;
          ctx.globalAlpha = 0.4;
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(expX, JUDGE_Y - 15);
          ctx.lineTo(expX, JUDGE_Y + 15);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;
        }
      }

      // Draw knob cursor
      ctx.fillStyle = color;
      ctx.globalAlpha = isActive ? (isHit ? 1.0 : 0.5) : 0.3;
      ctx.beginPath();
      ctx.arc(knobX, JUDGE_Y, isHit ? 10 : 7, 0, Math.PI * 2);
      ctx.fill();
      
      if (isHit) {
        ctx.shadowColor = color;
        ctx.shadowBlur = 15;
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      ctx.globalAlpha = 1;
    }

    // Key press indicators
    const settings = settingsRef.current;
    const inputManager = inputManagerRef.current;
    if (inputManager) {
      const keysDown = inputManager.getKeysDown();
      for (let lane = 0; lane < 6; lane++) {
        const keyNames = [...settings.keyBindings.bt, ...settings.keyBindings.fx];
        if (keysDown.has(keyNames[lane]?.toLowerCase())) {
          const x = getLaneX(lane);
          const w = getLaneW(lane);
          ctx.fillStyle = lane < 4 ? 'rgba(255, 255, 255, 0.12)' : 'rgba(255, 102, 0, 0.12)';
          ctx.fillRect(x, 0, w, JUDGE_Y);
          ctx.fillStyle = lane < 4 ? '#FFFFFF' : '#FF8800';
          ctx.fillRect(x, JUDGE_Y - 10, w, 20);
        }
      }
    }

    // Judgment display
    if (state.lastJudgment && currentTime - judgmentTimeRef.current < 500) {
      const j = state.lastJudgment;
      ctx.font = 'bold 24px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = JUDGMENT_COLORS[j.judgment] || '#FFF';
      ctx.shadowColor = JUDGMENT_COLORS[j.judgment] || '#FFF';
      ctx.shadowBlur = 10;
      ctx.fillText(j.judgment, HIGHWAY_X + HIGHWAY_W / 2, JUDGE_Y + 40);
      ctx.shadowBlur = 0;
    }

    // Combo
    if (state.combo > 1) {
      ctx.font = 'bold 48px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFFFFF';
      ctx.shadowColor = '#FFD700';
      ctx.shadowBlur = 10;
      ctx.fillText(`${state.combo}`, HIGHWAY_X + HIGHWAY_W / 2, JUDGE_Y - 40);
      ctx.font = '14px "Segoe UI", sans-serif';
      ctx.fillText('COMBO', HIGHWAY_X + HIGHWAY_W / 2, JUDGE_Y - 20);
      ctx.shadowBlur = 0;
    }

    // Score display
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(state.score.toString().padStart(8, '0'), HIGHWAY_X + HIGHWAY_W, 30);

    // Gauge
    const gaugeH = 400;
    const gaugeX = HIGHWAY_X + HIGHWAY_W + 15;
    const gaugeY = 60;
    ctx.fillStyle = 'rgba(40, 40, 60, 0.8)';
    ctx.fillRect(gaugeX, gaugeY, 20, gaugeH);
    const fillH = (state.gauge / 100) * gaugeH;
    ctx.fillStyle = state.gauge >= 70 ? '#00FF88' : '#FF4444';
    ctx.fillRect(gaugeX, gaugeY + gaugeH - fillH, 20, fillH);
    ctx.strokeStyle = 'rgba(100, 100, 140, 0.8)';
    ctx.strokeRect(gaugeX, gaugeY, 20, gaugeH);

    // Knob labels at bottom
    ctx.font = '10px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#00BBFF';
    const leftKeys = settings.keyBindings.knobLeft;
    ctx.fillText(`${leftKeys[0].toUpperCase()}←  →${leftKeys[1].toUpperCase()}`, HIGHWAY_X - 25, CANVAS_H - 10);
    ctx.fillStyle = '#FF00AA';
    const rightKeys = settings.keyBindings.knobRight;
    ctx.fillText(`${rightKeys[0].toUpperCase()}←  →${rightKeys[1].toUpperCase()}`, HIGHWAY_X + HIGHWAY_W + 25, CANVAS_H - 10);

    // Lane key labels
    ctx.font = '12px monospace';
    ctx.fillStyle = 'rgba(150, 150, 180, 0.7)';
    const btLabels = settings.keyBindings.bt;
    const fxLabels = settings.keyBindings.fx;
    const allLabels = [...btLabels, ...fxLabels];
    for (let i = 0; i < 6; i++) {
      const x = getLaneX(i) + getLaneW(i) / 2;
      ctx.fillText(allLabels[i].toUpperCase(), x, CANVAS_H - 25);
    }

    // Song info
    ctx.font = '12px "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(180, 180, 200, 0.8)';
    ctx.fillText(chart.meta.title || 'Unknown', 5, 20);
    ctx.fillText(chart.meta.artist || '', 5, 36);
  }, [chart, getCurrentTime, getScrollSpeed]);

  const gameLoop = useCallback(() => {
    if (!gameActiveRef.current) return;

    const currentTime = getCurrentTime();

    // Process misses
    stateRef.current = processMisses(stateRef.current, chart, currentTime);

    // Process laser input
    laserStateRef.current = processLaserInput(
      laserStateRef.current,
      chart.lasers,
      currentTime,
      knobPositionsRef.current
    );

    // Poll gamepad
    inputManagerRef.current?.pollGamepad();

    // Render
    render();

    // Check if game is over
    const lastNoteTime = chart.notes.length > 0
      ? Math.max(...chart.notes.map(n => n.time + n.duration))
      : 0;
    const lastLaserTime = chart.lasers.length > 0
      ? Math.max(...chart.lasers.map(l => l.points[l.points.length - 1]?.time || 0))
      : 0;
    const endTime = Math.max(lastNoteTime, lastLaserTime);

    if (currentTime > endTime + 3000) {
      gameActiveRef.current = false;
      onGameEnd(stateRef.current);
      return;
    }

    animFrameRef.current = requestAnimationFrame(gameLoop);
  }, [chart, getCurrentTime, render, onGameEnd]);

  // Set up input manager
  useEffect(() => {
    const settings = loadSettings();
    settingsRef.current = settings;
    const inputManager = new InputManager(settings);

    inputManager.onBTPress = (lane) => {
      if (!gameActiveRef.current) return;
      const currentTime = getCurrentTime() + settingsRef.current.inputOffset;
      stateRef.current = processInput(stateRef.current, chart, currentTime, lane, true);
      judgmentTimeRef.current = getCurrentTime();
    };

    inputManager.onBTRelease = (lane) => {
      if (!gameActiveRef.current) return;
      const currentTime = getCurrentTime() + settingsRef.current.inputOffset;
      stateRef.current = processInput(stateRef.current, chart, currentTime, lane, false);
    };

    inputManager.onFXPress = (lane) => {
      if (!gameActiveRef.current) return;
      const currentTime = getCurrentTime() + settingsRef.current.inputOffset;
      stateRef.current = processInput(stateRef.current, chart, currentTime, lane, true);
      judgmentTimeRef.current = getCurrentTime();
    };

    inputManager.onFXRelease = (lane) => {
      if (!gameActiveRef.current) return;
      const currentTime = getCurrentTime() + settingsRef.current.inputOffset;
      stateRef.current = processInput(stateRef.current, chart, currentTime, lane, false);
    };

    inputManager.onKnobTurn = (side, delta) => {
      const pos = [...knobPositionsRef.current] as [number, number];
      pos[side] = Math.max(0, Math.min(1, pos[side] + delta));
      knobPositionsRef.current = pos;
    };

    inputManager.attach();
    inputManagerRef.current = inputManager;

    return () => {
      inputManager.detach();
    };
  }, [chart, getCurrentTime]);

  // Start game with countdown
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

      gameActiveRef.current = true;
      startTimeRef.current = performance.now();
      stateRef.current = createInitialState();
      laserStateRef.current = createLaserState();
      knobPositionsRef.current = [0.5, 0.5];
      animFrameRef.current = requestAnimationFrame(gameLoop);
    };

    startCountdown();

    return () => {
      gameActiveRef.current = false;
      cancelAnimationFrame(animFrameRef.current);
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, [audioFile, gameLoop]);

  return (
    <div className="flex flex-col items-center justify-center min-h-screen" style={{ background: '#06060e' }}>
      <div ref={containerRef} className="relative" style={{ perspective: '800px', perspectiveOrigin: '50% 80%' }}>
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className="border border-muted/20 rounded-lg shadow-2xl"
          style={{
            imageRendering: 'crisp-edges',
            transformOrigin: '50% 100%',
            transform: 'rotateX(55deg)',
            transition: 'transform 0.1s ease-out',
          }}
        />
        {countdown !== null && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/70 rounded-lg">
            <span className="text-7xl font-bold text-white animate-pulse">{countdown}</span>
          </div>
        )}
      </div>
      <button
        onClick={onBack}
        className="mt-4 px-4 py-2 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        ← Back to Menu
      </button>
    </div>
  );
};

export default GameCanvas;
