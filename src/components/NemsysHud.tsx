// NemsysHud — stylized arcade controller booth (NEMSYS-inspired) shown
// just below the judgment line. Visualises BT/FX presses and active lasers.
// Pure presentational SVG; reads live state via refs (no re-renders per frame).
import React, { useEffect, useRef } from 'react';

interface NemsysHudProps {
  /** [A,B,C,D] held state ref */
  btHeldRef: React.MutableRefObject<boolean[]>;
  /** [L,R] held state ref */
  fxHeldRef: React.MutableRefObject<boolean[]>;
  /** [left,right] laser-active state ref */
  laserActiveRef: React.MutableRefObject<[boolean, boolean]>;
  /** Width in HUD px */
  width: number;
}

const LASER_L = '#22D3FF';
const LASER_R = '#FF3DB8';
const BT_COLOR = '#E8F2FF';
const FX_COLOR = '#FF8A1F';

const NemsysHud: React.FC<NemsysHudProps> = ({ btHeldRef, fxHeldRef, laserActiveRef, width }) => {
  const rootRef = useRef<HTMLDivElement>(null);

  // Animate via direct DOM updates — avoid React re-renders per frame.
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const root = rootRef.current;
      if (root) {
        const bt = btHeldRef.current;
        const fx = fxHeldRef.current;
        const la = laserActiveRef.current;
        for (let i = 0; i < 4; i++) {
          const el = root.querySelector<HTMLElement>(`[data-bt="${i}"]`);
          if (el) el.dataset.on = bt[i] ? '1' : '0';
        }
        for (let i = 0; i < 2; i++) {
          const el = root.querySelector<HTMLElement>(`[data-fx="${i}"]`);
          if (el) el.dataset.on = fx[i] ? '1' : '0';
        }
        const kl = root.querySelector<HTMLElement>('[data-knob="0"]');
        const kr = root.querySelector<HTMLElement>('[data-knob="1"]');
        if (kl) kl.dataset.on = la[0] ? '1' : '0';
        if (kr) kr.dataset.on = la[1] ? '1' : '0';
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [btHeldRef, fxHeldRef, laserActiveRef]);

  // Booth proportions — width drives everything
  const W = width;
  const H = Math.round(W * 0.42);

  return (
    <div ref={rootRef} style={{ width: W, height: H, pointerEvents: 'none' }} className="nemsys-root">
      <style>{`
        .nemsys-root [data-bt], .nemsys-root [data-fx], .nemsys-root [data-knob] {
          transition: filter 80ms linear, opacity 80ms linear;
        }
        .nemsys-root [data-bt="0"][data-on="0"], .nemsys-root [data-bt][data-on="0"] { opacity: 0.55; filter: none; }
        .nemsys-root [data-bt][data-on="1"] { opacity: 1; filter: drop-shadow(0 0 6px ${BT_COLOR}) drop-shadow(0 0 14px ${BT_COLOR}); }
        .nemsys-root [data-fx][data-on="0"] { opacity: 0.55; filter: none; }
        .nemsys-root [data-fx][data-on="1"] { opacity: 1; filter: drop-shadow(0 0 6px ${FX_COLOR}) drop-shadow(0 0 16px ${FX_COLOR}); }
        .nemsys-root [data-knob][data-on="0"] { opacity: 0.55; filter: none; }
        .nemsys-root [data-knob="0"][data-on="1"] { opacity: 1; filter: drop-shadow(0 0 8px ${LASER_L}) drop-shadow(0 0 20px ${LASER_L}); }
        .nemsys-root [data-knob="1"][data-on="1"] { opacity: 1; filter: drop-shadow(0 0 8px ${LASER_R}) drop-shadow(0 0 20px ${LASER_R}); }
      `}</style>
      <svg viewBox="0 0 1000 420" width={W} height={H} preserveAspectRatio="xMidYMid meet">
        <defs>
          <linearGradient id="nemsys-chrome" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1a2640" />
            <stop offset="50%" stopColor="#0a1024" />
            <stop offset="100%" stopColor="#050818" />
          </linearGradient>
          <linearGradient id="nemsys-edge" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3a5a90" />
            <stop offset="100%" stopColor="#0c1430" />
          </linearGradient>
          <radialGradient id="bt-on" cx="0.5" cy="0.4" r="0.7">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="60%" stopColor="#cfe5ff" />
            <stop offset="100%" stopColor="#3a6aa0" />
          </radialGradient>
          <radialGradient id="bt-off" cx="0.5" cy="0.4" r="0.7">
            <stop offset="0%" stopColor="#1a2540" />
            <stop offset="100%" stopColor="#070a1c" />
          </radialGradient>
          <radialGradient id="fx-on" cx="0.5" cy="0.4" r="0.8">
            <stop offset="0%" stopColor="#ffd9a8" />
            <stop offset="55%" stopColor={FX_COLOR} />
            <stop offset="100%" stopColor="#5a2200" />
          </radialGradient>
          <radialGradient id="knob-glow-l" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="35%" stopColor={LASER_L} />
            <stop offset="100%" stopColor="#001a30" />
          </radialGradient>
          <radialGradient id="knob-glow-r" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="35%" stopColor={LASER_R} />
            <stop offset="100%" stopColor="#1a0014" />
          </radialGradient>
        </defs>

        {/* Booth chassis — angular brackets sweeping outward */}
        <path
          d="M 60,380 L 140,180 L 280,140 L 720,140 L 860,180 L 940,380 L 880,380 L 820,210 L 720,180 L 280,180 L 180,210 L 120,380 Z"
          fill="url(#nemsys-chrome)"
          stroke="url(#nemsys-edge)"
          strokeWidth="2"
        />

        {/* Side wing accents */}
        <path d="M 80,360 L 130,210 L 170,220 L 130,360 Z" fill="#0a1228" stroke="#22D3FF" strokeWidth="1.2" opacity="0.7" />
        <path d="M 920,360 L 870,210 L 830,220 L 870,360 Z" fill="#0a1228" stroke="#FF3DB8" strokeWidth="1.2" opacity="0.7" />

        {/* SDVX-style decorative arches */}
        <path d="M 200,165 Q 500,120 800,165" stroke="#22D3FF" strokeWidth="1" fill="none" opacity="0.45" />
        <path d="M 220,155 Q 500,108 780,155" stroke="#22D3FF" strokeWidth="0.6" fill="none" opacity="0.3" />

        {/* Left knob */}
        <g transform="translate(180,200)">
          <circle r="62" fill="#06091a" stroke="#22D3FF" strokeWidth="1.5" opacity="0.85" />
          <circle r="56" fill="none" stroke="#22D3FF" strokeWidth="0.6" opacity="0.5" strokeDasharray="3 4" />
          {/* tick marks */}
          {Array.from({ length: 16 }).map((_, i) => {
            const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
            const x1 = Math.cos(a) * 50;
            const y1 = Math.sin(a) * 50;
            const x2 = Math.cos(a) * 58;
            const y2 = Math.sin(a) * 58;
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={LASER_L} strokeWidth="1" opacity="0.5" />;
          })}
          <g data-knob="0" data-on="0">
            <circle r="42" fill="url(#knob-glow-l)" />
            <circle r="42" fill="none" stroke={LASER_L} strokeWidth="1.5" />
          </g>
          <text y="86" textAnchor="middle" fill={LASER_L} fontSize="14" fontFamily="monospace" letterSpacing="3" opacity="0.85">VOL-L</text>
        </g>

        {/* Right knob */}
        <g transform="translate(820,200)">
          <circle r="62" fill="#06091a" stroke={LASER_R} strokeWidth="1.5" opacity="0.85" />
          <circle r="56" fill="none" stroke={LASER_R} strokeWidth="0.6" opacity="0.5" strokeDasharray="3 4" />
          {Array.from({ length: 16 }).map((_, i) => {
            const a = (i / 16) * Math.PI * 2 - Math.PI / 2;
            const x1 = Math.cos(a) * 50;
            const y1 = Math.sin(a) * 50;
            const x2 = Math.cos(a) * 58;
            const y2 = Math.sin(a) * 58;
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={LASER_R} strokeWidth="1" opacity="0.5" />;
          })}
          <g data-knob="1" data-on="0">
            <circle r="42" fill="url(#knob-glow-r)" />
            <circle r="42" fill="none" stroke={LASER_R} strokeWidth="1.5" />
          </g>
          <text y="86" textAnchor="middle" fill={LASER_R} fontSize="14" fontFamily="monospace" letterSpacing="3" opacity="0.85">VOL-R</text>
        </g>

        {/* BT pads — 4 wide rectangles, centered */}
        {[0, 1, 2, 3].map((i) => {
          const padW = 92;
          const padH = 110;
          const gap = 14;
          const totalW = padW * 4 + gap * 3;
          const startX = (1000 - totalW) / 2;
          const x = startX + i * (padW + gap);
          const y = 175;
          return (
            <g key={`bt-${i}`} transform={`translate(${x},${y})`}>
              {/* pad housing */}
              <rect width={padW} height={padH} rx="6" fill="#070b1d" stroke="#1a2a4a" strokeWidth="1.5" />
              {/* lit surface */}
              <g data-bt={i} data-on="0">
                <rect x="6" y="6" width={padW - 12} height={padH - 12} rx="3" fill="url(#bt-on)" />
                <rect x="6" y="6" width={padW - 12} height={padH - 12} rx="3" fill="none" stroke={BT_COLOR} strokeWidth="1" opacity="0.9" />
                {/* horizontal scan lines for arcade vibe */}
                {Array.from({ length: 4 }).map((_, k) => (
                  <line key={k} x1="10" y1={20 + k * 20} x2={padW - 10} y2={20 + k * 20} stroke="#ffffff" strokeWidth="0.4" opacity="0.25" />
                ))}
              </g>
              {/* off-state mask layered when not lit (handled by opacity) */}
              <text x={padW / 2} y={padH + 16} textAnchor="middle" fill="#5577aa" fontSize="10" fontFamily="monospace" letterSpacing="2">
                BT-{['A', 'B', 'C', 'D'][i]}
              </text>
            </g>
          );
        })}

        {/* FX pads — 2 between/below BT pads */}
        {[0, 1].map((i) => {
          const padW = 110;
          const padH = 36;
          const y = 305;
          // Position FX so they sit between BT pairs (BT-A/B and BT-C/D)
          const x = i === 0 ? 340 : 550;
          return (
            <g key={`fx-${i}`} transform={`translate(${x},${y})`}>
              <rect width={padW} height={padH} rx="4" fill="#0a0a18" stroke="#3a2010" strokeWidth="1.5" />
              <g data-fx={i} data-on="0">
                <rect x="4" y="4" width={padW - 8} height={padH - 8} rx="2" fill="url(#fx-on)" />
                <rect x="4" y="4" width={padW - 8} height={padH - 8} rx="2" fill="none" stroke={FX_COLOR} strokeWidth="1" opacity="0.9" />
              </g>
              <text x={padW / 2} y={padH + 14} textAnchor="middle" fill="#7a4a20" fontSize="10" fontFamily="monospace" letterSpacing="2">
                FX-{i === 0 ? 'L' : 'R'}
              </text>
            </g>
          );
        })}

        {/* Center START emblem — positioned ABOVE the BT pads */}
        <g transform="translate(500,148)">
          <polygon points="0,-12 11,0 0,12 -11,0" fill="#0a1024" stroke="#22D3FF" strokeWidth="1.2" opacity="0.85" />
          <text y="-20" textAnchor="middle" fill="#3a6aa0" fontSize="9" fontFamily="monospace" letterSpacing="3">START</text>
        </g>

        {/* Lower bevel highlight */}
        <path d="M 120,378 L 880,378" stroke="#22D3FF" strokeWidth="0.6" opacity="0.4" />
      </svg>
    </div>
  );
};

export default NemsysHud;
