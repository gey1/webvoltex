// HexButton — chamfered arcade CTA. Three sizes, glow on focus/hover, optional
// accent color. Renders as <button> with full keyboard support.
import React from 'react';

type Size = 'sm' | 'md' | 'lg' | 'xl';

interface HexButtonProps {
  children: React.ReactNode;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  disabled?: boolean;
  /** Accent color (hex). Drives glow + border. */
  accent?: string;
  /** Visual prominence. */
  size?: Size;
  /** When true, this button is the "focused" item (used for kbd nav). */
  focused?: boolean;
  /** When true, render with a permanent pulsing glow. */
  pulse?: boolean;
  /** Optional left-side icon. */
  icon?: React.ReactNode;
  /** Optional small label above the main text. */
  topLabel?: string;
  type?: 'button' | 'submit';
  className?: string;
  title?: string;
}

const SIZE_MAP: Record<Size, { px: string; py: string; text: string; clip: string; gap: string }> = {
  sm: { px: 'px-3',  py: 'py-1.5', text: 'text-[11px]', clip: 'clip-hex-sm', gap: 'gap-2' },
  md: { px: 'px-5',  py: 'py-2.5', text: 'text-sm',     clip: 'clip-hex',    gap: 'gap-2.5' },
  lg: { px: 'px-7',  py: 'py-3.5', text: 'text-base',   clip: 'clip-hex',    gap: 'gap-3' },
  xl: { px: 'px-12', py: 'py-6',   text: 'text-2xl',    clip: 'clip-hex-lg', gap: 'gap-4' },
};

const HexButton: React.FC<HexButtonProps> = ({
  children,
  onClick,
  disabled,
  accent = '#00BBFF',
  size = 'md',
  focused,
  pulse,
  icon,
  topLabel,
  type = 'button',
  className,
  title,
}) => {
  const s = SIZE_MAP[size];
  const active = focused || pulse;
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`relative ${s.clip} group disabled:opacity-50 disabled:cursor-not-allowed transition-transform ${className ?? ''}`}
      style={{
        padding: 1.5,
        background: active
          ? `linear-gradient(135deg, ${accent}, #FF00AA)`
          : `linear-gradient(135deg, ${accent}88, #FF00AA66)`,
        transform: focused ? 'translateY(-2px)' : 'none',
        filter: disabled ? 'grayscale(0.6)' : 'none',
      }}
    >
      <div
        className={`relative ${s.clip} ${s.px} ${s.py} flex items-center justify-center ${s.gap} font-bold tracking-[0.25em] ${s.text} ${pulse ? 'animate-arcade-pulse' : ''}`}
        style={{
          background: active
            ? `radial-gradient(circle at 50% 100%, ${accent}33, rgba(6,6,16,0.96) 70%)`
            : 'rgba(6, 6, 16, 0.96)',
          color: active ? '#FFF' : '#CCDDEE',
          textShadow: active ? `0 0 12px ${accent}` : 'none',
          boxShadow: active ? `0 0 28px ${accent}55, inset 0 0 16px ${accent}22` : 'none',
        }}
      >
        {topLabel && (
          <span
            className="absolute left-1/2 -translate-x-1/2 px-2 text-[8px] font-mono tracking-[0.4em] whitespace-nowrap pointer-events-none"
            style={{ top: -7, background: '#04040c', color: accent, lineHeight: 1 }}
          >
            {topLabel}
          </span>
        )}
        {icon && <span style={{ color: accent }}>{icon}</span>}
        <span>{children}</span>
        {focused && size !== 'sm' && (
          <span className="absolute right-3 text-[10px] font-mono opacity-80" style={{ color: accent }}>►</span>
        )}
      </div>
    </button>
  );
};

export default HexButton;
