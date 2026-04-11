import React from 'react';
import { GameState, calculateScore, calculateExScore, getGrade } from '@/lib/gameEngine';
import { Chart } from '@/lib/kshParser';
import { Button } from '@/components/ui/button';

interface ResultScreenProps {
  state: GameState;
  chart: Chart;
  onReplay: () => void;
  onBack: () => void;
}

const ResultScreen: React.FC<ResultScreenProps> = ({ state, chart, onReplay, onBack }) => {
  const score = calculateScore(state, chart.notes.length);
  const grade = getGrade(score);
  const exScore = calculateExScore(state);
  const maxExScore = chart.notes.length * 2;
  const isHardGauge = state.gaugeType !== 'EFFECTIVE';
  const cleared = isHardGauge ? state.gauge > 0 : state.gauge >= 70;

  const gradeColors: Record<string, string> = {
    'S': '#FFD700', 'AAA+': '#FFD700', 'AAA': '#FFD700',
    'AA+': '#FF8800', 'AA': '#FF8800',
    'A+': '#00CC66', 'A': '#00CC66',
    'B': '#4488FF', 'C': '#AA88FF', 'D': '#888',
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-8"
      style={{ background: 'linear-gradient(135deg, #06060e 0%, #0d0d20 50%, #0a0a18 100%)' }}>
      
      {/* Clear/Fail */}
      <div className="mb-6 text-center">
        <div className="text-3xl font-black tracking-[0.5em] mb-2"
          style={{ color: cleared ? '#00FF88' : '#FF2244' }}>
          {cleared ? 'TRACK COMPLETE' : 'TRACK CRASH'}
        </div>
        <div className="text-sm" style={{ color: '#667' }}>
          {chart.meta.title} — {chart.meta.artist}
        </div>
      </div>

      {/* Grade */}
      <div className="text-8xl font-black mb-8"
        style={{
          color: gradeColors[grade] || '#888',
          textShadow: `0 0 40px ${gradeColors[grade] || '#888'}44`,
        }}>
        {grade}
      </div>

      {/* Score */}
      <div className="text-4xl font-mono font-bold mb-8" style={{ color: '#FFF' }}>
        {score.toString().padStart(8, '0')}
      </div>

      {/* Judgments */}
      <div className="grid grid-cols-2 gap-x-12 gap-y-3 mb-8">
        {[
          { label: 'S-CRITICAL', value: state.judgments['S-CRITICAL'], color: '#FFFF00' },
          { label: 'CRITICAL', value: state.judgments['CRITICAL'], color: '#FFD700' },
          { label: 'NEAR', value: state.judgments['NEAR'], color: '#AA88FF' },
          { label: 'ERROR', value: state.judgments['ERROR'], color: '#FF2222' },
        ].map(j => (
          <div key={j.label} className="flex justify-between gap-8 items-center">
            <span className="text-sm font-bold" style={{ color: j.color }}>{j.label}</span>
            <span className="text-lg font-mono" style={{ color: '#FFF' }}>{j.value}</span>
          </div>
        ))}
      </div>

      {/* Stats */}
      <div className="flex gap-8 mb-10 text-center">
        <div>
          <div className="text-2xl font-bold" style={{ color: '#FFD700' }}>{state.maxCombo}</div>
          <div className="text-xs" style={{ color: '#556' }}>MAX CHAIN</div>
        </div>
        <div>
          <div className="text-2xl font-bold" style={{ color: '#00BBFF' }}>{exScore} / {maxExScore}</div>
          <div className="text-xs" style={{ color: '#556' }}>EX SCORE</div>
        </div>
        <div>
          <div className="text-2xl font-bold" style={{ color: state.gauge >= 70 ? '#00FF88' : '#FF4444' }}>
            {Math.floor(state.gauge)}%
          </div>
          <div className="text-xs" style={{ color: '#556' }}>{state.gaugeType}</div>
        </div>
      </div>

      {/* Actions */}
      <div className="flex gap-4">
        <Button onClick={onReplay}
          className="px-8 py-3 font-bold tracking-wider"
          style={{ background: 'linear-gradient(135deg, #FF00AA, #CC0088)', border: 'none', color: '#FFF' }}>
          RETRY
        </Button>
        <Button onClick={onBack} variant="outline"
          className="px-8 py-3 font-bold tracking-wider"
          style={{ borderColor: '#334', color: '#AAB', background: 'transparent' }}>
          SONG SELECT
        </Button>
      </div>
    </div>
  );
};

export default ResultScreen;
