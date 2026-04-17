// HudHeader — small arcade-readout header ("MODULE 03 / INPUT").
// Renders an index, label, optional value, and a row of tick marks.
import React from 'react';

interface HudHeaderProps {
  /** Small leading label, e.g. "MODULE 03" or "TAB 02". */
  index?: string;
  /** Main label. */
  label: string;
  /** Optional right-aligned value or status. */
  value?: string;
  /** Accent color. */
  accent?: string;
  className?: string;
}

const HudHeader: React.FC<HudHeaderProps> = ({ index, label, value, accent = '#00BBFF', className }) => {
  return (
    <div className={`flex items-center gap-3 ${className ?? ''}`}>
      {index && (
        <span className="text-[9px] font-mono tracking-[0.4em] px-1.5 py-0.5"
          style={{ color: accent, background: `${accent}11`, border: `1px solid ${accent}44` }}>
          {index}
        </span>
      )}
      <span className="text-base font-black tracking-[0.3em]" style={{ color: '#EEF', textShadow: `0 0 12px ${accent}66` }}>
        {label}
      </span>
      {/* Tick rail */}
      <span aria-hidden className="flex-1 flex items-center gap-[3px] overflow-hidden">
        {Array.from({ length: 24 }).map((_, i) => (
          <span
            key={i}
            className="inline-block"
            style={{
              width: 2,
              height: i % 4 === 0 ? 10 : 5,
              background: i % 4 === 0 ? accent : `${accent}44`,
            }}
          />
        ))}
      </span>
      {value && (
        <span className="text-[10px] font-mono tracking-[0.3em]" style={{ color: '#AABBCC' }}>
          {value}
        </span>
      )}
    </div>
  );
};

export default HudHeader;
