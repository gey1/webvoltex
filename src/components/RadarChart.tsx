// Hexagonal radar chart for SDVX-style chart profile.
import React from 'react';
import type { RadarProfile } from '@/lib/chartRadar';

interface Props {
  profile: RadarProfile;
  size?: number;
  /** Color (hex) to tint the polygon fill / strokes. */
  color?: string;
  /** When true, omit axis labels (used in compact / overlay views). */
  noLabels?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

const AXES: { key: keyof RadarProfile; label: string }[] = [
  { key: 'notes',    label: 'NOTES' },
  { key: 'peak',     label: 'PEAK' },
  { key: 'tsumami',  label: 'TSUMAMI' },
  { key: 'tricky',   label: 'TRICKY' },
  { key: 'handtrip', label: 'HAND-TRIP' },
  { key: 'onehand',  label: 'ONE-HAND' },
];

const RadarChart: React.FC<Props> = ({
  profile, size = 140, color = '#00BBFF', noLabels, className, style,
}) => {
  const cx = size / 2;
  const cy = size / 2;
  // r sized so that values up to 1.0 (= 1.33× r after the 0.75 scale) still
  // fit inside the viewBox, leaving room for axis labels.
  const r = size * (noLabels ? 0.34 : 0.28);

  // 6 axis angles starting at top, going clockwise
  const angles = AXES.map((_, i) => -Math.PI / 2 + (i * Math.PI * 2) / 6);

  // Display scale: anything ≤0.75 stays within the radar ring; values above
  // 0.75 protrude past the max ring (caps at ~1.33× r when value=1.0).
  const scale = (v: number) => v / 0.75;
  const point = (i: number, value: number) => {
    const a = angles[i];
    const s = scale(value);
    return [cx + Math.cos(a) * r * s, cy + Math.sin(a) * r * s] as const;
  };

  // Background grid rings (25/50/75/100%)
  const ring = (frac: number) =>
    angles
      .map((a) => `${cx + Math.cos(a) * r * frac},${cy + Math.sin(a) * r * frac}`)
      .join(' ');

  const dataPoly = AXES
    .map((ax, i) => point(i, profile[ax.key]).join(','))
    .join(' ');

  // Push labels past the protrusion zone (~1.33× r)
  const labelOffset = r * 1.45 + 8;

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      width={size} height={size}
      className={className}
      style={style}
      role="img" aria-label="Chart radar"
    >
      {/* rings */}
      {[0.25, 0.5, 0.75, 1].map(f => (
        <polygon
          key={f}
          points={ring(f)}
          fill="none"
          stroke="rgba(255,255,255,0.12)"
          strokeWidth={1}
        />
      ))}
      {/* spokes */}
      {angles.map((a, i) => (
        <line
          key={i}
          x1={cx} y1={cy}
          x2={cx + Math.cos(a) * r}
          y2={cy + Math.sin(a) * r}
          stroke="rgba(255,255,255,0.10)"
          strokeWidth={1}
        />
      ))}
      {/* data polygon */}
      <polygon
        points={dataPoly}
        fill={color + '55'}
        stroke={color}
        strokeWidth={1.5}
      />
      {/* data vertices */}
      {AXES.map((ax, i) => {
        const [x, y] = point(i, profile[ax.key]);
        return <circle key={ax.key} cx={x} cy={y} r={2} fill={color} />;
      })}
      {/* labels */}
      {!noLabels && angles.map((a, i) => {
        const lx = cx + Math.cos(a) * labelOffset;
        const ly = cy + Math.sin(a) * labelOffset;
        // Text anchor by angle position
        let anchor: 'start' | 'middle' | 'end' = 'middle';
        const cosA = Math.cos(a);
        if (cosA > 0.3) anchor = 'start';
        else if (cosA < -0.3) anchor = 'end';
        return (
          <text
            key={AXES[i].key}
            x={lx} y={ly}
            textAnchor={anchor}
            dominantBaseline="middle"
            fill="rgba(220,230,240,0.85)"
            fontSize={Math.max(7, size * 0.065)}
            fontFamily="monospace"
            fontWeight={700}
          >
            {AXES[i].label}
          </text>
        );
      })}
    </svg>
  );
};

export default RadarChart;
