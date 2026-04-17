// NeonPanel — beveled (chamfered) container with an animated cyan↔magenta
// border sweep. Use as the standard "card frame" for menu surfaces.
import React from 'react';

interface NeonPanelProps {
  children: React.ReactNode;
  /** Inner background color (over the animated border). */
  background?: string;
  /** Border thickness in px. */
  borderWidth?: number;
  /** "sm" (8px chamfer), "md" (14px), "lg" (24px). */
  size?: 'sm' | 'md' | 'lg';
  /** When true, the border stays static (no sweep) — cheaper for many cards. */
  static_?: boolean;
  /** Override the static border gradient when static_=true. */
  borderColor?: string;
  className?: string;
  style?: React.CSSProperties;
  onClick?: (e: React.MouseEvent) => void;
  role?: string;
  tabIndex?: number;
  onKeyDown?: (e: React.KeyboardEvent) => void;
}

const NeonPanel: React.FC<NeonPanelProps> = ({
  children,
  background = 'rgba(8, 10, 22, 0.92)',
  borderWidth = 1.5,
  size = 'md',
  static_,
  borderColor,
  className,
  style,
  onClick,
  role,
  tabIndex,
  onKeyDown,
}) => {
  const clip = size === 'sm' ? 'clip-hex-sm' : size === 'lg' ? 'clip-hex-lg' : 'clip-hex';

  return (
    <div
      className={`relative ${clip} ${static_ ? '' : 'animate-arcade-border'} ${className ?? ''}`}
      style={{
        padding: borderWidth,
        background: static_ ? (borderColor ?? 'linear-gradient(135deg, #00BBFF, #FF00AA)') : undefined,
        ...style,
      }}
      onClick={onClick}
      role={role}
      tabIndex={tabIndex}
      onKeyDown={onKeyDown}
    >
      <div className={`relative ${clip} h-full w-full`} style={{ background }}>
        {children}
      </div>
    </div>
  );
};

export default NeonPanel;
