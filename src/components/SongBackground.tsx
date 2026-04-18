import React, { useEffect, useRef } from 'react';
import { loadSettings } from '@/lib/settings';

export type BgTheme = 'forest' | 'tunnel' | 'sea' | 'stadium' | 'horizon';

const KNOWN_THEMES: BgTheme[] = ['forest', 'tunnel', 'sea', 'stadium', 'horizon'];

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
    if (/firework|spark|night.*sky/.test(lower)) return 'tunnel';
    if (/wave|ocean|water|jetski|sail/.test(lower)) return 'sea';
    if (/tree|jungle|leaf|flying|fly/.test(lower)) return 'forest';
    if (/arena|crowd|stage|concert|live/.test(lower)) return 'stadium';
    if (/sun|sunset|eclipse|dusk|dawn/.test(lower)) return 'horizon';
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
  /** Background dim 0-100 (% of black overlay opacity). */
  dim?: number;
}

// ---------- per-theme entity types ----------
interface TreeRow { z: number; seed: number; }
interface Firework { x: number; y: number; t: number; life: number; hue: number; sparks: { vx: number; vy: number; }[]; stage: 'rise' | 'burst'; riseVy: number; }
interface JetSki { x: number; y: number; lane: number; phase: number; }
interface Penlight { x: number; row: number; col: number; hue: number; phase: number; }
interface SeatRow { y: number; }
interface Bubble { x: number; y: number; z: number; baseSpeed: number; }

const SongBackground: React.FC<Props> = ({ theme, getSpeed, paused, dim = 0 }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number>(0);
  const lastTRef = useRef<number>(0);
  const sizeRef = useRef({ w: 800, h: 600 });

  // Per-theme state stored in refs so they persist across frames
  const treesRef = useRef<TreeRow[]>([]);
  const fireworksRef = useRef<Firework[]>([]);
  const fwTimerRef = useRef<number>(0);
  const jetskisRef = useRef<JetSki[]>([]);
  const wakeRef = useRef<{ x: number; y: number; r: number; life: number }[]>([]);
  const penlightsRef = useRef<Penlight[]>([]);
  const seatRowsRef = useRef<SeatRow[]>([]);
  const bubblesRef = useRef<Bubble[]>([]);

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

  // Init per-theme entities
  useEffect(() => {
    const { w, h } = sizeRef.current;
    if (theme === 'forest') {
      // Files of trees rolling toward viewer — z=0 far, z=1 near
      const rows: TreeRow[] = [];
      for (let i = 0; i < 24; i++) {
        rows.push({ z: i / 24, seed: Math.random() * 1000 });
      }
      treesRef.current = rows;
    } else if (theme === 'tunnel') {
      fireworksRef.current = [];
      fwTimerRef.current = 0;
    } else if (theme === 'sea') {
      const skis: JetSki[] = [];
      for (let i = 0; i < 4; i++) {
        skis.push({
          x: i % 2 === 0 ? -200 - Math.random() * 400 : w + 200 + Math.random() * 400,
          y: h * (0.55 + Math.random() * 0.3),
          lane: i % 2 === 0 ? 1 : -1,
          phase: Math.random() * 6.28,
        });
      }
      jetskisRef.current = skis;
      wakeRef.current = [];
    } else if (theme === 'stadium') {
      // Tiered seat rows (perspective bands)
      const rows: SeatRow[] = [];
      for (let i = 0; i < 14; i++) rows.push({ y: 0 }); // y computed each frame
      seatRowsRef.current = rows;
      // Penlights — ~8 rows × dense columns, rear rows fewer
      const lights: Penlight[] = [];
      for (let r = 0; r < 8; r++) {
        const cols = 60 - r * 4;
        for (let c = 0; c < cols; c++) {
          lights.push({
            x: c / cols,
            row: r,
            col: c,
            hue: Math.random() * 360,
            phase: Math.random() * 6.28,
          });
        }
      }
      penlightsRef.current = lights;
    } else if (theme === 'horizon') {
      // Reuse bubbles array as small ambient drifting embers
      const ps: Bubble[] = [];
      for (let i = 0; i < 60; i++) {
        ps.push({
          x: Math.random() * w,
          y: Math.random() * h,
          z: Math.random() * 0.95 + 0.05,
          baseSpeed: 10 + Math.random() * 30,
        });
      }
      bubblesRef.current = ps;
    }
  }, [theme]);

  // Keep latest dim in a ref so we don't restart the loop on slider change.
  // Also listen to storage events so live setting changes apply immediately.
  const dimRef = useRef(dim);
  useEffect(() => { dimRef.current = dim; }, [dim]);
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'sdvx-web-settings' || e.key === null) {
        dimRef.current = loadSettings().bgDim ?? dimRef.current;
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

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

      drawBackdrop(ctx, theme, w, h, t);

      switch (theme) {
        case 'forest': drawForest(ctx, w, h, dt, speed, treesRef.current); break;
        case 'tunnel': drawFireworks(ctx, w, h, dt, speed, fireworksRef, fwTimerRef); break;
        case 'sea': drawSeaJetskis(ctx, w, h, t, dt, speed, jetskisRef.current, wakeRef.current); break;
        case 'stadium': drawStadium(ctx, w, h, t, speed, seatRowsRef.current, penlightsRef.current); break;
        case 'horizon': drawHorizonEmbers(ctx, w, h, dt, speed, bubblesRef.current); break;
      }

      // Background dim overlay (settings.bgDim 0-100 → black opacity)
      const d = Math.max(0, Math.min(100, dimRef.current)) / 100;
      if (d > 0) {
        ctx.fillStyle = `rgba(0, 0, 0, ${d})`;
        ctx.fillRect(0, 0, w, h);
      }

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

// ============== BACKDROPS ==============
function drawBackdrop(ctx: CanvasRenderingContext2D, theme: BgTheme, w: number, h: number, t: number) {
  switch (theme) {
    case 'forest': {
      // Dawn-lit sky over canopy
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#1a3a4a');
      g.addColorStop(0.4, '#2d5a4a');
      g.addColorStop(0.7, '#0e2a16');
      g.addColorStop(1, '#04100a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // distant mountain silhouette
      ctx.fillStyle = 'rgba(8, 28, 22, 0.9)';
      ctx.beginPath();
      ctx.moveTo(0, h * 0.55);
      for (let x = 0; x <= w; x += 40) {
        const y = h * 0.55 - Math.abs(Math.sin(x * 0.003) * 60) - ((x * 7) % 30);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'tunnel': {
      // Night sky for fireworks
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#02010a');
      g.addColorStop(0.6, '#080425');
      g.addColorStop(1, '#100838');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // distant city skyline — extends all the way down so no sky shows below buildings
      const baseY = h * 0.85;
      // Solid foreground fill below baseY (ground)
      ctx.fillStyle = '#000';
      ctx.fillRect(0, baseY, w, h - baseY);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.95)';
      let x = 0;
      while (x < w) {
        const bw = 30 + ((x * 13) % 60);
        const bh = 30 + ((x * 7) % 100);
        ctx.fillRect(x, baseY - bh, bw, bh + (h - baseY)); // extends to bottom of screen
        // tiny windows
        ctx.fillStyle = 'rgba(255, 220, 130, 0.5)';
        for (let wy = baseY - bh + 6; wy < baseY - 4; wy += 8) {
          for (let wx = x + 4; wx < x + bw - 4; wx += 6) {
            if (((wx + wy) * 7) % 5 < 2) ctx.fillRect(wx, wy, 2, 3);
          }
        }
        // Lower-floor windows continuing down
        for (let wy = baseY + 4; wy < h - 4; wy += 8) {
          for (let wx = x + 4; wx < x + bw - 4; wx += 6) {
            if (((wx + wy) * 11) % 6 < 2) ctx.fillRect(wx, wy, 2, 3);
          }
        }
        ctx.fillStyle = 'rgba(0, 0, 0, 0.95)';
        x += bw + 2;
      }
      // stars
      ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
      for (let i = 0; i < 80; i++) {
        const sx = (i * 137) % w;
        const sy = (i * 89) % (h * 0.6);
        const tw = 0.5 + Math.sin(t / 500 + i) * 0.4;
        ctx.globalAlpha = 0.3 + tw * 0.4;
        ctx.fillRect(sx, sy, 1.5, 1.5);
      }
      ctx.globalAlpha = 1;
      break;
    }
    case 'sea': {
      // Sky above horizon, water below
      const horizonY = h * 0.45;
      const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
      sky.addColorStop(0, '#082f4a');
      sky.addColorStop(1, '#5a8fb5');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, horizonY);
      const sea = ctx.createLinearGradient(0, horizonY, 0, h);
      sea.addColorStop(0, '#1a5a8a');
      sea.addColorStop(0.4, '#0e3f6a');
      sea.addColorStop(1, '#031a2e');
      ctx.fillStyle = sea;
      ctx.fillRect(0, horizonY, w, h - horizonY);
      // Small sun resting on the horizon
      const sunCx = w / 2;
      const sunR = Math.max(28, Math.min(w, h) * 0.05);
      // Wide warm glare halo
      const glare = ctx.createRadialGradient(sunCx, horizonY, sunR * 0.5, sunCx, horizonY, w * 0.45);
      glare.addColorStop(0, 'rgba(255, 220, 160, 0.55)');
      glare.addColorStop(0.4, 'rgba(255, 180, 120, 0.18)');
      glare.addColorStop(1, 'transparent');
      ctx.fillStyle = glare;
      ctx.fillRect(0, 0, w, h);
      // Sun disk (clipped to above horizon so it "rests" on the line)
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, horizonY);
      ctx.clip();
      const disk = ctx.createRadialGradient(sunCx, horizonY, 0, sunCx, horizonY, sunR);
      disk.addColorStop(0, 'rgba(255, 245, 210, 1)');
      disk.addColorStop(0.6, 'rgba(255, 200, 130, 0.95)');
      disk.addColorStop(1, 'rgba(255, 150, 90, 0)');
      ctx.fillStyle = disk;
      ctx.beginPath();
      ctx.arc(sunCx, horizonY, sunR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      // Sun reflection streak on water
      const refl = ctx.createLinearGradient(0, horizonY, 0, h);
      refl.addColorStop(0, 'rgba(255, 220, 160, 0.45)');
      refl.addColorStop(0.5, 'rgba(255, 180, 120, 0.12)');
      refl.addColorStop(1, 'transparent');
      ctx.fillStyle = refl;
      ctx.fillRect(sunCx - sunR * 1.2, horizonY, sunR * 2.4, (h - horizonY) * 0.5);
      // Animated rolling wave bands — INDEPENDENT of BPM, fast constant roll
      const waveRate = 0.0018; // constant fast roll
      for (let i = 0; i < 18; i++) {
        const p = (i + ((t * waveRate) % 1)) / 18;
        const y = horizonY + p * p * (h - horizonY);
        const alpha = 0.18 + p * 0.32;
        ctx.strokeStyle = `rgba(210, 235, 255, ${alpha})`;
        ctx.lineWidth = 1 + p * 2.5;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 14) {
          const yy = y + Math.sin(x * 0.018 + t * 0.012 + i) * (4 + p * 8);
          if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
        }
        ctx.stroke();
      }
      break;
    }
    case 'stadium': {
      // Dark arena interior
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#02000a');
      g.addColorStop(0.4, '#0a0418');
      g.addColorStop(1, '#1a0828');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // Distant stage glow at top
      const stage = ctx.createRadialGradient(w / 2, h * 0.15, 20, w / 2, h * 0.15, w * 0.6);
      stage.addColorStop(0, 'rgba(255, 120, 200, 0.35)');
      stage.addColorStop(0.5, 'rgba(120, 80, 200, 0.18)');
      stage.addColorStop(1, 'transparent');
      ctx.fillStyle = stage;
      ctx.fillRect(0, 0, w, h);
      // Sweeping spotlights
      const beams = 5;
      for (let i = 0; i < beams; i++) {
        const cx = (w / (beams + 1)) * (i + 1);
        const sway = Math.sin(t / 700 + i * 1.3) * 120;
        const grad = ctx.createLinearGradient(cx + sway, 0, cx, h * 0.7);
        grad.addColorStop(0, `hsla(${(i * 70 + t / 30) % 360}, 95%, 65%, 0.22)`);
        grad.addColorStop(1, 'transparent');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(cx + sway - 8, 0);
        ctx.lineTo(cx + sway + 8, 0);
        ctx.lineTo(cx + 110, h * 0.7);
        ctx.lineTo(cx - 110, h * 0.7);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'horizon': {
      // Eclipsed setting sun over plain
      const horizonY = h * 0.62;
      // Sky gradient — twilight
      const sky = ctx.createLinearGradient(0, 0, 0, horizonY);
      sky.addColorStop(0, '#0a0218');
      sky.addColorStop(0.4, '#3a0a45');
      sky.addColorStop(0.75, '#c4451a');
      sky.addColorStop(1, '#ffaa44');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, horizonY);
      // Ground
      const ground = ctx.createLinearGradient(0, horizonY, 0, h);
      ground.addColorStop(0, '#3a1a18');
      ground.addColorStop(0.5, '#180a14');
      ground.addColorStop(1, '#04020a');
      ctx.fillStyle = ground;
      ctx.fillRect(0, horizonY, w, h - horizonY);
      // Eclipsed sun — bright corona ring with dark disc
      const sunR = Math.min(w, h) * 0.18;
      const sunX = w / 2;
      const sunY = horizonY - sunR * 0.15;
      // Outer glow
      const glow = ctx.createRadialGradient(sunX, sunY, sunR * 0.9, sunX, sunY, sunR * 3);
      glow.addColorStop(0, 'rgba(255, 200, 120, 0.55)');
      glow.addColorStop(0.4, 'rgba(255, 120, 60, 0.25)');
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);
      // Bright corona ring
      ctx.save();
      ctx.shadowBlur = 60;
      ctx.shadowColor = 'rgba(255, 220, 160, 0.9)';
      ctx.fillStyle = '#fff4d6';
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      // Dark moon disc (slightly smaller, offset for crescent corona)
      ctx.fillStyle = '#0a0010';
      ctx.beginPath();
      ctx.arc(sunX - sunR * 0.05, sunY - sunR * 0.05, sunR * 0.96, 0, Math.PI * 2);
      ctx.fill();
      // Corona flares — THIN rays extending across whole screen
      const screenDiag = Math.hypot(w, h);
      ctx.save();
      ctx.translate(sunX, sunY);
      ctx.rotate(t / 6000);
      const rayCount = 18;
      for (let i = 0; i < rayCount; i++) {
        const a = (i / rayCount) * Math.PI * 2;
        const cosA = Math.cos(a), sinA = Math.sin(a);
        const len = screenDiag * 1.2;
        const pulse = 0.5 + 0.5 * Math.sin(t / 600 + i * 0.7);
        // Tapered ray: narrow at sun, narrower at edge — slim spear shape
        const rayGrad = ctx.createLinearGradient(0, 0, cosA * len, sinA * len);
        rayGrad.addColorStop(0, `rgba(255, 220, 160, ${0.55 + pulse * 0.25})`);
        rayGrad.addColorStop(0.3, `rgba(255, 180, 100, ${0.22 + pulse * 0.12})`);
        rayGrad.addColorStop(1, 'rgba(255, 140, 60, 0)');
        ctx.fillStyle = rayGrad;
        // Triangle ray — much thinner base
        const baseHalfW = sunR * 0.12;
        const px = -sinA * baseHalfW;
        const py = cosA * baseHalfW;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(-px, -py);
        ctx.lineTo(cosA * len, sinA * len);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      // Distant horizon mountains silhouette — drawn AFTER rays so it occludes them
      ctx.fillStyle = 'rgba(10, 4, 20, 0.96)';
      ctx.beginPath();
      ctx.moveTo(0, horizonY);
      for (let x = 0; x <= w; x += 30) {
        const y = horizonY - Math.abs(Math.sin(x * 0.004) * 40) - ((x * 11) % 25);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, horizonY);
      ctx.closePath();
      ctx.fill();
      // Ground also occludes — redraw ground over rays that extend below horizon
      const groundOcc = ctx.createLinearGradient(0, horizonY, 0, h);
      groundOcc.addColorStop(0, '#3a1a18');
      groundOcc.addColorStop(0.5, '#180a14');
      groundOcc.addColorStop(1, '#04020a');
      ctx.fillStyle = groundOcc;
      ctx.fillRect(0, horizonY, w, h - horizonY);
      break;
    }
  }
}

// ============== FOREST: flying over rolling files of trees ==============
function drawForest(
  ctx: CanvasRenderingContext2D,
  w: number, h: number,
  dt: number, speed: number,
  rows: TreeRow[],
) {
  const horizonY = h * 0.5;
  const groundH = h - horizonY;

  // Central cloud above horizon — slow drift
  const cloudT = (Date.now() / 18000) % 1;
  const cloudCx = w * 0.5 + Math.sin(cloudT * Math.PI * 2) * w * 0.06;
  const cloudCy = horizonY - h * 0.18;
  const cloudR = Math.min(w, h) * 0.16;
  const cloudGrad = ctx.createRadialGradient(cloudCx, cloudCy, cloudR * 0.2, cloudCx, cloudCy, cloudR);
  cloudGrad.addColorStop(0, 'rgba(240, 245, 250, 0.85)');
  cloudGrad.addColorStop(0.6, 'rgba(200, 215, 230, 0.45)');
  cloudGrad.addColorStop(1, 'transparent');
  ctx.fillStyle = cloudGrad;
  // Multi-puff cloud
  for (const [ox, oy, sx, sy] of [[-cloudR * 0.6, 8, 1, 0.7], [cloudR * 0.5, 4, 0.95, 0.75], [0, -cloudR * 0.25, 1.2, 0.85], [-cloudR * 0.2, 12, 0.8, 0.6]] as const) {
    ctx.save();
    ctx.translate(cloudCx + ox, cloudCy + oy);
    ctx.scale(sx, sy);
    ctx.beginPath();
    ctx.arc(0, 0, cloudR * 0.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Advance each row's z toward viewer
  for (const r of rows) {
    r.z += dt * 0.35 * speed;
    if (r.z >= 1) {
      r.z -= 1;
      r.seed = Math.random() * 1000;
    }
  }
  // Sort far→near so near rows occlude far
  const sorted = [...rows].sort((a, b) => a.z - b.z);
  for (const r of sorted) {
    const p = r.z; // 0=far, 1=near
    const y = horizonY + p * p * groundH;
    const scale = 0.05 + p * p * 1.3;
    const treeH = scale * 220;
    const treeW = scale * 80;
    const trunkW = Math.max(2, treeW * 0.18);
    const trunkH = Math.max(2, treeH * 0.22);
    const alpha = 0.4 + p * 0.55;
    const foliage = `rgba(${Math.round(10 + p * 12)}, ${Math.round(35 + p * 55)}, ${Math.round(20 + p * 28)}, ${alpha})`;
    const trunk = `rgba(${Math.round(50 + p * 40)}, ${Math.round(28 + p * 22)}, ${Math.round(12 + p * 10)}, ${alpha})`;
    // FEWER trees per row (was up to 20, now 4-7)
    const count = Math.max(3, Math.floor(7 - p * 3));
    for (let i = 0; i < count; i++) {
      const sx = ((Math.sin(r.seed + i * 12.9898) * 43758.5453) % 1 + 1) % 1;
      const x = sx * w;
      // Trunk
      ctx.fillStyle = trunk;
      ctx.fillRect(x - trunkW / 2, y - trunkH, trunkW, trunkH);
      // Foliage triangle
      ctx.fillStyle = foliage;
      ctx.beginPath();
      ctx.moveTo(x, y - treeH);
      ctx.lineTo(x - treeW / 2, y - trunkH + 2);
      ctx.lineTo(x + treeW / 2, y - trunkH + 2);
      ctx.closePath();
      ctx.fill();
      // Upper tier for fullness
      if (p > 0.3) {
        ctx.beginPath();
        ctx.moveTo(x, y - treeH * 1.2);
        ctx.lineTo(x - treeW * 0.4, y - treeH * 0.55);
        ctx.lineTo(x + treeW * 0.4, y - treeH * 0.55);
        ctx.closePath();
        ctx.fill();
      }
    }
  }
}

// ============== TUNNEL → FIREWORKS ==============
function drawFireworks(
  ctx: CanvasRenderingContext2D,
  w: number, h: number,
  dt: number, speed: number,
  fwRef: React.MutableRefObject<Firework[]>,
  timerRef: React.MutableRefObject<number>,
) {
  timerRef.current -= dt * speed;
  if (timerRef.current <= 0) {
    timerRef.current = 0.25 + Math.random() * 0.5;
    // Launch new rocket from bottom
    fwRef.current.push({
      x: w * (0.15 + Math.random() * 0.7),
      y: h,
      t: 0,
      life: 1.5 + Math.random() * 0.6,
      hue: Math.random() * 360,
      sparks: [],
      stage: 'rise',
      riseVy: -(280 + Math.random() * 120),
    });
  }
  const fws = fwRef.current;
  ctx.globalCompositeOperation = 'lighter';
  for (let i = fws.length - 1; i >= 0; i--) {
    const f = fws[i];
    f.t += dt * speed;
    if (f.stage === 'rise') {
      f.y += f.riseVy * dt * speed;
      f.riseVy += 60 * dt * speed; // gravity slows rise
      // trail
      ctx.fillStyle = `hsla(${f.hue}, 100%, 70%, 0.9)`;
      ctx.beginPath();
      ctx.arc(f.x, f.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `hsla(${f.hue}, 100%, 70%, 0.3)`;
      ctx.beginPath();
      ctx.arc(f.x, f.y + 6, 4, 0, Math.PI * 2);
      ctx.fill();
      if (f.riseVy >= -40 || f.y < h * 0.25 + Math.random() * h * 0.2) {
        // Burst
        f.stage = 'burst';
        f.t = 0;
        const count = 40 + Math.floor(Math.random() * 30);
        for (let k = 0; k < count; k++) {
          const a = (k / count) * Math.PI * 2 + Math.random() * 0.1;
          const sp = 120 + Math.random() * 180;
          f.sparks.push({ vx: Math.cos(a) * sp, vy: Math.sin(a) * sp });
        }
      }
    } else {
      // burst
      const fade = 1 - f.t / f.life;
      if (fade <= 0) { fws.splice(i, 1); continue; }
      for (const s of f.sparks) {
        s.vy += 90 * dt * speed; // gravity
      }
      for (const s of f.sparks) {
        const px = f.x + s.vx * f.t;
        const py = f.y + s.vy * f.t + 0.5 * 90 * f.t * f.t;
        ctx.fillStyle = `hsla(${f.hue}, 100%, ${50 + fade * 30}%, ${fade})`;
        ctx.beginPath();
        ctx.arc(px, py, 1.8 + fade * 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      // central flash
      if (f.t < 0.15) {
        const flashA = (1 - f.t / 0.15) * 0.6;
        ctx.fillStyle = `hsla(${f.hue}, 100%, 90%, ${flashA})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y, 30 * (1 - f.t / 0.15) + 8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.globalCompositeOperation = 'source-over';
}

// ============== SEA: above waves with jetskis & speedboats beside you ==============
function drawSeaJetskis(
  ctx: CanvasRenderingContext2D,
  w: number, h: number,
  t: number, dt: number, speed: number,
  skis: JetSki[],
  wakes: { x: number; y: number; r: number; life: number }[],
) {
  // Run sea animations on a constant fast clock — independent of song BPM.
  const seaSpeed = 1.4;
  // Update jetskis & boats — alternate vehicle by lane index parity
  for (let idx = 0; idx < skis.length; idx++) {
    const s = skis[idx];
    s.phase += dt * 4 * seaSpeed;
    s.y += Math.sin(s.phase) * 0.4;
    s.x += s.lane * 8 * dt * seaSpeed * Math.sin(s.phase * 0.3);
    if (Math.random() < 0.5) {
      wakes.push({ x: s.x + (s.lane > 0 ? -30 : 30), y: s.y + 18, r: 4, life: 1 });
    }
  }
  // Update wakes
  for (let i = wakes.length - 1; i >= 0; i--) {
    const wk = wakes[i];
    wk.life -= dt * 0.8;
    wk.r += dt * 30 * seaSpeed;
    wk.y += dt * 40 * seaSpeed;
    if (wk.life <= 0) wakes.splice(i, 1);
  }
  // Draw wakes
  for (const wk of wakes) {
    ctx.strokeStyle = `rgba(220, 240, 255, ${wk.life * 0.5})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(wk.x, wk.y, wk.r * 1.4, wk.r * 0.5, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Draw vehicles — even idx = jetski, odd idx = speedboat
  for (let idx = 0; idx < skis.length; idx++) {
    const s = skis[idx];
    const isBoat = idx % 2 === 1;
    ctx.save();
    ctx.translate(s.x, s.y);
    // Spray plume
    ctx.fillStyle = 'rgba(220, 240, 255, 0.55)';
    for (let k = 0; k < 7; k++) {
      const px = s.lane > 0 ? -22 - k * 5 : 22 + k * 5;
      const py = -k * 2 + Math.sin(s.phase + k) * 3;
      ctx.beginPath();
      ctx.arc(px, py, 5 - k * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }
    if (isBoat) {
      // Speedboat — longer hull, windshield, tail wake
      ctx.fillStyle = '#f5f5f8';
      ctx.beginPath();
      ctx.ellipse(0, 0, 56, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      // Hull stripe
      ctx.fillStyle = '#0e6cb8';
      ctx.fillRect(-50, 6, 100, 5);
      // Cockpit windshield
      ctx.fillStyle = 'rgba(80, 160, 220, 0.85)';
      ctx.beginPath();
      ctx.moveTo(-12, -4);
      ctx.lineTo(14, -4);
      ctx.lineTo(8, -16);
      ctx.lineTo(-6, -16);
      ctx.closePath();
      ctx.fill();
      // Tail spray
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      for (let k = 0; k < 5; k++) {
        const tx = (s.lane > 0 ? 50 : -50) + (s.lane > 0 ? k * 6 : -k * 6);
        ctx.beginPath();
        ctx.arc(tx, 4 + k, 4 - k * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      // Jetski body
      ctx.fillStyle = '#e83a45';
      ctx.beginPath();
      ctx.ellipse(0, 0, 38, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1a0a14';
      ctx.fillRect(-32, 6, 64, 4);
      // Rider
      ctx.fillStyle = '#1a1a2a';
      ctx.beginPath();
      ctx.ellipse(-2, -10, 8, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      // Helmet
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(-2, -22, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    // Bow wake
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(s.lane > 0 ? (isBoat ? 54 : 36) : (isBoat ? -54 : -36), 8);
    ctx.quadraticCurveTo(s.lane > 0 ? 80 : -80, 20, s.lane > 0 ? 110 : -110, 34);
    ctx.stroke();
    ctx.restore();
  }
}

// ============== STADIUM: football-bowl tiered seats with penlights ==============
function drawStadium(
  ctx: CanvasRenderingContext2D,
  w: number, h: number,
  t: number, speed: number,
  rows: SeatRow[],
  lights: Penlight[],
) {
  // Concert stage at the far end of the bowl, viewer in the audience.
  const stageTop = h * 0.18;
  const stageBot = h * 0.36;
  const stageL = (py: number) => w * 0.18 + (w * (0.05 - 0.18)) * py * py;
  const stageR = (py: number) => w * 0.82 + (w * (0.95 - 0.82)) * py * py;

  // Backdrop / LED wall behind the stage
  const backH = (stageBot - stageTop) * 0.85;
  const backTop = stageTop - backH;
  const backGrad = ctx.createLinearGradient(0, backTop, 0, stageTop);
  backGrad.addColorStop(0, '#06030f');
  backGrad.addColorStop(1, '#1a0830');
  ctx.fillStyle = backGrad;
  ctx.beginPath();
  ctx.moveTo(stageL(0), stageTop);
  ctx.lineTo(stageL(0), backTop);
  ctx.lineTo(stageR(0), backTop);
  ctx.lineTo(stageR(0), stageTop);
  ctx.closePath();
  ctx.fill();

  // Pulsing neon panels on backdrop
  const pulse = 0.55 + 0.45 * Math.sin(t / 320 * speed);
  const panels = 6;
  for (let i = 0; i < panels; i++) {
    const f = i / panels;
    const px = stageL(0) + (stageR(0) - stageL(0)) * (f + 0.5 / panels);
    const hue = (i * 47 + t * 0.04 * speed) % 360;
    const pw = (stageR(0) - stageL(0)) / panels * 0.7;
    const ph = backH * 0.55;
    const py = backTop + backH * 0.18;
    const g = ctx.createLinearGradient(px - pw / 2, py, px - pw / 2, py + ph);
    g.addColorStop(0, `hsla(${hue}, 100%, 65%, ${0.55 * pulse})`);
    g.addColorStop(1, `hsla(${(hue + 60) % 360}, 100%, 45%, ${0.15 * pulse})`);
    ctx.fillStyle = g;
    ctx.fillRect(px - pw / 2, py, pw, ph);
  }

  // Truss bar across top with hanging spotlights
  ctx.fillStyle = '#1a1a22';
  ctx.fillRect(stageL(0) - 4, backTop - 6, (stageR(0) - stageL(0)) + 8, 6);
  const lightCount = 8;
  for (let i = 0; i < lightCount; i++) {
    const f = (i + 0.5) / lightCount;
    const lx = stageL(0) + (stageR(0) - stageL(0)) * f;
    const ly = backTop;
    const sway = Math.sin(t / 400 * speed + i) * 0.25;
    const hue = (i * 60 + t * 0.06 * speed) % 360;
    // Spot beam
    const beam = ctx.createLinearGradient(lx, ly, lx + sway * 60, stageBot);
    beam.addColorStop(0, `hsla(${hue}, 100%, 70%, 0.35)`);
    beam.addColorStop(1, `hsla(${hue}, 100%, 70%, 0)`);
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(lx - 2, ly);
    ctx.lineTo(lx + 2, ly);
    ctx.lineTo(lx + sway * 80 + 28, stageBot);
    ctx.lineTo(lx + sway * 80 - 28, stageBot);
    ctx.closePath();
    ctx.fill();
    // Fixture
    ctx.fillStyle = '#0a0a10';
    ctx.fillRect(lx - 3, ly - 1, 6, 5);
  }

  // Stage platform (dark with reflective top edge)
  const stageGrad = ctx.createLinearGradient(0, stageTop, 0, stageBot);
  stageGrad.addColorStop(0, '#15101e');
  stageGrad.addColorStop(0.5, '#0a070f');
  stageGrad.addColorStop(1, '#050308');
  ctx.fillStyle = stageGrad;
  ctx.beginPath();
  ctx.moveTo(stageL(0), stageTop);
  ctx.lineTo(stageR(0), stageTop);
  ctx.lineTo(stageR(1), stageBot);
  ctx.lineTo(stageL(1), stageBot);
  ctx.closePath();
  ctx.fill();

  // Front-edge LED strip (animated chase)
  const stripY = stageBot - 3;
  const segs = 40;
  for (let i = 0; i < segs; i++) {
    const f = i / segs;
    const sx1 = stageL(1) + (stageR(1) - stageL(1)) * f;
    const sx2 = stageL(1) + (stageR(1) - stageL(1)) * (f + 1 / segs);
    const hue = (f * 360 + t * 0.15 * speed) % 360;
    ctx.fillStyle = `hsla(${hue}, 100%, 60%, 0.85)`;
    ctx.fillRect(sx1, stripY, sx2 - sx1 - 1, 3);
  }

  // Bowl tiers — concave U arcs curving down toward viewer
  const tierTop = stageBot;
  const tierBottom = h;
  const tierH = tierBottom - tierTop;
  const numRows = 10;
  const cx = w / 2;

  for (let i = numRows - 1; i >= 0; i--) {
    const p = i / (numRows - 1);
    const baseY = tierTop + p * p * tierH;
    const bowDepth = 40 + p * 80;
    const shade = 14 + p * 22;
    ctx.fillStyle = `rgb(${shade}, ${shade - 4}, ${shade + 10})`;
    ctx.beginPath();
    ctx.moveTo(0, baseY);
    for (let xx = 0; xx <= w; xx += 20) {
      const dx = (xx - cx) / cx;
      const y = baseY + bowDepth * (1 - dx * dx);
      ctx.lineTo(xx, y);
    }
    const nextP = (i + 1) / (numRows - 1);
    const nextBaseY = i === numRows - 1 ? h + 50 : tierTop + nextP * nextP * tierH;
    const nextBowDepth = i === numRows - 1 ? bowDepth + 100 : 40 + nextP * 80;
    for (let xx = w; xx >= 0; xx -= 20) {
      const dx = (xx - cx) / cx;
      const y = nextBaseY + nextBowDepth * (1 - dx * dx);
      ctx.lineTo(xx, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = `rgba(80, 40, 110, ${0.4 + p * 0.3})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let xx = 0; xx <= w; xx += 20) {
      const dx = (xx - cx) / cx;
      const y = baseY + bowDepth * (1 - dx * dx);
      if (xx === 0) ctx.moveTo(xx, y); else ctx.lineTo(xx, y);
    }
    ctx.stroke();
  }

  // Penlights along curved tiers
  for (const lp of lights) {
    const p = lp.row / 7;
    const baseY = tierTop + (p * p) * tierH;
    const bowDepth = 40 + p * 80;
    const dx = (lp.x - 0.5) * 2;
    const yRow = baseY + bowDepth * (1 - dx * dx);
    const x = lp.x * w;
    const bob = Math.sin(t / 200 * speed + lp.phase + lp.col * 0.3) * (4 + p * 6);
    const y = yRow - 8 + bob;
    const size = 1.5 + p * 3;
    const glowR = 6 + p * 8;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, glowR);
    grad.addColorStop(0, `hsla(${lp.hue}, 100%, 75%, ${0.7 + p * 0.2})`);
    grad.addColorStop(1, 'transparent');
    ctx.fillStyle = grad;
    ctx.fillRect(x - glowR, y - glowR, glowR * 2, glowR * 2);
    ctx.fillStyle = `hsla(${lp.hue}, 100%, 90%, 0.9)`;
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `hsla(${lp.hue}, 60%, 40%, 0.3)`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + size + 6);
    ctx.stroke();
  }
}

// ============== HORIZON: ambient embers drifting ==============
function drawHorizonEmbers(
  ctx: CanvasRenderingContext2D,
  w: number, h: number,
  dt: number, speed: number,
  ps: Bubble[],
) {
  for (const p of ps) {
    p.y -= p.baseSpeed * speed * dt * (0.3 + p.z);
    p.x += Math.sin((p.y) * 0.01 + p.z * 6) * 8 * dt * speed;
    if (p.y < -10) {
      p.y = h + 10;
      p.x = Math.random() * w;
    }
    const size = 1 + p.z * 2.5;
    ctx.fillStyle = `hsla(${20 + p.z * 20}, 90%, ${60 + p.z * 20}%, ${0.4 + p.z * 0.5})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, size, 0, Math.PI * 2);
    ctx.fill();
  }
}

export default SongBackground;
