import React, { useRef, useEffect, useCallback, useState } from 'react';
import { Chart, Note, LaserSegment } from '@/lib/kshParser';
import {
  GameState, createInitialState, processInput, processMisses,
  calculateScore, getGrade, TIMING_WINDOWS
} from '@/lib/gameEngine';

// Key bindings: BT = D F J K, FX = C M
const KEY_MAP: Record<string, number> = {
  'd': 0, 'f': 1, 'j': 2, 'k': 3,
  'c': 4, 'm': 5,
};

const LANE_COLORS = [
  '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF', // BT (white)
  '#FF6600', '#FF6600', // FX (orange)
];

const LANE_HOLD_COLORS = [
  '#FFFFFF', '#FFFFFF', '#FFFFFF', '#FFFFFF',
  '#FF6600', '#FF6600',
];

const JUDGMENT_COLORS: Record<string, string> = {
  'S-CRITICAL': '#FFFF00',
  'CRITICAL': '#FFD700',
  'NEAR': '#AA88FF',
  'ERROR': '#FF2222',
};

interface GameCanvasProps {
  chart: Chart;
  audioFile: File | null;
  onGameEnd: (state: GameState) => void;
  onBack: () => void;
}

const GameCanvas: React.FC<GameCanvasProps> = ({ chart, audioFile, onGameEnd, onBack }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef<GameState>(createInitialState());
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const startTimeRef = useRef<number>(0);
  const gameActiveRef = useRef(false);
  const animFrameRef = useRef<number>(0);
  const keysDownRef = useRef<Set<string>>(new Set());
  const [countdown, setCountdown] = useState<number | null>(3);
  const judgmentTimeRef = useRef(0);

  const CANVAS_W = 400;
  const CANVAS_H = 700;
  const HIGHWAY_X = 60;
  const HIGHWAY_W = 280;
  const JUDGE_Y = CANVAS_H - 80;
  const SCROLL_SPEED = 0.6; // pixels per ms
  const VISIBLE_MS = JUDGE_Y / SCROLL_SPEED;

  const BT_WIDTH = HIGHWAY_W / 4 - 4;
  const FX_WIDTH = HIGHWAY_W / 2 - 4;

  const getLaneX = (lane: number): number => {
    if (lane < 4) return HIGHWAY_X + lane * (HIGHWAY_W / 4) + 2;
    return HIGHWAY_X + (lane - 4) * (HIGHWAY_W / 2) + 2;
  };

  const getLaneW = (lane: number): number => {
    return lane < 4 ? BT_WIDTH : FX_WIDTH;
  };

  const getCurrentTime = useCallback((): number => {
    if (audioRef.current && !audioRef.current.paused) {
      return audioRef.current.currentTime * 1000 + (chart.meta.offset || 0);
    }
    if (!gameActiveRef.current) return 0;
    return performance.now() - startTimeRef.current + (chart.meta.offset || 0);
  }, [chart.meta.offset]);

  const render = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const currentTime = getCurrentTime();
    const state = stateRef.current;

    // Background
    ctx.fillStyle = '#0a0a12';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    // Highway background
    const grad = ctx.createLinearGradient(HIGHWAY_X, 0, HIGHWAY_X, CANVAS_H);
    grad.addColorStop(0, 'rgba(20, 20, 40, 0.9)');
    grad.addColorStop(1, 'rgba(10, 10, 25, 0.95)');
    ctx.fillStyle = grad;
    ctx.fillRect(HIGHWAY_X, 0, HIGHWAY_W, CANVAS_H);

    // Lane dividers
    ctx.strokeStyle = 'rgba(60, 60, 100, 0.5)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const x = HIGHWAY_X + i * (HIGHWAY_W / 4);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, CANVAS_H);
      ctx.stroke();
    }

    // FX divider
    ctx.strokeStyle = 'rgba(100, 60, 20, 0.3)';
    const fxMid = HIGHWAY_X + HIGHWAY_W / 2;
    ctx.beginPath();
    ctx.moveTo(fxMid, 0);
    ctx.lineTo(fxMid, CANVAS_H);
    ctx.stroke();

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
        // Hold note
        const yTop = JUDGE_Y - (noteEndTime - currentTime) * SCROLL_SPEED;
        const yBot = JUDGE_Y - (note.time - currentTime) * SCROLL_SPEED;
        const clampTop = Math.max(0, yTop);
        const clampBot = Math.min(CANVAS_H, yBot);

        ctx.fillStyle = note.lane < 4
          ? 'rgba(255, 255, 255, 0.3)'
          : 'rgba(255, 102, 0, 0.3)';
        ctx.fillRect(x, clampTop, w, clampBot - clampTop);

        // Hold borders
        ctx.strokeStyle = LANE_HOLD_COLORS[note.lane];
        ctx.lineWidth = 2;
        ctx.strokeRect(x, clampTop, w, clampBot - clampTop);

        // End cap
        if (yTop > 0) {
          ctx.fillStyle = LANE_COLORS[note.lane];
          ctx.fillRect(x, yTop, w, 6);
        }
        // Start cap
        if (yBot < CANVAS_H) {
          ctx.fillStyle = LANE_COLORS[note.lane];
          ctx.fillRect(x, yBot - 6, w, 6);
        }
      } else {
        // Chip note
        const y = JUDGE_Y - (note.time - currentTime) * SCROLL_SPEED;
        if (y < -20 || y > CANVAS_H + 20) continue;

        if (note.lane < 4) {
          // BT chip - white rectangle
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(x, y - 5, w, 10);
          // Glow
          ctx.shadowColor = '#88AAFF';
          ctx.shadowBlur = 8;
          ctx.fillRect(x, y - 5, w, 10);
          ctx.shadowBlur = 0;
        } else {
          // FX chip - orange rectangle
          ctx.fillStyle = '#FF6600';
          ctx.fillRect(x, y - 7, w, 14);
          ctx.shadowColor = '#FF8800';
          ctx.shadowBlur = 10;
          ctx.fillRect(x, y - 7, w, 14);
          ctx.shadowBlur = 0;
        }
      }
    }

    // Draw lasers
    for (const laser of chart.lasers) {
      if (laser.points.length < 2) continue;
      const color = laser.side === 0 ? '#00BBFF' : '#FF00AA';
      
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      
      let started = false;
      for (const pt of laser.points) {
        const y = JUDGE_Y - (pt.time - currentTime) * SCROLL_SPEED;
        if (y < -100 || y > CANVAS_H + 100) continue;
        const x = HIGHWAY_X + pt.value * HIGHWAY_W;
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Judgment line
    ctx.fillStyle = '#FF1155';
    ctx.shadowColor = '#FF1155';
    ctx.shadowBlur = 15;
    ctx.fillRect(HIGHWAY_X - 5, JUDGE_Y - 2, HIGHWAY_W + 10, 4);
    ctx.shadowBlur = 0;

    // Key press indicators
    for (let lane = 0; lane < 6; lane++) {
      const keyNames = ['d', 'f', 'j', 'k', 'c', 'm'];
      if (keysDownRef.current.has(keyNames[lane])) {
        const x = getLaneX(lane);
        const w = getLaneW(lane);
        ctx.fillStyle = lane < 4 
          ? 'rgba(255, 255, 255, 0.15)' 
          : 'rgba(255, 102, 0, 0.15)';
        ctx.fillRect(x, 0, w, JUDGE_Y);
        
        // Bright flash at judge line
        ctx.fillStyle = lane < 4 ? '#FFFFFF' : '#FF8800';
        ctx.fillRect(x, JUDGE_Y - 10, w, 20);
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
      const label = j.judgment === 'S-CRITICAL' ? 'S-CRITICAL' : j.judgment;
      ctx.fillText(label, HIGHWAY_X + HIGHWAY_W / 2, JUDGE_Y + 40);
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

    // Score display (top)
    ctx.font = 'bold 20px monospace';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(
      state.score.toString().padStart(8, '0'),
      HIGHWAY_X + HIGHWAY_W, 30
    );

    // Gauge (right side)
    const gaugeH = 400;
    const gaugeX = HIGHWAY_X + HIGHWAY_W + 15;
    const gaugeY = 60;
    ctx.fillStyle = 'rgba(40, 40, 60, 0.8)';
    ctx.fillRect(gaugeX, gaugeY, 20, gaugeH);
    const fillH = (state.gauge / 100) * gaugeH;
    const gaugeColor = state.gauge >= 70 ? '#00FF88' : '#FF4444';
    ctx.fillStyle = gaugeColor;
    ctx.fillRect(gaugeX, gaugeY + gaugeH - fillH, 20, fillH);
    ctx.strokeStyle = 'rgba(100, 100, 140, 0.8)';
    ctx.strokeRect(gaugeX, gaugeY, 20, gaugeH);

    // Lane labels at bottom
    ctx.font = '12px monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(150, 150, 180, 0.7)';
    const labels = ['D', 'F', 'J', 'K', 'C', 'M'];
    for (let i = 0; i < 6; i++) {
      const x = getLaneX(i) + getLaneW(i) / 2;
      ctx.fillText(labels[i], x, CANVAS_H - 10);
    }

    // Song info
    ctx.font = '12px "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(180, 180, 200, 0.8)';
    ctx.fillText(chart.meta.title || 'Unknown', 5, 20);
    ctx.fillText(chart.meta.artist || '', 5, 36);
  }, [chart, getCurrentTime]);

  const gameLoop = useCallback(() => {
    if (!gameActiveRef.current) return;
    
    const currentTime = getCurrentTime();
    
    // Process misses
    stateRef.current = processMisses(stateRef.current, chart, currentTime);
    
    // Render
    render();

    // Check if game is over
    const lastNoteTime = chart.notes.length > 0 
      ? Math.max(...chart.notes.map(n => n.time + n.duration))
      : 0;
    
    if (currentTime > lastNoteTime + 3000) {
      gameActiveRef.current = false;
      onGameEnd(stateRef.current);
      return;
    }

    animFrameRef.current = requestAnimationFrame(gameLoop);
  }, [chart, getCurrentTime, render, onGameEnd]);

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.repeat) return;
    const lane = KEY_MAP[e.key.toLowerCase()];
    if (lane === undefined) return;
    e.preventDefault();
    keysDownRef.current.add(e.key.toLowerCase());

    if (!gameActiveRef.current) return;
    const currentTime = getCurrentTime();
    stateRef.current = processInput(stateRef.current, chart, currentTime, lane, true);
    judgmentTimeRef.current = currentTime;
  }, [chart, getCurrentTime]);

  const handleKeyUp = useCallback((e: KeyboardEvent) => {
    const lane = KEY_MAP[e.key.toLowerCase()];
    if (lane === undefined) return;
    keysDownRef.current.delete(e.key.toLowerCase());

    if (!gameActiveRef.current) return;
    const currentTime = getCurrentTime();
    stateRef.current = processInput(stateRef.current, chart, currentTime, lane, false);
  }, [chart, getCurrentTime]);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [handleKeyDown, handleKeyUp]);

  // Start game with countdown
  useEffect(() => {
    let timer: NodeJS.Timeout;
    
    const startCountdown = async () => {
      setCountdown(3);
      await new Promise(r => setTimeout(r, 1000));
      setCountdown(2);
      await new Promise(r => setTimeout(r, 1000));
      setCountdown(1);
      await new Promise(r => setTimeout(r, 1000));
      setCountdown(null);

      // Start audio if available
      if (audioFile) {
        const url = URL.createObjectURL(audioFile);
        const audio = new Audio(url);
        audioRef.current = audio;
        try {
          await audio.play();
        } catch (err) {
          console.warn('Audio play failed:', err);
        }
      }

      gameActiveRef.current = true;
      startTimeRef.current = performance.now();
      stateRef.current = createInitialState();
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
      clearTimeout(timer);
    };
  }, [audioFile, gameLoop]);

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-[#06060e]">
      <div className="relative">
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className="border border-muted/20 rounded-lg shadow-2xl"
          style={{ imageRendering: 'crisp-edges' }}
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
