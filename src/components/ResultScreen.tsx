import React, { useEffect, useState } from 'react';
import { GameState, calculateScore, calculateExScore, getGrade, getTotalObjects, CategoryJudgments } from '@/lib/gameEngine';
import { Chart } from '@/lib/kshParser';
import { Button } from '@/components/ui/button';
import { saveScore } from '@/lib/cloudCharts';
import { useAuth } from '@/hooks/useAuth';

interface ResultScreenProps {
  state: GameState;
  chart: Chart;
  cloudChartId?: string | null;
  onReplay: () => void;
  onBack: () => void;
}

const ResultScreen: React.FC<ResultScreenProps> = ({ state, chart, cloudChartId, onReplay, onBack }) => {
  const { user } = useAuth();
  const [scoreSaved, setScoreSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const totalObjects = getTotalObjects(state);
  const score = calculateScore(state, totalObjects);
  const grade = getGrade(score);
  const exScore = calculateExScore(state);
  const maxExScore = totalObjects * 2;
  const isHardGauge = state.gaugeType !== 'EFFECTIVE';
  const cleared = isHardGauge ? state.gauge > 0 : state.gauge >= 70;

  const meanDeviation = state.timingDeviations.length > 0
    ? state.timingDeviations.reduce((a, b) => a + b, 0) / state.timingDeviations.length
    : 0;

  // Auto-save score to cloud
  useEffect(() => {
    if (user && cloudChartId && !scoreSaved && !saving) {
      setSaving(true);
      saveScore(cloudChartId, state, chart).then(ok => {
        setScoreSaved(ok);
        setSaving(false);
      });
    }
  }, [user, cloudChartId]);

  const gradeColors: Record<string, string> = {
    'S': '#FFD700', 'AAA+': '#FFD700', 'AAA': '#FFD700',
    'AA+': '#FF8800', 'AA': '#FF8800',
    'A+': '#00CC66', 'A': '#00CC66',
    'B': '#4488FF', 'C': '#AA88FF', 'D': '#888',
  };

  const catTotal = (c: CategoryJudgments) => c['S-CRITICAL'] + c['CRITICAL'] + c['NEAR'] + c['ERROR'];

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-8"
      style={{ background: 'linear-gradient(135deg, #06060e 0%, #0d0d20 50%, #0a0a18 100%)' }}>

      {/* Clear/Fail */}
      <div className="mb-4 text-center">
        <div className="text-3xl font-black tracking-[0.5em] mb-2"
          style={{ color: cleared ? '#00FF88' : '#FF2244' }}>
          {cleared ? 'TRACK COMPLETE' : 'TRACK CRASH'}
        </div>
        <div className="text-sm" style={{ color: '#667' }}>
          {chart.meta.title} — {chart.meta.artist}
        </div>
        {saving && <div className="text-xs mt-1" style={{ color: '#00BBFF' }}>Saving score...</div>}
        {scoreSaved && <div className="text-xs mt-1" style={{ color: '#00FF88' }}>Score saved to cloud ✓</div>}
      </div>

      {/* Grade + Score row */}
      <div className="flex items-center gap-8 mb-6">
        <div className="text-8xl font-black"
          style={{
            color: gradeColors[grade] || '#888',
            textShadow: `0 0 40px ${gradeColors[grade] || '#888'}44`,
          }}>
          {grade}
        </div>
        <div>
          <div className="text-4xl font-mono font-bold" style={{ color: '#FFF' }}>
            {score.toString().padStart(8, '0')}
          </div>
          <div className="text-sm font-mono mt-1" style={{ color: '#889' }}>
            EX SCORE: <span style={{ color: '#FFD700' }}>{exScore}</span> / {maxExScore}
          </div>
        </div>
      </div>

      {/* Accuracy Table */}
      <div className="mb-6 w-full max-w-lg">
        <table className="w-full text-sm font-mono" style={{ borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid #334' }}>
              <th className="text-left py-2 px-3" style={{ color: '#889' }}></th>
              <th className="text-right py-2 px-2" style={{ color: '#FFFF00', fontSize: 10 }}>S-CRIT</th>
              <th className="text-right py-2 px-2" style={{ color: '#FFD700', fontSize: 10 }}>CRIT</th>
              <th className="text-right py-2 px-2" style={{ color: '#AA88FF', fontSize: 10 }}>NEAR</th>
              <th className="text-right py-2 px-2" style={{ color: '#FF2222', fontSize: 10 }}>ERROR</th>
              <th className="text-right py-2 px-2" style={{ color: '#889', fontSize: 10 }}>TOTAL</th>
            </tr>
          </thead>
          <tbody>
            {[
              { label: 'CHIP', data: state.chipJudgments, color: '#CCE0FF' },
              { label: 'LONG', data: state.longJudgments, color: '#FF8833' },
              { label: 'TSUMAMI', data: state.tsumamiJudgments, color: '#00BBFF' },
            ].map(row => (
              <tr key={row.label} style={{ borderBottom: '1px solid #1a1a2e' }}>
                <td className="py-2 px-3 font-bold" style={{ color: row.color }}>{row.label}</td>
                <td className="text-right py-2 px-2" style={{ color: '#FFF' }}>{row.data['S-CRITICAL']}</td>
                <td className="text-right py-2 px-2" style={{ color: '#FFF' }}>{row.data['CRITICAL']}</td>
                <td className="text-right py-2 px-2" style={{ color: '#FFF' }}>{row.data['NEAR']}</td>
                <td className="text-right py-2 px-2" style={{ color: '#FFF' }}>{row.data['ERROR']}</td>
                <td className="text-right py-2 px-2" style={{ color: '#889' }}>{catTotal(row.data)}</td>
              </tr>
            ))}
            <tr style={{ borderTop: '2px solid #334' }}>
              <td className="py-2 px-3 font-bold" style={{ color: '#AAB' }}>TOTAL</td>
              <td className="text-right py-2 px-2 font-bold" style={{ color: '#FFFF00' }}>{state.judgments['S-CRITICAL']}</td>
              <td className="text-right py-2 px-2 font-bold" style={{ color: '#FFD700' }}>{state.judgments['CRITICAL']}</td>
              <td className="text-right py-2 px-2 font-bold" style={{ color: '#AA88FF' }}>{state.judgments['NEAR']}</td>
              <td className="text-right py-2 px-2 font-bold" style={{ color: '#FF2222' }}>{state.judgments['ERROR']}</td>
              <td className="text-right py-2 px-2 font-bold" style={{ color: '#FFF' }}>{totalObjects}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* Stats row */}
      <div className="flex gap-8 mb-4 text-center">
        <div>
          <div className="text-2xl font-bold" style={{ color: '#FFD700' }}>{state.maxCombo}</div>
          <div className="text-xs" style={{ color: '#556' }}>MAX CHAIN</div>
        </div>
        <div>
          <div className="text-2xl font-bold" style={{ color: state.gauge >= 70 ? '#00FF88' : '#FF4444' }}>
            {Math.floor(state.gauge)}%
          </div>
          <div className="text-xs" style={{ color: '#556' }}>{state.gaugeType}</div>
        </div>
      </div>

      {/* Early/Late + Mean Deviation */}
      <div className="flex gap-8 mb-8 text-center">
        <div>
          <div className="text-lg font-bold" style={{ color: '#5599FF' }}>{state.earlyCount}</div>
          <div className="text-xs" style={{ color: '#556' }}>EARLY</div>
        </div>
        <div>
          <div className="text-lg font-bold" style={{ color: '#FF8855' }}>{state.lateCount}</div>
          <div className="text-xs" style={{ color: '#556' }}>LATE</div>
        </div>
        <div>
          <div className="text-lg font-bold" style={{ color: meanDeviation < 0 ? '#5599FF' : '#FF8855' }}>
            {meanDeviation >= 0 ? '+' : ''}{meanDeviation.toFixed(1)}ms
          </div>
          <div className="text-xs" style={{ color: '#556' }}>MEAN OFFSET</div>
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
