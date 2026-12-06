// Flat EXCEED GEAR HUD. Stays outside the track transform (AGENTS.md: the
// HUD must not inherit the camera). Original layout, not a screenshot trace.
import type { Chart } from '@/lib/kshParser';
import type { GameState } from '@/lib/gameEngine';
import { getGrade } from '@/lib/gameEngine';

const DIFF_COLOR: Record<string, string> = {
  NOV: '#7A5CFF',
  ADV: '#F0C230',
  EXH: '#FF2D4A',
  MXM: '#D8DEEA',
  INF: '#FF3BB5',
  GRV: '#FF7A18',
  HVN: '#5EFFF0',
  VVD: '#FF4AD0',
  XCD: '#FFE14A',
  ULT: '#FFFFFF',
};

const GAUGE_FILL: Record<string, [string, string]> = {
  EFFECTIVE: ['#7CFFD0', '#1EC8FF'],
  EXCESSIVE: ['#FF8844', '#FF2244'],
  'EXCESSIVE+ARS': ['#FFB060', '#FF5A18'],
  MAXXIVE: ['#FF7AD8', '#C40078'],
  'MAXXIVE+ARS': ['#E0A0FF', '#7A28C8'],
};

export interface EgHudInput {
  w: number;
  h: number;
  state: GameState;
  chart: Chart;
  bpm: number;
  speedLabel: string;
  speedValue: string;
  jacket: CanvasImageSource | null;
  now: number;
  judgmentAt: number;
  chainPosition: 'center' | 'upper' | 'upper+' | 'judge-line';
  laserActive: [boolean, boolean];
  nextLaserIn: [number | null, number | null];
}

const NUM = '"Arial Narrow", "Franklin Gothic Medium", "Helvetica Neue", sans-serif';

export function renderExceedGearHud(ctx: CanvasRenderingContext2D, hud: EgHudInput): void {
  const { w, h, state, chart } = hud;
  ctx.clearRect(0, 0, w, h);
  const lp = 18;
  const rp = w - 18;

  drawSongBlock(ctx, hud, lp);
  drawScoreBlock(ctx, hud, rp);
  drawGauge(ctx, hud, rp);
  drawChain(ctx, hud);
  drawJudgments(ctx, hud, lp);
  drawIncoming(ctx, hud);

  if (state.lastJudgment && hud.now - hud.judgmentAt < 420 && state.lastJudgment.judgment !== 'ERROR') {
    const age = (hud.now - hud.judgmentAt) / 420;
    const label = state.lastJudgment.judgment === 'S-CRITICAL' ? 'S-CRITICAL' : state.lastJudgment.judgment;
    ctx.save();
    ctx.globalAlpha = 1 - age * 0.35;
    ctx.font = `700 italic 18px ${NUM}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = label === 'NEAR' ? '#C8B4FF' : '#FFFFFF';
    ctx.fillText(label, w / 2, h * 0.72);
    ctx.restore();
  }

  const grade = getGrade(state.score);
  ctx.font = `700 italic 26px ${NUM}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = grade === 'S' ? '#FFE566' : grade.startsWith('A') ? '#FF9A3C' : '#C5D0DC';
  ctx.fillText(grade, rp, h - 28);
}

function drawSongBlock(ctx: CanvasRenderingContext2D, hud: EgHudInput, lp: number) {
  const diff = (hud.chart.meta.difficulty || 'NOV').toUpperCase();
  const color = DIFF_COLOR[diff] || '#9AA';
  ctx.fillStyle = color;
  ctx.fillRect(lp, 16, 46, 16);
  ctx.font = `700 11px ${NUM}`;
  ctx.fillStyle = diff === 'ADV' || diff === 'XCD' ? '#1A1200' : '#FFFFFF';
  ctx.textAlign = 'center';
  ctx.fillText(diff, lp + 23, 28);

  ctx.textAlign = 'left';
  ctx.font = `700 italic 28px ${NUM}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(String(hud.chart.meta.level ?? '?'), lp + 54, 34);

  const jacket = 58;
  const jy = 44;
  if (hud.jacket) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(lp, jy, jacket, jacket);
    ctx.clip();
    ctx.drawImage(hud.jacket, lp, jy, jacket, jacket);
    ctx.restore();
    ctx.strokeStyle = 'rgba(200, 214, 230, 0.45)';
    ctx.lineWidth = 1;
    ctx.strokeRect(lp + 0.5, jy + 0.5, jacket - 1, jacket - 1);
  }

  const tx = hud.jacket ? lp + jacket + 8 : lp;
  const title = hud.chart.meta.title || 'UNKNOWN';
  const artist = hud.chart.meta.artist || '';
  ctx.font = `700 13px ${NUM}`;
  ctx.fillStyle = '#F4F7FB';
  ctx.textAlign = 'left';
  ctx.fillText(trim(title, hud.jacket ? 18 : 26), tx, jy + 16);
  ctx.font = `400 12px ${NUM}`;
  ctx.fillStyle = '#8EA0B4';
  ctx.fillText(trim(artist, hud.jacket ? 22 : 30), tx, jy + 32);

  const statY = jy + (hud.jacket ? jacket + 18 : 52);
  stat(ctx, lp, statY, 'BPM', hud.bpm.toFixed(0), '#FFE566');
  stat(ctx, lp + 78, statY, hud.speedLabel, hud.speedValue, '#7FE7FF');
}

function stat(ctx: CanvasRenderingContext2D, x: number, y: number, label: string, value: string, color: string) {
  ctx.textAlign = 'left';
  ctx.font = `700 9px ${NUM}`;
  ctx.fillStyle = '#66788C';
  ctx.fillText(label, x, y);
  ctx.font = `700 italic 16px ${NUM}`;
  ctx.fillStyle = color;
  ctx.fillText(value, x, y + 16);
}

function drawScoreBlock(ctx: CanvasRenderingContext2D, hud: EgHudInput, rp: number) {
  ctx.textAlign = 'right';
  ctx.font = `700 10px ${NUM}`;
  ctx.fillStyle = '#7E90A4';
  ctx.fillText('SCORE', rp - 28, 18);
  ctx.font = `700 italic 32px ${NUM}`;
  ctx.fillStyle = '#FFFFFF';
  skewText(ctx, hud.state.score.toString().padStart(8, '0'), rp, 48, 'right');

  ctx.font = `700 10px ${NUM}`;
  ctx.fillStyle = '#7E90A4';
  ctx.fillText('EX', rp - 64, 66);
  ctx.font = `700 italic 16px ${NUM}`;
  ctx.fillStyle = '#FFE566';
  ctx.fillText(String(hud.state.exScore), rp, 66);

  ctx.font = `700 10px ${NUM}`;
  ctx.fillStyle = '#7E90A4';
  ctx.fillText('MAX', rp - 64, 84);
  ctx.font = `700 italic 16px ${NUM}`;
  ctx.fillStyle = '#7CFFD0';
  ctx.fillText(String(hud.state.maxCombo), rp, 84);
}

function drawGauge(ctx: CanvasRenderingContext2D, hud: EgHudInput, rp: number) {
  const gw = 12;
  const gx = rp - gw;
  const gy = 108;
  const gh = Math.max(180, Math.min(460, hud.h - 250));
  const [hi, lo] = GAUGE_FILL[hud.state.gaugeType] || GAUGE_FILL.EFFECTIVE;

  ctx.fillStyle = 'rgba(8, 12, 20, 0.88)';
  ctx.fillRect(gx - 4, gy - 4, gw + 8, gh + 8);
  ctx.strokeStyle = 'rgba(186, 204, 222, 0.45)';
  ctx.lineWidth = 1;
  ctx.strokeRect(gx - 4.5, gy - 4.5, gw + 9, gh + 9);

  for (let i = 0; i <= 10; i++) {
    const y = gy + gh - (i / 10) * gh;
    ctx.strokeStyle = i % 5 === 0 ? 'rgba(200,214,228,0.45)' : 'rgba(200,214,228,0.18)';
    ctx.beginPath();
    ctx.moveTo(gx - 7, y);
    ctx.lineTo(gx - 3, y);
    ctx.stroke();
  }

  const fillH = Math.max(0, Math.min(1, hud.state.gauge / 100)) * gh;
  const g = ctx.createLinearGradient(0, gy + gh, 0, gy);
  g.addColorStop(0, lo);
  g.addColorStop(1, hi);
  ctx.fillStyle = g;
  ctx.fillRect(gx, gy + gh - fillH, gw, fillH);

  if (hud.state.gaugeType === 'EFFECTIVE') {
    const clearY = gy + gh * 0.3;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(gx - 6, clearY);
    ctx.lineTo(gx + gw + 4, clearY);
    ctx.stroke();
  }

  ctx.textAlign = 'right';
  ctx.font = `700 italic 18px ${NUM}`;
  ctx.fillStyle = hi;
  ctx.fillText(`${Math.floor(hud.state.gauge)}%`, gx - 10, gy + 16);

  ctx.save();
  ctx.translate(gx + gw + 2, gy + gh);
  ctx.rotate(-Math.PI / 2);
  ctx.font = `700 9px ${NUM}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(180, 198, 214, 0.8)';
  const name = hud.state.arsFallback ? `ARS ${hud.state.gaugeType}` : `${hud.state.gaugeType} RATE`;
  ctx.fillText(name, 0, 10);
  ctx.restore();
}

function drawChain(ctx: CanvasRenderingContext2D, hud: EgHudInput) {
  if (hud.state.combo <= 1) return;
  const pos = hud.chainPosition || 'center';
  let cy = hud.h * 0.56;
  if (pos === 'upper') cy = hud.h * 0.36;
  else if (pos === 'upper+') cy = hud.h * 0.24;
  else if (pos === 'judge-line') cy = hud.h * 0.78;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = `700 13px ${NUM}`;
  ctx.fillStyle = '#d5deea';
  ctx.fillText('CHAIN', hud.w / 2, cy - 52);
  ctx.font = `700 italic 64px ${NUM}`;
  ctx.fillStyle = '#FFFFFF';
  ctx.shadowColor = 'rgba(255,255,255,0.35)';
  ctx.shadowBlur = 8;
  const digits = String(hud.state.combo).padStart(4, '0');
  skewText(ctx, digits, hud.w / 2, cy, 'center');
  ctx.restore();
}

function drawJudgments(ctx: CanvasRenderingContext2D, hud: EgHudInput, lp: number) {
  const rows: [string, string, number][] = [
    ['S-CRIT', '#FFF36A', hud.state.judgments['S-CRITICAL']],
    ['CRIT', '#FFD56A', hud.state.judgments.CRITICAL],
    ['NEAR', '#B9A6FF', hud.state.judgments.NEAR],
    ['ERROR', '#FF4458', hud.state.judgments.ERROR],
  ];
  const y0 = hud.h - 78;
  rows.forEach(([label, color, n], i) => {
    const y = y0 + i * 16;
    ctx.textAlign = 'left';
    ctx.font = `700 10px ${NUM}`;
    ctx.fillStyle = color;
    ctx.fillText(label, lp, y);
    ctx.textAlign = 'right';
    ctx.font = `700 italic 13px ${NUM}`;
    ctx.fillText(String(n), lp + 92, y);
  });
}

function drawIncoming(ctx: CanvasRenderingContext2D, hud: EgHudInput) {
  const windowMs = 1500;
  for (let side = 0; side < 2; side++) {
    if (hud.laserActive[side]) continue;
    const dt = hud.nextLaserIn[side];
    if (dt == null || dt < 0 || dt > windowMs) continue;
    const intensity = 1 - dt / windowMs;
    const flash = 0.65 + 0.35 * Math.sin(hud.now / 70);
    ctx.save();
    ctx.globalAlpha = Math.min(1, 0.4 + intensity * 0.6) * flash;
    ctx.fillStyle = side === 0 ? '#00E4FF' : '#FF2D8A';
    const cy = hud.h * 0.5;
    const len = 36;
    const hh = 18;
    if (side === 0) {
      ctx.beginPath();
      ctx.moveTo(8, cy);
      ctx.lineTo(8 + len, cy - hh);
      ctx.lineTo(8 + len - 12, cy);
      ctx.lineTo(8 + len, cy + hh);
      ctx.closePath();
    } else {
      const x = hud.w - 8;
      ctx.beginPath();
      ctx.moveTo(x, cy);
      ctx.lineTo(x - len, cy - hh);
      ctx.lineTo(x - len + 12, cy);
      ctx.lineTo(x - len, cy + hh);
      ctx.closePath();
    }
    ctx.fill();
    ctx.restore();
  }
}

function skewText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  align: 'left' | 'right' | 'center',
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.transform(1, 0, -0.16, 1, 0, 0);
  ctx.textAlign = align;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function trim(text: string, max: number): string {
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}
