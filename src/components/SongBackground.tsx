import React, { useEffect, useRef } from 'react';

export type BgTheme = 'forest' | 'tunnel' | 'sea' | 'stadium';

const KNOWN_THEMES: BgTheme[] = ['forest', 'tunnel', 'sea', 'stadium'];

/**
 * Pick a theme from a KSH `bg` field; if it doesn't match a known theme,
 * pick deterministically from `seed` (e.g. chart title) so the same chart
 * always gets the same background across plays.
 */
export function pickTheme(bgField: string | undefined, seed: string): BgTheme {
  if (bgField) {
    const lower = bgField.toLowerCase();
    for (const t of KNOWN_THEMES) {
      if (lower.includes(t)) return t;
    }
    // Common KSH bg names → themes
    if (/wave|ocean|water/.test(lower)) return 'sea';
    if (/tree|jungle|leaf/.test(lower)) return 'forest';
    if (/tube|cyber|neon|grid/.test(lower)) return 'tunnel';
    if (/arena|crowd|stage/.test(lower)) return 'stadium';
  }
  // Deterministic random by string hash
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) | 0;
  return KNOWN_THEMES[Math.abs(h) % KNOWN_THEMES.length];
}

interface Props {
  theme: BgTheme;
  /** Function returning current speed factor (e.g. bpm/120) for particle motion. */
  getSpeed: () => number;
  /** Whether the game is paused (freezes animation). */
  paused?: boolean;
}

interface Particle {
  x: number; y: number;
  z: number; // depth, used for size/speed
  baseSpeed: number;
  hue?: number;
}

const SongBackground: React.FC<Props> = ({ theme, getSpeed, paused }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const particlesRef = useRef<Particle[]>([]);
  const rafRef = useRef<number>(0);
  const lastTRef = useRef<number>(0);
  const sizeRef = useRef({ w: 800, h: 600 });

  // Resize
  useEffect(() => {
    const onResize = () => {
      const c = canvasRef.current;
      if (!c) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      c.width = w;
      c.height = h;
      sizeRef.current = { w, h };
    };
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Init particles per theme
  useEffect(() => {
    const count = theme === 'tunnel' ? 200 : theme === 'sea' ? 80 : 120;
    const ps: Particle[] = [];
    const { w, h } = sizeRef.current;
    for (let i = 0; i < count; i++) {
      ps.push({
        x: Math.random() * w,
        y: Math.random() * h,
        z: Math.random() * 0.95 + 0.05,
        baseSpeed: 30 + Math.random() * 100,
        hue: Math.random() * 360,
      });
    }
    particlesRef.current = ps;
  }, [theme]);

  // Animation loop
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const loop = (t: number) => {
      const dt = lastTRef.current ? Math.min((t - lastTRef.current) / 1000, 0.1) : 1 / 60;
      lastTRef.current = t;
      const { w, h } = sizeRef.current;
      const speed = paused ? 0 : Math.max(0.3, Math.min(3, getSpeed()));

      // Clear with theme background
      drawBackdrop(ctx, theme, w, h, t);
      drawParticles(ctx, particlesRef.current, theme, w, h, dt, speed);

      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafRef.current);
  }, [theme, getSpeed, paused]);

  return (
    <canvas
      ref={canvasRef}
      style={{
        position: 'fixed',
        inset: 0,
        width: '100%',
        height: '100%',
        zIndex: 0,
        pointerEvents: 'none',
      }}
    />
  );
};

function drawBackdrop(ctx: CanvasRenderingContext2D, theme: BgTheme, w: number, h: number, t: number) {
  switch (theme) {
    case 'forest': {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#0a1f0e');
      g.addColorStop(0.5, '#0e2a16');
      g.addColorStop(1, '#04100a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // distant tree silhouettes
      ctx.fillStyle = 'rgba(2, 14, 8, 0.85)';
      const baseY = h * 0.7;
      for (let x = 0; x <= w; x += 60) {
        const tH = 80 + ((x * 13) % 80);
        ctx.beginPath();
        ctx.moveTo(x - 30, baseY);
        ctx.lineTo(x, baseY - tH);
        ctx.lineTo(x + 30, baseY);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'tunnel': {
      const g = ctx.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, Math.max(w, h) * 0.7);
      g.addColorStop(0, '#10003a');
      g.addColorStop(0.5, '#1a0050');
      g.addColorStop(1, '#02000a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // concentric rings pulsing toward viewer
      ctx.strokeStyle = 'rgba(180, 120, 255, 0.18)';
      ctx.lineWidth = 1.5;
      const cx = w / 2, cy = h / 2;
      const phase = (t / 1000) % 1;
      for (let i = 0; i < 12; i++) {
        const r = ((i + phase) / 12) * Math.max(w, h) * 0.7;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      break;
    }
    case 'sea': {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#001a2e');
      g.addColorStop(0.6, '#003554');
      g.addColorStop(1, '#000814');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // wave lines
      ctx.strokeStyle = 'rgba(120, 200, 255, 0.12)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 8; i++) {
        const y = h * 0.55 + i * 22;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 12) {
          const yy = y + Math.sin((x + t * 0.05 + i * 30) * 0.02) * 6;
          if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
      break;
    }
    case 'stadium': {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#0a0014');
      g.addColorStop(0.5, '#16002a');
      g.addColorStop(1, '#02000a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // stage lights from above
      const beams = 6;
      for (let i = 0; i < beams; i++) {
        const cx = (w / (beams + 1)) * (i + 1);
        const sway = Math.sin(t / 800 + i) * 80;
        const grad = ctx.createLinearGradient(cx + sway, 0, cx, h);
        grad.addColorStop(0, `hsla(${(i * 60) % 360}, 90%, 60%, 0.18)`);
        grad.addColorStop(1, 'transparent');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(cx + sway - 10, 0);
        ctx.lineTo(cx + sway + 10, 0);
        ctx.lineTo(cx + 90, h);
        ctx.lineTo(cx - 90, h);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
  }
}

function drawParticles(
  ctx: CanvasRenderingContext2D,
  ps: Particle[],
  theme: BgTheme,
  w: number, h: number,
  dt: number, speed: number
) {
  const cx = w / 2, cy = h * 0.55;
  for (const p of ps) {
    if (theme === 'tunnel') {
      // Particles move outward from center, faster as z grows
      const dx = p.x - cx, dy = p.y - cy;
      const len = Math.hypot(dx, dy) || 0.01;
      const v = (p.baseSpeed * (1 + p.z * 4)) * speed;
      p.x += (dx / len) * v * dt;
      p.y += (dy / len) * v * dt;
      const off = Math.max(Math.abs(p.x - cx) > w / 2 + 40, Math.abs(p.y - cy) > h / 2 + 40);
      if (off) {
        // respawn near center
        const a = Math.random() * Math.PI * 2;
        const r = 5 + Math.random() * 30;
        p.x = cx + Math.cos(a) * r;
        p.y = cy + Math.sin(a) * r;
        p.z = Math.random() * 0.6 + 0.05;
      }
      const size = 1 + p.z * 4;
      ctx.fillStyle = `hsla(${(p.hue ?? 280)}, 90%, 70%, ${0.3 + p.z * 0.7})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, size, 0, Math.PI * 2);
      ctx.fill();
    } else if (theme === 'forest') {
      // Falling leaves drifting toward viewer (downward + sideways sway)
      p.y += p.baseSpeed * speed * dt * (0.3 + p.z);
      p.x += Math.sin((p.y + p.z * 100) * 0.02) * 20 * dt;
      if (p.y > h + 10) {
        p.y = -10;
        p.x = Math.random() * w;
      }
      const size = 2 + p.z * 4;
      ctx.fillStyle = `hsla(${80 + (p.hue ?? 0) * 0.2}, 60%, ${30 + p.z * 30}%, ${0.4 + p.z * 0.5})`;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, size, size * 0.5, p.z * 6.28, 0, Math.PI * 2);
      ctx.fill();
    } else if (theme === 'sea') {
      // Bubbles rising
      p.y -= p.baseSpeed * speed * dt * (0.3 + p.z);
      p.x += Math.sin((p.y) * 0.02 + p.z * 6) * 10 * dt;
      if (p.y < -10) {
        p.y = h + 10;
        p.x = Math.random() * w;
      }
      const size = 1 + p.z * 5;
      ctx.strokeStyle = `hsla(190, 90%, ${50 + p.z * 30}%, ${0.3 + p.z * 0.5})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, size, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // stadium: confetti sparks falling/forward
      p.y += p.baseSpeed * speed * dt * (0.5 + p.z);
      p.x += Math.cos(p.z * 6.28) * 30 * dt * speed;
      if (p.y > h + 10) {
        p.y = -10;
        p.x = Math.random() * w;
      }
      const size = 1 + p.z * 3;
      ctx.fillStyle = `hsla(${(p.hue ?? 0)}, 90%, ${50 + p.z * 30}%, ${0.5 + p.z * 0.4})`;
      ctx.fillRect(p.x, p.y, size, size * 2);
    }
  }
}

export default SongBackground;
