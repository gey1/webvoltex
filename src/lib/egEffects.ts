// Exceed Gear laser and hit marks. Timings are the USC ones documented in
// docs/eg-effects.md. Drawing is procedural; no cabinet sprites.

export type LaserPhase = 'upcoming' | 'held' | 'miss';
export type JudgmentName = 'S-CRITICAL' | 'CRITICAL' | 'NEAR' | 'ERROR' | string;

export interface EgPart {
  kind: 'beam' | 'ring' | 'spark' | 'cross' | 'slam' | 'label';
  text?: string;
  x: number;
  y: number;
  born: number;
  // beam
  w?: number;
  h?: number;
  hold?: number;
  fade?: number;
  alphaScale?: number;
  // ring
  dur?: number;
  r0?: number;
  r1?: number;
  // spark
  vx?: number;
  vy?: number;
  life?: number;
  size?: number;
  drag?: number;
  // shared
  color: string;
  lane?: number;
}

export interface EgFx {
  parts: EgPart[];
  seenMiss: Set<number>;
  slamKeys: Set<string>;
  /** performance.now() when each laser side was last active. */
  lastLaserMs: [number, number];
  lastTick: number;
}

export function createEgFx(): EgFx {
  return {
    parts: [],
    seenMiss: new Set(),
    slamKeys: new Set(),
    lastLaserMs: [0, 0],
    lastTick: 0,
  };
}

const BT_HOLD = (4 / 60) * 1000;
const BT_FADE = (4 / 60) * 1000;
const FX_HOLD = (3 / 60) * 1000;
const FX_FADE = (3 / 60) * 1000;

/** Remaining-life ratio, 1 at birth and 0 at the end. USC TimedEffect::GetRate. */
export function lifeRate(ageMs: number, durationMs: number): number {
  if (durationMs <= 0) return 0;
  return Math.max(0, 1 - ageMs / durationMs);
}

/** Lane-beam alpha. Full for `hold` ms, then linear to 0 over `fade` ms. */
export function beamAlpha(ageMs: number, hold: number, fade: number): number {
  if (ageMs < 0) return 0;
  if (ageMs < hold) return 1;
  if (ageMs < hold + fade) return 1 - (ageMs - hold) / fade;
  return 0;
}

/**
 * Rating-mark scale. USC: size = 1 + 0.4 t (2-t), t = remaining life.
 * Starts at 1.4 and shrinks to 1.
 */
export function ratingScale(ageMs: number, durationMs: number): number {
  const t = lifeRate(ageMs, durationMs);
  return 1 + 0.4 * t * (2 - t);
}

/** Brightness wobble on a critical mark. USC: cos(t*12)*0.5+1. */
export function ratingBrightness(ageMs: number, durationMs: number): number {
  const t = lifeRate(ageMs, durationMs);
  return Math.cos(t * 12) * 0.5 + 1;
}

/** Miss flicker. USC shader comment: 20Hz, hitState 0. */
export function missFlickerOn(nowMs: number): boolean {
  return Math.floor(nowMs / 25) % 2 === 0;
}

/**
 * Body alpha.
 * Held: USC objectGlow triangle, 0.5–1 every 100ms.
 * Upcoming: objectGlow 0.6.
 * Miss: objectGlow 0.4, strobed at 20Hz.
 */
export function egLaserBodyAlpha(phase: LaserPhase, nowMs: number): number {
  if (phase === 'upcoming') return 0.55;
  if (phase === 'held') {
    const tri = Math.abs(((nowMs % 100) / 50) - 1);
    const glow = tri * 0.5 + 0.5;
    // Pulse Laser frames: a held laser is nearly solid, with a white core.
    return 0.78 + glow * 0.2;
  }
  return missFlickerOn(nowMs) ? 0.4 : 0.14;
}

/** Cursor opacity after the laser goes inactive. Full 0.5s, fade over the next 0.5s. */
export function cursorAlpha(msSinceLaser: number, active: boolean, hit: boolean, nowMs: number): number {
  if (active && hit) return 1;
  if (active && !hit) return missFlickerOn(nowMs) ? 0.6 : 0.22;
  const t = msSinceLaser / 1000;
  return 1 - Math.min(1, Math.max(0, t / 0.5 - 1));
}

export function laserPhase(nowChartMs: number, start: number, end: number, hit: boolean): LaserPhase {
  if (nowChartMs < start - 5) return 'upcoming';
  if (nowChartMs <= end + 40 && hit) return 'held';
  return 'miss';
}

function push(fx: EgFx, part: EgPart) {
  fx.parts.push(part);
  if (fx.parts.length > 240) fx.parts.splice(0, fx.parts.length - 240);
}

export function egSpawnJudgment(
  fx: EgFx,
  lane: number,
  judgment: JudgmentName,
  x: number,
  y: number,
  w: number,
  now: number,
): void {
  const fxLane = lane >= 4;
  const hold = fxLane ? FX_HOLD : BT_HOLD;
  const fade = fxLane ? FX_FADE : BT_FADE;
  const beamH = fxLane ? 220 : 150;
  const cx = x + w / 2;
  const word = judgment === 'S-CRITICAL' || judgment === 'CRITICAL'
    ? 'CRITICAL'
    : judgment === 'NEAR' ? 'NEAR' : judgment;

  if (judgment === 'ERROR') {
    push(fx, { kind: 'label', x: cx, y: y - 22, born: now, dur: 400, color: '#ff4458', text: 'ERROR' });
    return;
  }

  const isNear = judgment === 'NEAR';
  const isS = judgment === 'S-CRITICAL';
  const color = isNear ? '#9ec4ff' : isS ? '#FFFFFF' : fxLane ? '#FFB45A' : '#FFF4C8';
  const beamColor = fxLane ? '#FF8A1A' : '#F4F8FF';
  const alphaScale = fxLane ? 0.78 : 0.88;
  const dur = isNear ? 200 : 300;
  const startScale = isNear ? 1.15 : isS ? 1.7 : 1.4;
  push(fx, {
    kind: 'label', x: cx, y: y - 28, born: now, dur, color: isNear ? '#d7e4ff' : '#ffffff',
    text: word,
  });

  if (!isNear) {
    push(fx, {
      kind: 'beam', x, y, w, h: beamH, born: now, hold, fade,
      alphaScale, color: beamColor,
    });
  } else {
    push(fx, {
      kind: 'beam', x, y, w, h: beamH * 0.45, born: now, hold: 0, fade: 120,
      alphaScale: 0.45, color: '#C9B6FF',
    });
  }

  push(fx, {
    kind: 'ring', x: cx, y, born: now, dur, r0: w * 0.25 * startScale, r1: w * 0.55,
    color,
  });
  if (isS) {
    push(fx, {
      kind: 'ring', x: cx, y, born: now + 40, dur, r0: w * 0.2 * startScale, r1: w * 0.7,
      color: '#FFFFFF',
    });
  }

  // USC CreateHitEmitter: one-shot, ~0.15s of spawning, life 0.35–0.4s, cone up the lane.
  const sparks = isNear ? 6 : isS ? 16 : 11;
  for (let i = 0; i < sparks; i++) {
    const ang = -Math.PI / 2 + (Math.random() - 0.5) * (isNear ? 0.8 : 1.4);
    const speed = 80 + Math.random() * (isNear ? 80 : 160);
    push(fx, {
      kind: 'spark', x: cx, y, born: now,
      vx: Math.cos(ang) * speed,
      vy: Math.sin(ang) * speed,
      life: isNear ? 0.16 : 0.35 + Math.random() * 0.05,
      size: isNear ? 2.2 : 3 + Math.random() * 2,
      drag: 6,
      color,
    });
  }
}

export function egSpawnSlam(
  fx: EgFx,
  x: number,
  y: number,
  halfSpan: number,
  color: string,
  dir: number,
  now: number,
): void {
  push(fx, {
    kind: 'slam', x, y, w: halfSpan * 2, h: 18, born: now, dur: 50, color: '#FFFFFF',
  });
  const n = 18;
  for (let i = 0; i < n; i++) {
    const along = (Math.random() - 0.5) * halfSpan * 2;
    const speed = 90 + Math.random() * 220;
    push(fx, {
      kind: 'spark',
      x: x + along,
      y,
      born: now,
      vx: dir * speed * (0.35 + Math.random() * 0.4),
      vy: -40 - Math.random() * 80,
      life: 0.22 + Math.random() * 0.08,
      size: 2.5 + Math.random() * 2.5,
      drag: 0.2,
      color,
    });
  }
}

export interface LaserSpark {
  hit: boolean;
  x: number;
  y: number;
  color: string;
}

/** Continuous emitters: laser trail while held, hold sparks while a long is held. */
export function egTick(
  fx: EgFx,
  now: number,
  lasers: LaserSpark[],
  holds: { lane: number; x: number; y: number; w: number }[],
): void {
  const dt = fx.lastTick ? Math.min(0.05, (now - fx.lastTick) / 1000) : 1 / 60;
  fx.lastTick = now;

  for (const laser of lasers) {
    if (!laser.hit) continue;
    // ~220/s, under USC's 250–300, so a long laser stays cheap.
    const count = Math.max(1, Math.round(dt * 220));
    for (let i = 0; i < count; i++) {
      push(fx, {
        kind: 'spark',
        x: laser.x + (Math.random() - 0.5) * 10,
        y: laser.y,
        born: now,
        vx: (Math.random() - 0.5) * 30,
        vy: -140 - Math.random() * 80,
        life: 0.17 + Math.random() * 0.03,
        size: 2 + Math.random() * 1.5,
        drag: 0,
        color: laser.color,
      });
    }
  }

  for (const hold of holds) {
    const count = Math.max(1, Math.round(dt * 70));
    const fxLane = hold.lane >= 4;
    for (let i = 0; i < count; i++) {
      push(fx, {
        kind: 'spark',
        x: hold.x + hold.w / 2 + (Math.random() - 0.5) * hold.w * 0.8,
        y: hold.y,
        born: now,
        vx: (Math.random() - 0.5) * 16,
        vy: -20 - Math.random() * 30,
        life: 0.1 + Math.random() * 0.05,
        size: 2 + Math.random() * 1.2,
        drag: 0,
        color: fxLane ? '#FF9A2E' : '#E8F2FF',
      });
    }
  }

  const alive: EgPart[] = [];
  for (const p of fx.parts) {
    if (p.kind === 'spark') {
      const age = (now - p.born) / 1000;
      if (age < (p.life || 0)) alive.push(p);
    } else if (p.kind === 'beam') {
      if (beamAlpha(now - p.born, p.hold || 0, p.fade || 0) > 0) alive.push(p);
    } else if (p.kind === 'ring' || p.kind === 'cross' || p.kind === 'slam' || p.kind === 'label') {
      if (now - p.born < (p.dur || 0)) alive.push(p);
    }
  }
  fx.parts = alive;

  // Integrate sparks after culling so brand-new ones still get one step.
  for (const p of fx.parts) {
    if (p.kind !== 'spark') continue;
    const drag = p.drag || 0;
    const damp = Math.exp(-drag * dt);
    p.vx = (p.vx || 0) * damp;
    p.vy = (p.vy || 0) * damp;
    p.x += (p.vx || 0) * dt;
    p.y += (p.vy || 0) * dt;
  }
}

/** Dim beam that stays in a lane for as long as the long note is held. */
export function egDrawHoldBeams(
  ctx: CanvasRenderingContext2D,
  holds: { lane: number; x: number; y: number; w: number }[],
): void {
  for (const hold of holds) {
    const fxLane = hold.lane >= 4;
    const h = fxLane ? 52 : 96;
    const g = ctx.createLinearGradient(0, hold.y - h, 0, hold.y);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(1, fxLane ? '#FF8A1A' : '#F2F7FF');
    ctx.save();
    ctx.globalAlpha = fxLane ? 0.45 : 0.38;
    ctx.fillStyle = g;
    ctx.fillRect(hold.x, hold.y - h, hold.w, h);
    ctx.globalAlpha = 0.9;
    ctx.shadowColor = fxLane ? '#ffb45a' : '#fff6c2';
    ctx.shadowBlur = 12;
    ctx.fillStyle = fxLane ? '#ffe08a' : '#fff6c8';
    ctx.beginPath();
    ctx.arc(hold.x + hold.w / 2, hold.y, fxLane ? 13 : 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

export function egDraw(ctx: CanvasRenderingContext2D, fx: EgFx, now: number): void {
  for (const p of fx.parts) {
    const age = now - p.born;
    if (p.kind === 'beam') {
      const a = beamAlpha(age, p.hold || 0, p.fade || 0) * (p.alphaScale || 1);
      if (a <= 0) continue;
      const h = p.h || 80;
      const g = ctx.createLinearGradient(0, p.y - h, 0, p.y);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.55, p.color);
      g.addColorStop(1, '#FFFFFF');
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = g;
      ctx.fillRect(p.x, p.y - h, p.w || 40, h);
      ctx.restore();
    } else if (p.kind === 'ring') {
      const dur = p.dur || 300;
      if (age < 0 || age > dur) continue;
      const rate = lifeRate(age, dur);
      const grow = 1 - rate; // 0 at start, 1 at end
      const shrinkR = (p.r0 || 20) * ratingScale(Math.max(0, age), dur) / 1.4;
      const expandR = (p.r0 || 20) + ((p.r1 || 40) - (p.r0 || 20)) * (1 - (1 - grow) * (1 - grow));
      const bright = ratingBrightness(Math.max(0, age), dur);
      ctx.save();
      const glowR = Math.max(8, expandR * 1.35);
      const rg = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, glowR);
      rg.addColorStop(0, '#ffffff');
      rg.addColorStop(0.28, p.color);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = Math.min(1, rate * 0.95);
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(p.x, p.y, glowR, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * rate + 0.8;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(4, expandR * 0.72), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = Math.min(1, rate * bright * 0.55);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1.5, shrinkR * 0.45), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (p.kind === 'spark') {
      const life = p.life || 0.2;
      const t = age / 1000 / life;
      if (t < 0 || t > 1) continue;
      ctx.save();
      ctx.globalAlpha = 1 - t;
      ctx.fillStyle = p.color;
      const s = (p.size || 2) * (1.4 - 0.6 * t);
      ctx.fillRect(p.x - s / 2, p.y - s / 2, s, s);
      ctx.restore();
    } else if (p.kind === 'label' && p.text) {
      const dur = p.dur || 300;
      const rate = lifeRate(age, dur);
      if (rate <= 0) continue;
      ctx.save();
      ctx.globalAlpha = Math.min(1, rate + 0.25);
      ctx.font = '700 16px "Arial Narrow", "Helvetica Neue", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
      ctx.restore();
    } else if (p.kind === 'cross') {
      const dur = p.dur || 400;
      const rate = lifeRate(age, dur);
      if (rate <= 0) continue;
      // floor(rate*6) % 2 === 1 means the early half of each sixth is off? 
      // USC: on = floor(GetRate()*6) % 2; draw when on == 1.
      const on = Math.floor(rate * 6) % 2 === 1;
      if (!on) continue;
      ctx.save();
      ctx.globalAlpha = rate;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2.5;
      const s = 14;
      ctx.beginPath();
      ctx.moveTo(p.x - s, p.y - s);
      ctx.lineTo(p.x + s, p.y + s);
      ctx.moveTo(p.x + s, p.y - s);
      ctx.lineTo(p.x - s, p.y + s);
      ctx.stroke();
      ctx.restore();
    } else if (p.kind === 'slam') {
      const dur = p.dur || 50;
      const rate = lifeRate(age, dur);
      if (rate <= 0) continue;
      ctx.save();
      ctx.globalAlpha = rate;
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - (p.w || 20) / 2, p.y - (p.h || 10) / 2, p.w || 20, p.h || 10);
      ctx.restore();
    }
  }
}

export function egNoteMisses(
  fx: EgFx,
  misses: { index: number; lane: number }[],
  xOf: (lane: number) => number,
  wOf: (lane: number) => number,
  judgeY: number,
  now: number,
): void {
  for (const miss of misses) {
    if (fx.seenMiss.has(miss.index)) continue;
    fx.seenMiss.add(miss.index);
    egSpawnJudgment(fx, miss.lane, 'ERROR', xOf(miss.lane), judgeY, wOf(miss.lane), now);
  }
}
