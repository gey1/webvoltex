// Procedural EXCEED GEAR highway marks. Original drawing — no cabinet textures.
// Geometry (chip width, hold inset, laser polygons, slam joins) stays in
// GameCanvas. This file only paints.

export function drawEgCritLine(
  ctx: CanvasRenderingContext2D,
  x: number,
  w: number,
  y: number,
  timeMs: number,
  left = '#3ecbff',
  right = '#ff3d8a',
): void {
  // The Pulse Laser frames show a thick metal bar across the lanes, with a
  // bright core and a coloured orb at each end. The physical cabinet sits
  // below the monitor; this bar is the in-game line the lasers meet.
  const barH = 11;
  const top = y - barH / 2;
  const metal = ctx.createLinearGradient(0, top, 0, top + barH);
  metal.addColorStop(0, '#f4f8fc');
  metal.addColorStop(0.42, '#9aabbd');
  metal.addColorStop(0.58, '#d5e0ea');
  metal.addColorStop(1, '#6d7c8c');
  ctx.fillStyle = metal;
  ctx.fillRect(x - 6, top, w + 12, barH);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x - 6, y - 1.2, w + 12, 2.4);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const phase = (timeMs / 420) % 1;
  const cx = x + phase * w;
  const sheen = ctx.createLinearGradient(cx - 70, y, cx + 70, y);
  sheen.addColorStop(0, 'rgba(255,255,255,0)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0.85)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(x - 6, top, w + 12, barH);
  ctx.restore();

  for (const [side, color] of [[-1, left], [1, right]] as const) {
    const ex = side < 0 ? x - 6 : x + w + 6;
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = 14;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(ex, y, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(ex, y, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export function drawEgBtChip(ctx: CanvasRenderingContext2D, x: number, y: number, w: number): void {
  const h = 14;
  const top = y - h / 2;
  const g = ctx.createLinearGradient(x, top, x, top + h);
  g.addColorStop(0, '#FFFFFF');
  g.addColorStop(0.42, '#E4EEFF');
  g.addColorStop(1, '#7E9BC4');
  ctx.fillStyle = g;
  ctx.fillRect(x, top, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.fillRect(x, top, w, 3);
  ctx.strokeStyle = 'rgba(232, 242, 255, 0.85)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, top + 0.5, w - 1, h - 1);
}

export function drawEgFxChip(ctx: CanvasRenderingContext2D, x: number, y: number, w: number): void {
  const h = 18;
  const top = y - h / 2;
  ctx.fillStyle = 'rgba(255, 120, 20, 0.28)';
  ctx.fillRect(x - 2, top - 3, w + 4, h + 6);
  const g = ctx.createLinearGradient(x, top, x, top + h);
  g.addColorStop(0, '#FFF0C4');
  g.addColorStop(0.38, '#FF9A1A');
  g.addColorStop(1, '#C24C00');
  ctx.fillStyle = g;
  ctx.fillRect(x, top, w, h);
  ctx.fillStyle = 'rgba(255, 244, 214, 0.95)';
  ctx.fillRect(x, top, w, 3);
}

export function drawEgBtHold(
  ctx: CanvasRenderingContext2D,
  x: number,
  yTop: number,
  yBot: number,
  w: number,
  held: boolean,
): void {
  const inset = w * 0.12;
  const bx = x + inset;
  const bw = w - inset * 2;
  const h = yBot - yTop;
  ctx.fillStyle = held ? 'rgba(214, 232, 255, 0.82)' : 'rgba(170, 200, 232, 0.58)';
  ctx.fillRect(bx, yTop, bw, h);
  ctx.fillStyle = held ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.38)';
  ctx.fillRect(bx, yTop, bw, Math.min(5, h));
  ctx.strokeStyle = held ? 'rgba(240, 248, 255, 0.95)' : 'rgba(196, 220, 244, 0.8)';
  ctx.lineWidth = 1.25;
  ctx.strokeRect(bx + 0.5, yTop + 0.5, bw - 1, Math.max(0, h - 1));
}

export function drawEgFxHold(
  ctx: CanvasRenderingContext2D,
  x: number,
  yTop: number,
  yBot: number,
  w: number,
  held: boolean,
): void {
  const h = yBot - yTop;
  const g = ctx.createLinearGradient(x, 0, x + w, 0);
  if (held) {
    g.addColorStop(0, 'rgba(255, 138, 28, 0.55)');
    g.addColorStop(0.5, 'rgba(255, 186, 74, 0.78)');
    g.addColorStop(1, 'rgba(255, 138, 28, 0.55)');
  } else {
    g.addColorStop(0, 'rgba(255, 110, 16, 0.42)');
    g.addColorStop(0.5, 'rgba(255, 154, 40, 0.62)');
    g.addColorStop(1, 'rgba(255, 110, 16, 0.42)');
  }
  ctx.fillStyle = g;
  ctx.fillRect(x, yTop, w, h);
  ctx.fillStyle = held ? 'rgba(255, 228, 170, 0.9)' : 'rgba(255, 176, 64, 0.85)';
  ctx.fillRect(x, yTop, w, Math.min(5, h));
  ctx.strokeStyle = held ? 'rgba(255, 214, 140, 0.95)' : 'rgba(255, 150, 48, 0.8)';
  ctx.lineWidth = held ? 2 : 1.5;
  ctx.strokeRect(x + 0.5, yTop + 0.5, w - 1, Math.max(0, h - 1));
}

