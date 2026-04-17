// Lightweight particle system for note-hit visual feedback.
// Spawns burst at the judgement line per chip/long judgement.
// USC-style: S-CRITICAL = white core + rainbow sparks, CRITICAL = gold burst,
// NEAR = small colored burst (early=blue, late=red), ERROR = no particles (text only).

import { Judgment } from './gameEngine';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;     // remaining seconds
  maxLife: number;
  size: number;
  color: string;    // CSS color string
  glow: string;
}

interface FloatText {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

const TWO_PI = Math.PI * 2;
const RAINBOW_HUES = [0, 30, 60, 120, 180, 210, 270, 320];

export class HitEffects {
  private particles: Particle[] = [];
  private texts: FloatText[] = [];

  spawn(x: number, y: number, judgment: Judgment, timeDiff: number = 0): void {
    // Floating text label for ALL judgments (including ERROR)
    const textColor =
      judgment === 'S-CRITICAL' ? '#FFFFFF' :
      judgment === 'CRITICAL' ? '#FFD700' :
      judgment === 'NEAR' ? (timeDiff < 0 ? '#66CCFF' : '#FF6688') :
      '#FF3333';
    this.texts.push({
      x, y: y - 20, text: judgment,
      color: textColor,
      life: 0.45, maxLife: 0.45,
    });

    if (judgment === 'ERROR') return;

    if (judgment === 'S-CRITICAL') {
      // White core burst (8 fast central sparks)
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TWO_PI + Math.random() * 0.3;
        const speed = 220 + Math.random() * 140;
        this.particles.push({
          x, y,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed - 60,
          life: 0.55, maxLife: 0.55,
          size: 3 + Math.random() * 2,
          color: '#FFFFFF',
          glow: '#FFFFFF',
        });
      }
      // Rainbow sparks fanning out (16, thinner, faster)
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * TWO_PI;
        const speed = 320 + Math.random() * 200;
        const hue = RAINBOW_HUES[i % RAINBOW_HUES.length];
        const color = `hsl(${hue}, 100%, 60%)`;
        this.particles.push({
          x, y,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed - 40,
          life: 0.7, maxLife: 0.7,
          size: 2 + Math.random() * 1.5,
          color,
          glow: color,
        });
      }
    } else if (judgment === 'CRITICAL') {
      // Gold burst
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * TWO_PI + Math.random() * 0.4;
        const speed = 180 + Math.random() * 140;
        this.particles.push({
          x, y,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed - 50,
          life: 0.5, maxLife: 0.5,
          size: 2.5 + Math.random() * 2,
          color: '#FFD700',
          glow: '#FFAA00',
        });
      }
    } else if (judgment === 'NEAR') {
      // Small colored burst — blue for early, pink/red for late
      const color = timeDiff < 0 ? '#66CCFF' : '#FF6688';
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TWO_PI + Math.random() * 0.5;
        const speed = 130 + Math.random() * 100;
        this.particles.push({
          x, y,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed - 30,
          life: 0.4, maxLife: 0.4,
          size: 2 + Math.random() * 1.5,
          color,
          glow: color,
        });
      }
    }
  }

  update(dt: number): void {
    const GRAVITY = 380;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += GRAVITY * dt;
      // air drag
      p.vx *= Math.pow(0.55, dt);
    }
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.life -= dt;
      if (t.life <= 0) { this.texts.splice(i, 1); continue; }
      // Float upward
      t.y -= 60 * dt;
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const p of this.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      ctx.shadowColor = p.glow;
      ctx.shadowBlur = 10;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, TWO_PI);
      ctx.fill();
    }
    ctx.restore();

    ctx.save();
    for (const t of this.texts) {
      const lifeFrac = t.life / t.maxLife;
      const alpha = Math.min(1, lifeFrac * 1.6);
      ctx.globalAlpha = alpha;
      ctx.font = 'bold 22px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.shadowColor = t.color;
      ctx.shadowBlur = 12;
      ctx.fillStyle = t.color;
      ctx.fillText(t.text, t.x, t.y);
    }
    ctx.restore();
  }

  reset(): void {
    this.particles.length = 0;
    this.texts.length = 0;
  }
}
