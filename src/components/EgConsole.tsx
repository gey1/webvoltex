// EXCEED GEAR-style console, drawn. Original geometry — not a cabinet photo
// and not a USC skin texture.
//
// The parent places this element's top-left on the track's critical line
// (see trackTransform.ts). Knob needles show the laser cursor (0–1), the
// same value the highway cursors use. Button wells light from held keys
// or active holds.
import React, { useEffect, useRef } from 'react';
import type { GameState } from '@/lib/gameEngine';
import type { LaserState } from '@/lib/laserEngine';
import type { GameSettings } from '@/lib/settings';

interface EgConsoleProps {
  width: number;
  settingsRef: React.MutableRefObject<GameSettings>;
  stateRef: React.MutableRefObject<GameState>;
  laserStateRef: React.MutableRefObject<LaserState>;
  btHeldRef: React.MutableRefObject<boolean[]>;
  fxHeldRef: React.MutableRefObject<boolean[]>;
}

export function egConsoleHeight(width: number): number {
  return Math.round(width * 0.42);
}

const EgConsole: React.FC<EgConsoleProps> = ({
  width, settingsRef, stateRef, laserStateRef, btHeldRef, fxHeldRef,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const height = egConsoleHeight(width);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    const draw = () => {
      const colors = settingsRef.current.laserColors;
      const left = colors?.left || '#00BBFF';
      const right = colors?.right || '#FF00AA';
      const laser = laserStateRef.current;
      const holds = stateRef.current.activeHolds;
      const bt = [0, 1, 2, 3].map((i) => btHeldRef.current[i] || holds.has(i));
      const fx = [0, 1].map((i) => fxHeldRef.current[i] || holds.has(4 + i));
      paintConsole(ctx, canvas.width, canvas.height, {
        left, right,
        cursor: [laser.cursorPositions[0], laser.cursorPositions[1]],
        active: [laser.laserActive[0], laser.laserActive[1]],
        hit: [laser.laserHit[0], laser.laserHit[1]],
        bt, fx,
      });
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [settingsRef, stateRef, laserStateRef, btHeldRef, fxHeldRef]);

  const dpr = 2;
  return (
    <canvas
      ref={canvasRef}
      width={Math.round(width * dpr)}
      height={Math.round(height * dpr)}
      style={{ width, height, display: 'block' }}
      aria-hidden
    />
  );
};

interface PaintState {
  left: string;
  right: string;
  cursor: [number, number];
  active: [boolean, boolean];
  hit: [boolean, boolean];
  bt: boolean[];
  fx: boolean[];
}

function paintConsole(ctx: CanvasRenderingContext2D, pw: number, ph: number, s: PaintState) {
  ctx.setTransform(pw / 360, 0, 0, ph / egConsoleHeight(360), 0, 0);
  ctx.clearRect(0, 0, 360, egConsoleHeight(360));
  const W = 360;
  const H = egConsoleHeight(360);
  const lane = W / 6;

  // Back plate. Chamfered, two metal layers, brushed shade.
  roundedPlate(ctx, 6, 2, W - 12, H - 8, 10);
  const plate = ctx.createLinearGradient(0, 0, 0, H);
  plate.addColorStop(0, '#24344e');
  plate.addColorStop(0.08, '#152033');
  plate.addColorStop(0.5, '#0c121e');
  plate.addColorStop(1, '#070b12');
  ctx.fillStyle = plate;
  ctx.fill();
  ctx.strokeStyle = 'rgba(176, 198, 224, 0.55)';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  // Lip that meets the critical line.
  const lip = ctx.createLinearGradient(0, 0, 0, 8);
  lip.addColorStop(0, 'rgba(232, 244, 255, 0.95)');
  lip.addColorStop(1, 'rgba(232, 244, 255, 0)');
  ctx.fillStyle = lip;
  ctx.fillRect(14, 0, W - 28, 8);

  // Brushed grooves.
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = 0.05;
  ctx.fillStyle = '#FFFFFF';
  for (let y = 14; y < H - 12; y += 3) ctx.fillRect(12, y, W - 24, 1);
  ctx.restore();

  // Side fins in the laser colours.
  fin(ctx, 0, 18, 1, s.left);
  fin(ctx, W, 18, -1, s.right);

  // Inner well behind the buttons.
  ctx.fillStyle = 'rgba(4, 6, 12, 0.72)';
  ctx.beginPath();
  ctx.roundRect(lane * 0.95, lane * 0.28, lane * 4.1, lane * 1.55, 4);
  ctx.fill();
  ctx.strokeStyle = 'rgba(120, 146, 176, 0.28)';
  ctx.stroke();

  const knobR = lane * 0.48;
  const knobY = lane * 0.92;
  drawKnob(ctx, lane * 0.5, knobY, knobR, s.left, s.cursor[0], s.active[0], s.hit[0], 'L');
  drawKnob(ctx, W - lane * 0.5, knobY, knobR, s.right, s.cursor[1], s.active[1], s.hit[1], 'R');

  const btW = lane * 0.7;
  const btH = lane * 0.56;
  const btY = lane * 0.38;
  for (let i = 0; i < 4; i++) {
    const cx = lane * (i + 1.5);
    drawKey(ctx, cx - btW / 2, btY, btW, btH, s.bt[i], 'bt');
  }

  const fxW = lane * 1.5;
  const fxH = lane * 0.36;
  const fxY = btY + btH + lane * 0.1;
  drawKey(ctx, lane * 1.2, fxY, fxW, fxH, s.fx[0], 'fx');
  drawKey(ctx, W - lane * 1.2 - fxW, fxY, fxW, fxH, s.fx[1], 'fx');

  // START diamond, centered on the lip.
  ctx.save();
  ctx.translate(W / 2, 15);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#0e1624';
  ctx.strokeStyle = 'rgba(190, 220, 255, 0.8)';
  ctx.lineWidth = 1.2;
  ctx.fillRect(-5, -5, 10, 10);
  ctx.strokeRect(-5, -5, 10, 10);
  ctx.restore();

  // Corner fasteners.
  ctx.fillStyle = 'rgba(180, 198, 216, 0.35)';
  for (const [x, y] of [[16, 16], [W - 16, 16], [18, H - 16], [W - 18, H - 16]] as const) {
    ctx.beginPath();
    ctx.arc(x, y, 1.6, 0, Math.PI * 2);
    ctx.fill();
  }
}

function roundedPlate(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.lineTo(x + w, y + r);
  ctx.lineTo(x + w - 4, y + h - r);
  ctx.quadraticCurveTo(x + w - 8, y + h, x + w - r - 10, y + h);
  ctx.lineTo(x + r + 10, y + h);
  ctx.quadraticCurveTo(x + 8, y + h, x + 4, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.closePath();
}

function fin(ctx: CanvasRenderingContext2D, edge: number, y: number, dir: number, color: string) {
  ctx.beginPath();
  ctx.moveTo(edge - dir * 8, y);
  ctx.lineTo(edge - dir * 22, y + 10);
  ctx.lineTo(edge - dir * 18, y + 28);
  ctx.lineTo(edge - dir * 6, y + 20);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.55;
  ctx.fill();
  ctx.globalAlpha = 1;
}

function drawKnob(
  ctx: CanvasRenderingContext2D,
  cx: number, cy: number, r: number,
  color: string, cursor: number, active: boolean, hit: boolean, label: string,
) {
  ctx.beginPath();
  ctx.arc(cx, cy, r + 5, 0, Math.PI * 2);
  ctx.fillStyle = '#05070d';
  ctx.fill();
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = active ? color : 'rgba(90, 110, 140, 0.7)';
  ctx.stroke();

  // Tick ring along the upper 240°.
  const a0 = Math.PI * 0.72;
  const sweep = Math.PI * 1.55;
  for (let i = 0; i < 21; i++) {
    const a = a0 + (i / 20) * sweep;
    const inner = r - 1;
    const outer = r + 3.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
    ctx.strokeStyle = i % 5 === 0 ? 'rgba(220,230,245,0.8)' : 'rgba(160,176,200,0.4)';
    ctx.lineWidth = i % 5 === 0 ? 1.4 : 0.8;
    ctx.stroke();
  }

  // Cursor arc. 0 is full CCW, 1 is full CW, 0.5 points up.
  const ang = a0 + Math.max(0, Math.min(1, cursor)) * sweep;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 1.5, a0, ang, false);
  ctx.strokeStyle = color;
  ctx.globalAlpha = hit ? 1 : active ? 0.9 : 0.4;
  ctx.lineWidth = hit ? 3.2 : 2.2;
  ctx.stroke();
  ctx.globalAlpha = 1;

  const disc = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.3, r * 0.1, cx, cy, r - 6);
  disc.addColorStop(0, hit ? '#f4f7fb' : '#2c384c');
  disc.addColorStop(0.55, '#141b28');
  disc.addColorStop(1, '#080c14');
  ctx.beginPath();
  ctx.arc(cx, cy, r - 7, 0, Math.PI * 2);
  ctx.fillStyle = disc;
  ctx.fill();
  if (active) {
    ctx.strokeStyle = color;
    ctx.globalAlpha = hit ? 0.9 : 0.45;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Needle.
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(ang);
  ctx.fillStyle = hit ? '#FFFFFF' : color;
  ctx.fillRect(r * 0.15, -1.4, r * 0.62, 2.8);
  ctx.restore();

  ctx.beginPath();
  ctx.arc(cx, cy, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = active ? color : '#1a2230';
  ctx.fill();

  ctx.font = '700 8px "Arial Narrow", "Helvetica Neue", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.85;
  ctx.fillText(label, cx, cy + r + 12);
  ctx.globalAlpha = 1;
}

function drawKey(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, w: number, h: number,
  on: boolean, kind: 'bt' | 'fx',
) {
  ctx.fillStyle = '#04060c';
  ctx.beginPath();
  ctx.roundRect(x - 2, y - 2, w + 4, h + 4, 3);
  ctx.fill();

  const g = ctx.createLinearGradient(x, y, x, y + h);
  if (kind === 'bt') {
    if (on) {
      g.addColorStop(0, '#FFFFFF');
      g.addColorStop(0.45, '#D5E6FF');
      g.addColorStop(1, '#6E8CB8');
    } else {
      g.addColorStop(0, '#242c3c');
      g.addColorStop(1, '#10151f');
    }
  } else if (on) {
    g.addColorStop(0, '#FFE6B0');
    g.addColorStop(0.5, '#FF8C16');
    g.addColorStop(1, '#A34100');
  } else {
    g.addColorStop(0, '#3a2414');
    g.addColorStop(1, '#140c08');
  }
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 2);
  ctx.fill();

  ctx.fillStyle = on ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.16)';
  ctx.fillRect(x + 2, y + 1.5, w - 4, 2);

  if (on && kind === 'fx') {
    ctx.strokeStyle = 'rgba(255, 186, 80, 0.9)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}

export default EgConsole;
