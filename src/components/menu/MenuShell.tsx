// MenuShell — full-screen arcade frame: drifting hex grid, scanline overlay,
// corner brackets, vignette. Wrap any menu screen in this for the maximalist
// arcade backdrop without re-implementing the chrome each time.
import React from 'react';

interface MenuShellProps {
  children: React.ReactNode;
  /** Optional small label shown in the top-left bracket plate. */
  systemLabel?: string;
  /** Optional value shown in the top-right bracket plate. */
  systemValue?: string;
  className?: string;
}

const Bracket: React.FC<{ corner: 'tl' | 'tr' | 'bl' | 'br' }> = ({ corner }) => {
  const base: React.CSSProperties = {
    position: 'absolute',
    width: 28, height: 28,
    pointerEvents: 'none',
    borderColor: '#00BBFF',
  };
  const map: Record<typeof corner, React.CSSProperties> = {
    tl: { top: 12, left: 12, borderTop: '2px solid', borderLeft: '2px solid' },
    tr: { top: 12, right: 12, borderTop: '2px solid', borderRight: '2px solid' },
    bl: { bottom: 12, left: 12, borderBottom: '2px solid', borderLeft: '2px solid' },
    br: { bottom: 12, right: 12, borderBottom: '2px solid', borderRight: '2px solid' },
  };
  return <span style={{ ...base, ...map[corner] }} />;
};

const MenuShell: React.FC<MenuShellProps> = ({ children, systemLabel, systemValue, className }) => {
  return (
    <div
      className={`relative min-h-screen w-full overflow-hidden arcade-hex-grid ${className ?? ''}`}
    >
      {/* Vignette */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'radial-gradient(ellipse at center, transparent 40%, rgba(2,2,8,0.65) 100%)',
        }}
      />
      {/* Scanlines */}
      <div className="absolute inset-0 pointer-events-none arcade-scanlines opacity-60" />

      {/* Corner brackets */}
      <Bracket corner="tl" />
      <Bracket corner="tr" />
      <Bracket corner="bl" />
      <Bracket corner="br" />

      {/* System plates */}
      {systemLabel && (
        <div
          className="absolute top-3 left-12 px-2 py-0.5 text-[10px] font-mono tracking-[0.3em] z-20"
          style={{ color: '#00BBFF', background: 'rgba(0, 12, 24, 0.7)' }}
        >
          {systemLabel}
        </div>
      )}
      {systemValue && (
        <div
          className="absolute top-3 right-12 px-2 py-0.5 text-[10px] font-mono tracking-[0.3em] z-20"
          style={{ color: '#FF00AA', background: 'rgba(24, 0, 12, 0.7)' }}
        >
          {systemValue}
        </div>
      )}

      {/* Content */}
      <div className="relative z-10 flex flex-col min-h-screen">
        {children}
      </div>
    </div>
  );
};

export default MenuShell;
