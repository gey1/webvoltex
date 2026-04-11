import React, { useRef, useState } from 'react';
import { parseKSH, Chart } from '@/lib/kshParser';
import { Button } from '@/components/ui/button';

interface SongSelectProps {
  onStartGame: (chart: Chart, audioFile: File | null) => void;
}

interface LoadedChart {
  chart: Chart;
  audioFile: File | null;
  fileName: string;
}

const DEMO_KSH = `title=Demo Chart
artist=Lovable
t=150
beat=4/4
level=3
difficulty=NOV
m=
o=0
--
1000|00|--
0000|00|--
0000|00|--
0000|00|--
0100|00|--
0000|00|--
0000|00|--
0000|00|--
0010|00|--
0000|00|--
0000|00|--
0000|00|--
0001|00|--
0000|00|--
0000|00|--
0000|00|--
--
1001|00|--
0000|00|--
0110|00|--
0000|00|--
1001|00|--
0000|00|--
0110|00|--
0000|00|--
1001|00|--
0000|00|--
0110|00|--
0000|00|--
0000|00|--
0000|00|--
0000|20|--
0000|00|--
--
1010|00|--
0000|00|--
0101|00|--
0000|00|--
1010|00|--
0000|00|--
0101|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
1111|00|--
0000|00|--
0000|00|--
0000|00|--
--
1000|00|--
0100|00|--
0010|00|--
0001|00|--
0010|00|--
0100|00|--
1000|00|--
0000|00|--
0000|22|--
0000|00|--
0000|00|--
0000|00|--
1111|00|--
0000|00|--
0000|00|--
0000|00|--
--
`;

const SongSelect: React.FC<SongSelectProps> = ({ onStartGame }) => {
  const [charts, setCharts] = useState<LoadedChart[]>([]);
  const [selectedIdx, setSelectedIdx] = useState<number>(-1);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    const kshFiles: File[] = [];
    let audioFile: File | null = null;

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f.name.endsWith('.ksh')) kshFiles.push(f);
      else if (f.type.startsWith('audio/') || f.name.match(/\.(ogg|mp3|wav|m4a|flac)$/i)) {
        audioFile = f;
      }
    }

    kshFiles.forEach(f => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const content = ev.target?.result as string;
        try {
          const chart = parseKSH(content);
          setCharts(prev => [...prev, { chart, audioFile, fileName: f.name }]);
        } catch (err) {
          console.error('Failed to parse KSH:', err);
        }
      };
      reader.readAsText(f);
    });
  };

  const handlePlayDemo = () => {
    const chart = parseKSH(DEMO_KSH);
    onStartGame(chart, null);
  };

  const getDiffColor = (diff: string) => {
    switch (diff.toUpperCase()) {
      case 'NOV': return '#4488FF';
      case 'ADV': return '#FFAA00';
      case 'EXH': return '#FF4444';
      case 'MXM': case 'INF': case 'GRV': case 'HVN': case 'VVD': return '#FF00FF';
      default: return '#AAAACC';
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-8"
      style={{ background: 'linear-gradient(135deg, #06060e 0%, #0d0d20 50%, #0a0a18 100%)' }}>
      
      {/* Title */}
      <div className="mb-12 text-center">
        <h1 className="text-5xl font-black tracking-widest mb-2"
          style={{ 
            background: 'linear-gradient(90deg, #00BBFF, #FF00AA)',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
          }}>
          SDVX WEB
        </h1>
        <p className="text-sm tracking-[0.3em]" style={{ color: '#667' }}>
          SOUND VOLTEX INSPIRED RHYTHM GAME
        </p>
      </div>

      {/* Controls info */}
      <div className="mb-8 flex gap-3 items-center">
        <div className="flex gap-1">
          {['D', 'F', 'J', 'K'].map(k => (
            <div key={k} className="w-8 h-8 rounded border flex items-center justify-center text-xs font-bold"
              style={{ borderColor: '#334', color: '#AAB', background: '#111' }}>
              {k}
            </div>
          ))}
        </div>
        <span className="text-xs" style={{ color: '#556' }}>BT</span>
        <div className="w-px h-6" style={{ background: '#334' }} />
        <div className="flex gap-1">
          {['C', 'M'].map(k => (
            <div key={k} className="w-8 h-8 rounded border flex items-center justify-center text-xs font-bold"
              style={{ borderColor: '#643', color: '#FA4', background: '#211' }}>
              {k}
            </div>
          ))}
        </div>
        <span className="text-xs" style={{ color: '#556' }}>FX</span>
      </div>

      {/* Import */}
      <div className="mb-8 flex flex-col items-center gap-4">
        <input
          ref={fileInputRef}
          type="file"
          accept=".ksh,.ogg,.mp3,.wav,.m4a,.flac"
          multiple
          onChange={handleFileImport}
          className="hidden"
        />
        <Button
          onClick={() => fileInputRef.current?.click()}
          className="px-8 py-3 rounded-lg font-bold tracking-wider"
          style={{
            background: 'linear-gradient(135deg, #00BBFF, #0088CC)',
            border: 'none',
            color: '#FFF',
          }}
        >
          IMPORT .KSH CHART
        </Button>
        <p className="text-xs" style={{ color: '#445' }}>
          Select .ksh file(s) and optionally an audio file
        </p>
      </div>

      {/* Chart list */}
      {charts.length > 0 && (
        <div className="w-full max-w-md mb-6">
          <h2 className="text-sm font-bold mb-3 tracking-wider" style={{ color: '#778' }}>
            LOADED CHARTS
          </h2>
          <div className="flex flex-col gap-2">
            {charts.map((c, i) => (
              <button
                key={i}
                onClick={() => setSelectedIdx(i)}
                className="w-full text-left p-4 rounded-lg transition-all"
                style={{
                  background: selectedIdx === i ? 'rgba(0, 187, 255, 0.1)' : 'rgba(20, 20, 40, 0.6)',
                  border: `1px solid ${selectedIdx === i ? '#00BBFF44' : '#222'}`,
                }}
              >
                <div className="flex justify-between items-start">
                  <div>
                    <div className="font-bold text-white text-sm">{c.chart.meta.title || c.fileName}</div>
                    <div className="text-xs mt-1" style={{ color: '#889' }}>{c.chart.meta.artist}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold px-2 py-0.5 rounded"
                      style={{ background: getDiffColor(c.chart.meta.difficulty) + '22', color: getDiffColor(c.chart.meta.difficulty) }}>
                      {c.chart.meta.difficulty || 'NOV'}
                    </span>
                    <span className="text-xs font-bold" style={{ color: getDiffColor(c.chart.meta.difficulty) }}>
                      Lv.{c.chart.meta.level}
                    </span>
                  </div>
                </div>
                <div className="text-xs mt-2" style={{ color: '#556' }}>
                  {c.chart.notes.length} notes · {c.chart.meta.bpm} BPM
                  {c.audioFile ? ' · 🎵 Audio loaded' : ''}
                </div>
              </button>
            ))}
          </div>
          {selectedIdx >= 0 && (
            <Button
              onClick={() => onStartGame(charts[selectedIdx].chart, charts[selectedIdx].audioFile)}
              className="w-full mt-4 py-3 font-bold tracking-wider"
              style={{
                background: 'linear-gradient(135deg, #FF00AA, #CC0088)',
                border: 'none',
                color: '#FFF',
              }}
            >
              START GAME
            </Button>
          )}
        </div>
      )}

      {/* Demo */}
      <button
        onClick={handlePlayDemo}
        className="text-xs underline transition-colors"
        style={{ color: '#556' }}
        onMouseOver={(e) => (e.currentTarget.style.color = '#AAB')}
        onMouseOut={(e) => (e.currentTarget.style.color = '#556')}
      >
        Play Demo Chart (no audio)
      </button>
    </div>
  );
};

export default SongSelect;
