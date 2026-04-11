import React, { useRef, useState, useEffect, useCallback } from 'react';
import { parseKSH, Chart } from '@/lib/kshParser';
import JSZip from 'jszip';
import { Button } from '@/components/ui/button';
import { getAllCachedCharts, cacheChart, deleteCachedChart, CachedChart } from '@/lib/chartCache';
import SettingsMenu from './SettingsMenu';
import { GameSettings, loadSettings } from '@/lib/settings';
import { Settings, Download, Trash2, Search, RefreshCw, HardDrive } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';

interface SongSelectProps {
  onStartGame: (chart: Chart, audioFile: File | null) => void;
}

interface LoadedChart {
  chart: Chart;
  audioFile: File | null;
  fileName: string;
  source: 'local' | 'ksm' | 'cached';
  id?: string;
}

type MenuTab = 'local' | 'ksm' | 'cached';

interface KSMChart {
  id: string;
  title: string;
  artist: string;
  difficulty: string;
  level: number;
  bpm: string;
  downloadUrl: string;
  jacketUrl?: string;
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
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
--
0000|00|0-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|o-
--
0000|00|-0
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-o
--
0000|00|0o
0000|00|:n
0000|00|:l
0000|00|:h
0000|00|od
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-0
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-o
0000|00|--
0000|00|--
0000|00|--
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
1000|00|--
0000|00|--
0000|00|--
0000|00|--
0010|00|--
0000|00|--
0000|00|--
0000|00|--
0100|00|--
0000|00|--
0000|00|--
0000|00|--
0001|00|--
0000|00|--
0000|00|--
0000|00|--
--
0000|10|--
0000|00|--
0000|00|--
0000|00|--
0000|10|--
0000|00|--
0000|00|--
0000|00|--
0000|01|--
0000|00|--
0000|00|--
0000|00|--
0000|01|--
0000|00|--
0000|00|--
0000|00|--
--
1000|00|--
0000|00|--
0010|00|--
0000|00|--
0000|10|--
0000|10|--
0000|10|--
0000|10|--
0000|10|--
0000|10|--
0000|10|--
0000|00|--
1111|00|--
0000|00|--
0000|00|--
0000|00|--
--
`;

const LASER_DEBUG_KSH = `title=Laser Debug
artist=Debug
t=120
beat=4/4
level=1
difficulty=NOV
m=
o=0
--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
--
0000|00|0-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|A-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|S-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|o-
0000|00|:-
0000|00|:-
0000|00|:-
--
0000|00|V-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|0-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
--
0000|00|o-
0000|00|--
0000|00|--
0000|00|--
0000|00|0-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|o-
0000|00|--
0000|00|0-
0000|00|:-
0000|00|o-
0000|00|--
0000|00|0-
0000|00|o-
--
0000|00|0-
0000|00|o-
0000|00|0-
0000|00|o-
0000|00|0-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|:-
0000|00|o-
--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
--
0000|00|-0
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-A
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-S
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-o
0000|00|-:
0000|00|-:
0000|00|-:
--
0000|00|-V
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-0
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
--
0000|00|-o
0000|00|--
0000|00|--
0000|00|--
0000|00|-0
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-o
0000|00|--
0000|00|-0
0000|00|-:
0000|00|-o
0000|00|--
0000|00|-0
0000|00|-o
--
0000|00|-0
0000|00|-o
0000|00|-0
0000|00|-o
0000|00|-0
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-:
0000|00|-o
--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
0000|00|--
--
0000|00|00
0000|00|::
0000|00|::
0000|00|::
0000|00|Ao
0000|00|::
0000|00|::
0000|00|::
0000|00|S0
0000|00|::
0000|00|::
0000|00|::
0000|00|oA
0000|00|::
0000|00|::
0000|00|::
--
0000|00|0S
0000|00|::
0000|00|::
0000|00|::
0000|00|::
0000|00|::
0000|00|::
0000|00|::
0000|00|o0
0000|00|::
0000|00|::
0000|00|::
0000|00|::
0000|00|::
0000|00|::
0000|00|::
--
0000|00|0o
0000|00|o0
0000|00|0o
0000|00|o0
0000|00|0o
0000|00|::
0000|00|::
0000|00|::
0000|00|::
0000|00|::
0000|00|::
0000|00|::
0000|00|::
0000|00|::
0000|00|::
0000|00|oo
--
`;

const SongSelect: React.FC<SongSelectProps> = ({ onStartGame }) => {
  const [charts, setCharts] = useState<LoadedChart[]>([]);
  const [cachedCharts, setCachedCharts] = useState<CachedChart[]>([]);
  const [selectedIdx, setSelectedIdx] = useState<number>(-1);
  const [activeTab, setActiveTab] = useState<MenuTab>('local');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<GameSettings>(loadSettings());
  const [ksmSearch, setKsmSearch] = useState('');
  const [ksmAllCharts, setKsmAllCharts] = useState<KSMChart[]>([]);
  const [ksmResults, setKsmResults] = useState<KSMChart[]>([]);
  const [ksmLoading, setKsmLoading] = useState(false);
  const [ksmDownloading, setKsmDownloading] = useState<string | null>(null);
  const [ksmFetched, setKsmFetched] = useState(false);
  const [ksmCurrentPage, setKsmCurrentPage] = useState(1);
  const [ksmLastPage, setKsmLastPage] = useState(1);
  const [ksmTotal, setKsmTotal] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Load cached charts on mount
  useEffect(() => {
    loadCachedCharts();
  }, []);

  const loadCachedCharts = async () => {
    try {
      const cached = await getAllCachedCharts();
      setCachedCharts(cached);
    } catch (err) {
      console.error('Failed to load cached charts:', err);
    }
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    const kshFiles: File[] = [];
    let audioFile: File | null = null;
    const zipFiles: File[] = [];

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f.name.endsWith('.ksh')) kshFiles.push(f);
      else if (f.name.endsWith('.zip')) zipFiles.push(f);
      else if (f.type.startsWith('audio/') || f.name.match(/\.(ogg|mp3|wav|m4a|flac)$/i)) {
        audioFile = f;
      }
    }

    // Process ZIP files
    for (const zipFile of zipFiles) {
      try {
        const zip = await JSZip.loadAsync(zipFile);
        let zipAudio: File | null = null;
        const zipKshContents: { name: string; content: string }[] = [];

        for (const [path, entry] of Object.entries(zip.files)) {
          if (entry.dir) continue;
          const name = path.split('/').pop() || path;
          if (name.endsWith('.ksh')) {
            const content = await entry.async('string');
            zipKshContents.push({ name, content });
          } else if (name.match(/\.(ogg|mp3|wav|m4a|flac)$/i)) {
            const blob = await entry.async('blob');
            zipAudio = new File([blob], name, { type: `audio/${name.split('.').pop()}` });
          }
        }

        for (const { name, content } of zipKshContents) {
          try {
            const chart = parseKSH(content);
            setCharts(prev => [...prev, { chart, audioFile: zipAudio, fileName: name, source: 'local' }]);
          } catch (err) {
            console.error(`Failed to parse KSH from zip: ${name}`, err);
          }
        }
      } catch (err) {
        console.error('Failed to read ZIP:', err);
      }
    }

    // Process standalone KSH files
    kshFiles.forEach(f => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const content = ev.target?.result as string;
        try {
          const chart = parseKSH(content);
          setCharts(prev => [...prev, { chart, audioFile, fileName: f.name, source: 'local' }]);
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

  const handlePlayLaserDebug = () => {
    const chart = parseKSH(LASER_DEBUG_KSH);
    onStartGame(chart, null);
  };

  const handlePlayCached = (cached: CachedChart) => {
    const audioBlob = cached.audioBlob ? new File([cached.audioBlob], 'audio.ogg', { type: 'audio/ogg' }) : null;
    onStartGame(cached.chart, audioBlob);
  };

  const handleDeleteCached = async (id: string) => {
    await deleteCachedChart(id);
    loadCachedCharts();
  };

  // Fetch charts from Nautica with pagination
  const fetchNauticaPage = async (page: number, append: boolean = false) => {
    setKsmLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('ksm-proxy', {
        body: { action: 'search', query: '', page },
      });
      if (error) throw error;
      if (data?.charts) {
        const newCharts = append 
          ? [...ksmAllCharts, ...data.charts]
          : data.charts;
        setKsmAllCharts(newCharts);
        setKsmFetched(true);
        if (data.pagination) {
          setKsmCurrentPage(data.pagination.currentPage);
          setKsmLastPage(data.pagination.lastPage);
          setKsmTotal(data.pagination.total);
        }
        filterCharts(newCharts, ksmSearch);
      }
    } catch (err) {
      console.error('Nautica fetch failed:', err);
      if (!append) {
        setKsmAllCharts([]);
        setKsmResults([]);
      }
    } finally {
      setKsmLoading(false);
    }
  };

  const fetchLatestCharts = () => fetchNauticaPage(1, false);

  const loadMoreCharts = () => {
    if (ksmCurrentPage < ksmLastPage) {
      fetchNauticaPage(ksmCurrentPage + 1, true);
    }
  };

  // Client-side filtering
  const filterCharts = (charts: KSMChart[], query: string) => {
    if (!query.trim()) {
      setKsmResults(charts);
      return;
    }
    const q = query.toLowerCase();
    setKsmResults(charts.filter(c =>
      c.title.toLowerCase().includes(q) ||
      c.artist.toLowerCase().includes(q)
    ));
  };

  // Handle search input
  const handleSearch = () => {
    if (!ksmFetched) {
      fetchLatestCharts();
    } else {
      filterCharts(ksmAllCharts, ksmSearch);
    }
  };

  // Update filter as user types (only if already fetched)
  useEffect(() => {
    if (ksmFetched) {
      filterCharts(ksmAllCharts, ksmSearch);
    }
  }, [ksmSearch]);

  const downloadKSMChart = async (ksmChart: KSMChart) => {
    setKsmDownloading(ksmChart.id);
    try {
      const { data, error } = await supabase.functions.invoke('ksm-proxy', {
        body: { action: 'download', chartId: ksmChart.id },
      });
      if (error) throw error;

      if (data?.kshContent) {
        const chart = parseKSH(data.kshContent);
        
        // Cache the chart
        const cached: CachedChart = {
          id: ksmChart.id,
          kshContent: data.kshContent,
          chart,
          title: chart.meta.title || ksmChart.title,
          artist: chart.meta.artist || ksmChart.artist,
          difficulty: chart.meta.difficulty || ksmChart.difficulty,
          level: chart.meta.level || ksmChart.level,
          bpm: chart.meta.bpm || ksmChart.bpm,
          cachedAt: Date.now(),
          sourceUrl: ksmChart.downloadUrl,
          jacketUrl: ksmChart.jacketUrl,
        };

        if (data.audioData) {
          const audioBytes = Uint8Array.from(atob(data.audioData), c => c.charCodeAt(0));
          cached.audioBlob = new Blob([audioBytes], { type: 'audio/ogg' });
        }

        await cacheChart(cached);
        await loadCachedCharts();
      }
    } catch (err) {
      console.error('KSM download failed:', err);
    } finally {
      setKsmDownloading(null);
    }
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

  const displayCharts = activeTab === 'cached' 
    ? cachedCharts.map(c => ({ chart: c.chart, audioFile: null, fileName: c.title, source: 'cached' as const, id: c.id }))
    : charts;

  return (
    <div className="min-h-screen flex flex-col items-center p-8"
      style={{ background: 'linear-gradient(135deg, #06060e 0%, #0d0d20 50%, #0a0a18 100%)' }}>
      
      {/* Header */}
      <div className="w-full max-w-2xl flex items-center justify-between mb-8">
        <div>
          <h1 className="text-4xl font-black tracking-widest"
            style={{
              background: 'linear-gradient(90deg, #00BBFF, #FF00AA)',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent',
            }}>
            SDVX WEB
          </h1>
          <p className="text-xs tracking-[0.3em] mt-1" style={{ color: '#445' }}>
            SOUND VOLTEX INSPIRED RHYTHM GAME
          </p>
        </div>
        <button
          onClick={() => setSettingsOpen(true)}
          className="p-3 rounded-lg hover:bg-white/5 transition-colors"
          style={{ border: '1px solid #222' }}
        >
          <Settings className="w-5 h-5" style={{ color: '#667' }} />
        </button>
      </div>

      {/* Controls info */}
      <div className="mb-6 flex gap-3 items-center flex-wrap justify-center">
        <div className="flex gap-1">
          {settings.keyBindings.knobLeft.map((k, i) => (
            <div key={`kl-${i}`} className="w-7 h-7 rounded border flex items-center justify-center text-xs font-bold"
              style={{ borderColor: '#004466', color: '#00BBFF', background: '#001122' }}>
              {k.toUpperCase()}
            </div>
          ))}
        </div>
        <span className="text-[10px]" style={{ color: '#00BBFF' }}>L-KNOB</span>
        <div className="flex gap-1">
          {settings.keyBindings.bt.map((k, i) => (
            <div key={`bt-${i}`} className="w-7 h-7 rounded border flex items-center justify-center text-xs font-bold"
              style={{ borderColor: '#334', color: '#AAB', background: '#111' }}>
              {k.toUpperCase()}
            </div>
          ))}
        </div>
        <span className="text-[10px]" style={{ color: '#556' }}>BT</span>
        <div className="flex gap-1">
          {settings.keyBindings.fx.map((k, i) => (
            <div key={`fx-${i}`} className="w-7 h-7 rounded border flex items-center justify-center text-xs font-bold"
              style={{ borderColor: '#643', color: '#FA4', background: '#211' }}>
              {k.toUpperCase()}
            </div>
          ))}
        </div>
        <span className="text-[10px]" style={{ color: '#556' }}>FX</span>
        <div className="flex gap-1">
          {settings.keyBindings.knobRight.map((k, i) => (
            <div key={`kr-${i}`} className="w-7 h-7 rounded border flex items-center justify-center text-xs font-bold"
              style={{ borderColor: '#440044', color: '#FF00AA', background: '#110011' }}>
              {k.toUpperCase()}
            </div>
          ))}
        </div>
        <span className="text-[10px]" style={{ color: '#FF00AA' }}>R-KNOB</span>
      </div>

      {/* Tab navigation */}
      <div className="w-full max-w-2xl flex gap-1 mb-6">
        {[
          { id: 'local' as MenuTab, label: 'Local Import', icon: null },
          { id: 'ksm' as MenuTab, label: 'Nautica', icon: <Download className="w-3.5 h-3.5" /> },
          { id: 'cached' as MenuTab, label: `Cached (${cachedCharts.length})`, icon: <HardDrive className="w-3.5 h-3.5" /> },
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => { setActiveTab(tab.id); setSelectedIdx(-1); }}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-bold tracking-wider transition-all"
            style={{
              background: activeTab === tab.id ? '#00BBFF15' : 'transparent',
              color: activeTab === tab.id ? '#00BBFF' : '#556',
              border: `1px solid ${activeTab === tab.id ? '#00BBFF22' : '#1a1a1a'}`,
            }}
          >
            {tab.icon}
            {tab.label}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className="w-full max-w-2xl">
        {activeTab === 'local' && (
          <>
            <div className="mb-6 flex flex-col items-center gap-4">
              <input
                ref={fileInputRef}
                type="file"
                accept=".ksh,.zip,.ogg,.mp3,.wav,.m4a,.flac"
                multiple
                onChange={handleFileImport}
                className="hidden"
              />
              <Button
                onClick={() => fileInputRef.current?.click()}
                className="px-8 py-3 rounded-lg font-bold tracking-wider"
                style={{ background: 'linear-gradient(135deg, #00BBFF, #0088CC)', border: 'none', color: '#FFF' }}
              >
                IMPORT .KSH / .ZIP CHART
              </Button>
              <p className="text-xs" style={{ color: '#445' }}>
                Select .ksh, .zip chart packages, or audio files
              </p>
            </div>

            {charts.length > 0 && (
              <div className="mb-6">
                <h2 className="text-sm font-bold mb-3 tracking-wider" style={{ color: '#778' }}>LOADED CHARTS</h2>
                <div className="flex flex-col gap-2">
                  {charts.map((c, i) => (
                    <ChartCard
                      key={i}
                      title={c.chart.meta.title || c.fileName}
                      artist={c.chart.meta.artist}
                      difficulty={c.chart.meta.difficulty}
                      level={c.chart.meta.level}
                      bpm={c.chart.meta.bpm}
                      noteCount={c.chart.notes.length}
                      hasAudio={!!c.audioFile}
                      selected={selectedIdx === i}
                      onClick={() => setSelectedIdx(i)}
                      getDiffColor={getDiffColor}
                    />
                  ))}
                </div>
                {selectedIdx >= 0 && selectedIdx < charts.length && (
                  <Button
                    onClick={() => onStartGame(charts[selectedIdx].chart, charts[selectedIdx].audioFile)}
                    className="w-full mt-4 py-3 font-bold tracking-wider"
                    style={{ background: 'linear-gradient(135deg, #FF00AA, #CC0088)', border: 'none', color: '#FFF' }}
                  >
                    START GAME
                  </Button>
                )}
              </div>
            )}
          </>
        )}

        {activeTab === 'ksm' && (
          <>
            <div className="flex gap-2 mb-4">
              <input
                type="text"
                value={ksmSearch}
                onChange={e => setKsmSearch(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSearch()}
                placeholder="Filter charts by title or artist..."
                className="flex-1 px-4 py-2.5 rounded-lg text-sm"
                style={{ background: '#111', border: '1px solid #222', color: '#FFF', outline: 'none' }}
              />
              <Button
                onClick={handleSearch}
                disabled={ksmLoading}
                className="px-4 py-2.5"
                style={{ background: '#00BBFF22', color: '#00BBFF', border: '1px solid #00BBFF33' }}
              >
                {ksmLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              </Button>
            </div>

            {!ksmFetched && (
              <div className="flex justify-center mb-6">
                <Button
                  onClick={fetchLatestCharts}
                  disabled={ksmLoading}
                  className="px-6 py-2.5 font-bold tracking-wider text-sm"
                  style={{ background: 'linear-gradient(135deg, #00BBFF, #0088CC)', border: 'none', color: '#FFF' }}
                >
                  {ksmLoading ? <RefreshCw className="w-4 h-4 animate-spin mr-2" /> : null}
                  CHECK LATEST CHARTS
                </Button>
              </div>
            )}

            {ksmFetched && (
              <div className="flex justify-between items-center mb-4">
                <p className="text-xs" style={{ color: '#556' }}>
                  {ksmResults.length} chart{ksmResults.length !== 1 ? 's' : ''}{ksmSearch ? ` matching "${ksmSearch}"` : ''}
                </p>
                <Button
                  onClick={fetchLatestCharts}
                  disabled={ksmLoading}
                  className="px-3 py-1.5 text-xs"
                  style={{ background: 'transparent', color: '#556', border: '1px solid #222' }}
                >
                  {ksmLoading ? <RefreshCw className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                </Button>
              </div>
            )}

            {ksmResults.length > 0 ? (
              <div className="flex flex-col gap-2">
                {ksmResults.map(chart => (
                  <div
                    key={chart.id}
                    className="flex items-center justify-between p-4 rounded-lg"
                    style={{ background: 'rgba(20, 20, 40, 0.6)', border: '1px solid #222' }}
                  >
                    <div>
                      <div className="font-bold text-white text-sm">{chart.title}</div>
                      <div className="text-xs mt-1" style={{ color: '#889' }}>{chart.artist}</div>
                      <div className="text-xs mt-1" style={{ color: '#556' }}>
                        {chart.bpm ? `${chart.bpm} BPM · ` : ''}{Array.isArray(chart.difficulty) ? chart.difficulty.map((d: any) => `Lv.${d.level}`).join(', ') : `${chart.difficulty} Lv.${chart.level}`}
                      </div>
                    </div>
                    <Button
                      onClick={() => downloadKSMChart(chart)}
                      disabled={ksmDownloading === chart.id}
                      className="px-4 py-2 text-xs"
                      style={{ background: '#00FF8822', color: '#00FF88', border: '1px solid #00FF8833' }}
                    >
                      {ksmDownloading === chart.id ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                    </Button>
                  </div>
                ))}
                {ksmCurrentPage < ksmLastPage && !ksmSearch && (
                  <Button
                    onClick={loadMoreCharts}
                    disabled={ksmLoading}
                    className="w-full mt-3 py-2.5 font-bold tracking-wider text-xs"
                    style={{ background: '#00BBFF11', color: '#00BBFF', border: '1px solid #00BBFF22' }}
                  >
                    {ksmLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin mr-2" /> : null}
                    LOAD MORE (page {ksmCurrentPage}/{ksmLastPage} · {ksmAllCharts.length}/{ksmTotal} charts)
                  </Button>
                )}
              </div>
            ) : ksmFetched ? (
              <div className="text-center py-12">
                <p className="text-sm" style={{ color: '#556' }}>
                  No charts found{ksmSearch ? ` matching "${ksmSearch}"` : ''}.
                </p>
              </div>
            ) : (
              <div className="text-center py-12">
                <p className="text-sm" style={{ color: '#556' }}>
                  Press "Check Latest Charts" or enter a search term to browse Nautica charts.
                </p>
                <p className="text-xs mt-2" style={{ color: '#334' }}>
                  Downloaded charts will be cached for offline play.
                </p>
              </div>
            )}
          </>
        )}

        {activeTab === 'cached' && (
          <>
            {cachedCharts.length > 0 ? (
              <div className="flex flex-col gap-2">
                {cachedCharts.map((c, i) => (
                  <div key={c.id} className="flex items-center gap-2">
                    <div className="flex-1">
                      <ChartCard
                        title={c.title}
                        artist={c.artist}
                        difficulty={c.difficulty}
                        level={c.level}
                        bpm={c.bpm}
                        noteCount={c.chart.notes.length}
                        hasAudio={!!c.audioBlob}
                        selected={selectedIdx === i}
                        onClick={() => setSelectedIdx(i)}
                        getDiffColor={getDiffColor}
                      />
                    </div>
                    <button
                      onClick={() => handleDeleteCached(c.id)}
                      className="p-2 rounded hover:bg-red-500/10 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" style={{ color: '#FF4444' }} />
                    </button>
                  </div>
                ))}
                {selectedIdx >= 0 && selectedIdx < cachedCharts.length && (
                  <Button
                    onClick={() => handlePlayCached(cachedCharts[selectedIdx])}
                    className="w-full mt-4 py-3 font-bold tracking-wider"
                    style={{ background: 'linear-gradient(135deg, #FF00AA, #CC0088)', border: 'none', color: '#FFF' }}
                  >
                    START GAME
                  </Button>
                )}
              </div>
            ) : (
              <div className="text-center py-12">
                <HardDrive className="w-8 h-8 mx-auto mb-3" style={{ color: '#334' }} />
                <p className="text-sm" style={{ color: '#556' }}>No cached charts yet.</p>
                <p className="text-xs mt-1" style={{ color: '#334' }}>
                  Download charts from KSM.dev or import local files.
                </p>
              </div>
            )}
          </>
        )}
      </div>

      {/* Demo buttons */}
      <div className="mt-8 flex flex-col items-center gap-2">
        <button
          onClick={handlePlayDemo}
          className="text-xs underline transition-colors"
          style={{ color: '#556' }}
          onMouseOver={(e) => (e.currentTarget.style.color = '#AAB')}
          onMouseOut={(e) => (e.currentTarget.style.color = '#556')}
        >
          Play Demo Chart (no audio)
        </button>
        <button
          onClick={handlePlayLaserDebug}
          className="text-xs underline transition-colors"
          style={{ color: '#00BBFF55' }}
          onMouseOver={(e) => (e.currentTarget.style.color = '#00BBFF')}
          onMouseOut={(e) => (e.currentTarget.style.color = '#00BBFF55')}
        >
          Play Laser Debug Chart (no audio)
        </button>
      </div>

      <SettingsMenu
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSettingsChange={setSettings}
      />
    </div>
  );
};

// Reusable chart card
const ChartCard: React.FC<{
  title: string;
  artist: string;
  difficulty: string;
  level: number;
  bpm: string;
  noteCount: number;
  hasAudio: boolean;
  selected: boolean;
  onClick: () => void;
  getDiffColor: (diff: string) => string;
}> = ({ title, artist, difficulty, level, bpm, noteCount, hasAudio, selected, onClick, getDiffColor }) => (
  <button
    onClick={onClick}
    className="w-full text-left p-4 rounded-lg transition-all"
    style={{
      background: selected ? 'rgba(0, 187, 255, 0.1)' : 'rgba(20, 20, 40, 0.6)',
      border: `1px solid ${selected ? '#00BBFF44' : '#222'}`,
    }}
  >
    <div className="flex justify-between items-start">
      <div>
        <div className="font-bold text-white text-sm">{title}</div>
        <div className="text-xs mt-1" style={{ color: '#889' }}>{artist}</div>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-xs font-bold px-2 py-0.5 rounded"
          style={{ background: getDiffColor(difficulty) + '22', color: getDiffColor(difficulty) }}>
          {difficulty || 'NOV'}
        </span>
        <span className="text-xs font-bold" style={{ color: getDiffColor(difficulty) }}>
          Lv.{level}
        </span>
      </div>
    </div>
    <div className="text-xs mt-2" style={{ color: '#556' }}>
      {noteCount} notes · {bpm} BPM{hasAudio ? ' · 🎵 Audio' : ''}
    </div>
  </button>
);

export default SongSelect;
