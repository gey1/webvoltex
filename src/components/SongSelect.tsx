import React, { useRef, useState, useEffect, useCallback } from 'react';
import { parseKSH, Chart } from '@/lib/kshParser';
import JSZip from 'jszip';
import { Button } from '@/components/ui/button';
import { getAllCachedCharts, cacheChart, deleteCachedChart, CachedChart } from '@/lib/chartCache';
import SettingsMenu from './SettingsMenu';
import { GameSettings, loadSettings } from '@/lib/settings';
import { Settings, Download, Trash2, Search, RefreshCw, HardDrive, Cloud, Upload, LogIn, LogOut, ArrowUpDown, ChevronDown } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import {
  CloudChart, CloudScore, SortField, SortDir,
  getCloudCharts, getMyScores, saveChartToCloud, deleteCloudChart,
  parseCloudChart, sortCloudCharts,
} from '@/lib/cloudCharts';
import { useNavigate } from 'react-router-dom';

interface SongSelectProps {
  onStartGame: (chart: Chart, audioFile: File | null, chartId?: string, jacketUrl?: string) => void;
}

interface LoadedChart {
  chart: Chart;
  audioFile: File | null;
  fileName: string;
  source: 'local' | 'ksm' | 'cached';
  id?: string;
  kshContent?: string;
  jacketUrl?: string;
}

type MenuTab = 'local' | 'ksm' | 'cached' | 'cloud';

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
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [charts, setCharts] = useState<LoadedChart[]>([]);
  const [cachedCharts, setCachedCharts] = useState<CachedChart[]>([]);
  const [selectedIdx, setSelectedIdx] = useState<number>(-1);
  const [activeTab, setActiveTab] = useState<MenuTab>('cloud');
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
  const folderInputRef = useRef<HTMLInputElement>(null);

  // Cloud state
  const [cloudCharts, setCloudCharts] = useState<CloudChart[]>([]);
  const [cloudScores, setCloudScores] = useState<Map<string, CloudScore>>(new Map());
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudSearch, setCloudSearch] = useState('');
  const [cloudSortField, setCloudSortField] = useState<SortField>('created_at');
  const [cloudSortDir, setCloudSortDir] = useState<SortDir>('desc');
  const [cloudSaving, setCloudSaving] = useState(false);
  const [showSortMenu, setShowSortMenu] = useState(false);

  // Load cached charts on mount
  useEffect(() => {
    loadCachedCharts();
  }, []);

  // Load cloud charts when tab is active and user is logged in
  useEffect(() => {
    if (activeTab === 'cloud' && user) {
      loadCloudData();
    }
  }, [activeTab, user]);

  const loadCloudData = async () => {
    setCloudLoading(true);
    try {
      const [charts, scores] = await Promise.all([getCloudCharts(), getMyScores()]);
      setCloudCharts(charts);
      // Build best score per chart
      const bestScores = new Map<string, CloudScore>();
      for (const s of scores) {
        const existing = bestScores.get(s.chart_id);
        if (!existing || s.score > existing.score) {
          bestScores.set(s.chart_id, s);
        }
      }
      setCloudScores(bestScores);
    } catch (err) {
      console.error('Failed to load cloud data:', err);
    } finally {
      setCloudLoading(false);
    }
  };

  const loadCachedCharts = async () => {
    try {
      const cached = await getAllCachedCharts();
      setCachedCharts(cached);
    } catch (err) {
      console.error('Failed to load cached charts:', err);
    }
  };

  const handleSaveToCloud = async (cachedChart: CachedChart) => {
    if (!user) return;
    setCloudSaving(true);
    try {
      await saveChartToCloud(
        cachedChart.kshContent,
        cachedChart.chart,
        cachedChart.sourceUrl,
        cachedChart.jacketUrl,
      );
      await loadCloudData();
    } catch (err) {
      console.error('Failed to save to cloud:', err);
    } finally {
      setCloudSaving(false);
    }
  };

  const handleDeleteCloud = async (id: string) => {
    await deleteCloudChart(id);
    await loadCloudData();
    setSelectedIdx(-1);
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    const kshFiles: File[] = [];
    let audioFile: File | null = null;
    let jacketFile: File | null = null;
    const zipFiles: File[] = [];

    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (f.name.endsWith('.ksh')) kshFiles.push(f);
      else if (f.name.endsWith('.zip')) zipFiles.push(f);
      else if (f.type.startsWith('audio/') || f.name.match(/\.(ogg|mp3|wav|m4a|flac)$/i)) {
        audioFile = f;
      } else if (f.type.startsWith('image/') || f.name.match(/\.(png|jpg|jpeg|bmp|gif|webp)$/i)) {
        jacketFile = f;
      }
    }

    // Create jacket URL from file
    const jacketUrl = jacketFile ? URL.createObjectURL(jacketFile) : null;

    for (const zipFile of zipFiles) {
      try {
        const zip = await JSZip.loadAsync(zipFile);
        let zipAudio: File | null = null;
        let zipJacketUrl: string | null = null;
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
          } else if (name.match(/\.(png|jpg|jpeg|bmp|gif|webp)$/i)) {
            const blob = await entry.async('blob');
            zipJacketUrl = URL.createObjectURL(blob);
          }
        }

        for (const { name, content } of zipKshContents) {
          try {
            const chart = parseKSH(content);
            setCharts(prev => [...prev, { chart, audioFile: zipAudio, fileName: name, source: 'local', kshContent: content, jacketUrl: zipJacketUrl || undefined }]);
          } catch (err) {
            console.error(`Failed to parse KSH from zip: ${name}`, err);
          }
        }
      } catch (err) {
        console.error('Failed to read ZIP:', err);
      }
    }

    // For folder imports: try to find jacket by name from ksh meta
    kshFiles.forEach(f => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const content = ev.target?.result as string;
        try {
          const chart = parseKSH(content);
          setCharts(prev => [...prev, { chart, audioFile, fileName: f.name, source: 'local', kshContent: content, jacketUrl: jacketUrl || undefined }]);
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

  const handleSearch = () => {
    if (!ksmFetched) {
      fetchLatestCharts();
    } else {
      filterCharts(ksmAllCharts, ksmSearch);
    }
  };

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

  const getGradeColor = (grade: string) => {
    if (grade === 'S') return '#FFD700';
    if (grade.startsWith('AAA')) return '#FFD700';
    if (grade.startsWith('AA')) return '#FF8800';
    if (grade.startsWith('A')) return '#00CC66';
    if (grade === 'B') return '#4488FF';
    if (grade === 'C') return '#AA88FF';
    return '#888';
  };

  // Cloud charts filtered and sorted
  const filteredCloudCharts = (() => {
    let filtered = cloudCharts;
    if (cloudSearch.trim()) {
      const q = cloudSearch.toLowerCase();
      filtered = filtered.filter(c =>
        c.title.toLowerCase().includes(q) ||
        c.artist.toLowerCase().includes(q)
      );
    }
    return sortCloudCharts(filtered, cloudScores, cloudSortField, cloudSortDir);
  })();

  const sortOptions: { field: SortField; label: string }[] = [
    { field: 'created_at', label: 'Date Added' },
    { field: 'title', label: 'Title' },
    { field: 'artist', label: 'Artist' },
    { field: 'level', label: 'Level' },
    { field: 'score', label: 'Score' },
    { field: 'grade', label: 'Grade' },
  ];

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
        <div className="flex items-center gap-2">
          {user ? (
            <button
              onClick={signOut}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs hover:bg-white/5 transition-colors"
              style={{ border: '1px solid #222', color: '#667' }}
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          ) : (
            <button
              onClick={() => navigate('/auth')}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs hover:bg-white/5 transition-colors"
              style={{ border: '1px solid #00BBFF33', color: '#00BBFF' }}
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign In
            </button>
          )}
          <button
            onClick={() => setSettingsOpen(true)}
            className="p-3 rounded-lg hover:bg-white/5 transition-colors"
            style={{ border: '1px solid #222' }}
          >
            <Settings className="w-5 h-5" style={{ color: '#667' }} />
          </button>
        </div>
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
      <div className="w-full max-w-2xl flex gap-1 mb-6 overflow-x-auto">
        {[
          { id: 'cloud' as MenuTab, label: 'Cloud', icon: <Cloud className="w-3.5 h-3.5" /> },
          { id: 'local' as MenuTab, label: 'Local Import', icon: null },
          { id: 'ksm' as MenuTab, label: 'Nautica', icon: <Download className="w-3.5 h-3.5" /> },
          { id: 'cached' as MenuTab, label: `Cached (${cachedCharts.length})`, icon: <HardDrive className="w-3.5 h-3.5" /> },
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => { setActiveTab(tab.id); setSelectedIdx(-1); }}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-lg text-xs font-bold tracking-wider transition-all whitespace-nowrap"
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

        {/* ===== CLOUD TAB ===== */}
        {activeTab === 'cloud' && (
          <>
            {!user ? (
              <div className="text-center py-16">
                <Cloud className="w-10 h-10 mx-auto mb-4" style={{ color: '#334' }} />
                <p className="text-sm mb-4" style={{ color: '#556' }}>Sign in to save and browse your charts in the cloud.</p>
                <Button
                  onClick={() => navigate('/auth')}
                  className="px-6 py-2.5 font-bold tracking-wider text-sm"
                  style={{ background: 'linear-gradient(135deg, #00BBFF, #0088CC)', border: 'none', color: '#FFF' }}
                >
                  SIGN IN
                </Button>
              </div>
            ) : (
              <>
                {/* Search + Sort bar */}
                <div className="flex gap-2 mb-4">
                  <input
                    type="text"
                    value={cloudSearch}
                    onChange={e => setCloudSearch(e.target.value)}
                    placeholder="Search by title or artist..."
                    className="flex-1 px-4 py-2.5 rounded-lg text-sm"
                    style={{ background: '#111', border: '1px solid #222', color: '#FFF', outline: 'none' }}
                  />
                  <div className="relative">
                    <button
                      onClick={() => setShowSortMenu(!showSortMenu)}
                      className="flex items-center gap-1.5 px-3 py-2.5 rounded-lg text-xs"
                      style={{ background: '#111', border: '1px solid #222', color: '#889' }}
                    >
                      <ArrowUpDown className="w-3.5 h-3.5" />
                      {sortOptions.find(o => o.field === cloudSortField)?.label}
                      <ChevronDown className="w-3 h-3" />
                    </button>
                    {showSortMenu && (
                      <div className="absolute right-0 top-full mt-1 rounded-lg py-1 z-50 min-w-[160px]"
                        style={{ background: '#1a1a2e', border: '1px solid #222' }}>
                        {sortOptions.map(opt => (
                          <button
                            key={opt.field}
                            onClick={() => {
                              if (cloudSortField === opt.field) {
                                setCloudSortDir(d => d === 'asc' ? 'desc' : 'asc');
                              } else {
                                setCloudSortField(opt.field);
                                setCloudSortDir(opt.field === 'created_at' || opt.field === 'score' ? 'desc' : 'asc');
                              }
                              setShowSortMenu(false);
                            }}
                            className="w-full text-left px-4 py-2 text-xs hover:bg-white/5 transition-colors flex items-center justify-between"
                            style={{ color: cloudSortField === opt.field ? '#00BBFF' : '#889' }}
                          >
                            {opt.label}
                            {cloudSortField === opt.field && (
                              <span className="text-[10px]">{cloudSortDir === 'asc' ? '↑' : '↓'}</span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {cloudLoading ? (
                  <div className="text-center py-12">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2" style={{ color: '#00BBFF' }} />
                    <p className="text-xs" style={{ color: '#556' }}>Loading cloud charts...</p>
                  </div>
                ) : filteredCloudCharts.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    {filteredCloudCharts.map((c, i) => {
                      const bestScore = cloudScores.get(c.id);
                      return (
                        <button
                          key={c.id}
                          onClick={() => setSelectedIdx(i)}
                          className="w-full text-left p-4 rounded-lg transition-all"
                          style={{
                            background: selectedIdx === i ? 'rgba(0, 187, 255, 0.1)' : 'rgba(20, 20, 40, 0.6)',
                            border: `1px solid ${selectedIdx === i ? '#00BBFF44' : '#222'}`,
                          }}
                        >
                          <div className="flex items-start gap-3">
                            {c.jacket_url && (
                              <img src={c.jacket_url} alt="" className="w-12 h-12 rounded object-cover shrink-0" />
                            )}
                            <div className="flex-1 min-w-0">
                              <div className="flex justify-between items-start">
                                <div className="flex-1 min-w-0">
                                  <div className="font-bold text-white text-sm truncate">{c.title}</div>
                                  <div className="text-xs mt-1 truncate" style={{ color: '#889' }}>{c.artist}</div>
                                </div>
                                <div className="flex items-center gap-2 ml-3 shrink-0">
                                  {bestScore && (
                                    <div className="text-right mr-2">
                                      <div className="text-xs font-bold" style={{ color: getGradeColor(bestScore.grade) }}>
                                        {bestScore.grade}
                                      </div>
                                      <div className="text-[10px] font-mono" style={{ color: '#667' }}>
                                        {bestScore.score.toString().padStart(8, '0')}
                                      </div>
                                    </div>
                                  )}
                                  <span className="text-xs font-bold px-2 py-0.5 rounded"
                                    style={{ background: getDiffColor(c.difficulty) + '22', color: getDiffColor(c.difficulty) }}>
                                    {c.difficulty || 'NOV'}
                                  </span>
                                  <span className="text-xs font-bold" style={{ color: getDiffColor(c.difficulty) }}>
                                    Lv.{c.level}
                                  </span>
                                </div>
                              </div>
                              <div className="text-xs mt-2 flex items-center gap-2" style={{ color: '#556' }}>
                                {c.note_count} notes · {c.bpm} BPM
                                {bestScore?.cleared && <span style={{ color: '#00FF88' }}>✓ CLEAR</span>}
                              </div>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                    {selectedIdx >= 0 && selectedIdx < filteredCloudCharts.length && (
                      <div className="flex gap-2 mt-4">
                        <Button
                          onClick={() => {
                            const cc = filteredCloudCharts[selectedIdx];
                            const chart = parseCloudChart(cc);
                            onStartGame(chart, null, cc.id, cc.jacket_url || undefined);
                          }}
                          className="flex-1 py-3 font-bold tracking-wider"
                          style={{ background: 'linear-gradient(135deg, #FF00AA, #CC0088)', border: 'none', color: '#FFF' }}
                        >
                          START GAME
                        </Button>
                        {filteredCloudCharts[selectedIdx].user_id === user.id && (
                          <Button
                            onClick={() => handleDeleteCloud(filteredCloudCharts[selectedIdx].id)}
                            className="px-4 py-3"
                            style={{ background: '#FF222222', color: '#FF4444', border: '1px solid #FF222233' }}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-center py-12">
                    <Cloud className="w-8 h-8 mx-auto mb-3" style={{ color: '#334' }} />
                    <p className="text-sm" style={{ color: '#556' }}>
                      {cloudSearch ? `No charts matching "${cloudSearch}"` : 'No charts saved yet.'}
                    </p>
                    <p className="text-xs mt-1" style={{ color: '#334' }}>
                      Download charts from Nautica and save them to the cloud from the Cached tab.
                    </p>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* ===== LOCAL TAB ===== */}
        {activeTab === 'local' && (
          <>
            <div className="mb-6 flex flex-col items-center gap-4">
              <input
                ref={fileInputRef}
                type="file"
                accept=".ksh,.zip,.ogg,.mp3,.wav,.m4a,.flac,.png,.jpg,.jpeg,.bmp,.gif,.webp"
                multiple
                onChange={handleFileImport}
                className="hidden"
              />
              <input
                ref={folderInputRef}
                type="file"
                /* @ts-ignore */
                {...{ webkitdirectory: '', directory: '' } as any}
                onChange={handleFileImport}
                className="hidden"
              />
              <div className="flex gap-3">
                <Button
                  onClick={() => fileInputRef.current?.click()}
                  className="px-6 py-3 rounded-lg font-bold tracking-wider"
                  style={{ background: 'linear-gradient(135deg, #00BBFF, #0088CC)', border: 'none', color: '#FFF' }}
                >
                  IMPORT FILES
                </Button>
                <Button
                  onClick={() => folderInputRef.current?.click()}
                  className="px-6 py-3 rounded-lg font-bold tracking-wider"
                  style={{ background: 'linear-gradient(135deg, #8844FF, #6622CC)', border: 'none', color: '#FFF' }}
                >
                  IMPORT FOLDER
                </Button>
              </div>
              <p className="text-xs" style={{ color: '#445' }}>
                Select .ksh, .zip, audio, or import an entire chart folder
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
                      jacketUrl={c.jacketUrl}
                    />
                  ))}
                </div>
                {selectedIdx >= 0 && selectedIdx < charts.length && (
                  <div className="flex gap-2 mt-4">
                    <Button
                      onClick={() => {
                        const c = charts[selectedIdx];
                        onStartGame(c.chart, c.audioFile, undefined, c.jacketUrl);
                      }}
                      className="flex-1 py-3 font-bold tracking-wider"
                      style={{ background: 'linear-gradient(135deg, #FF00AA, #CC0088)', border: 'none', color: '#FFF' }}
                    >
                      START GAME
                    </Button>
                    {user && charts[selectedIdx].kshContent && (
                      <Button
                        onClick={async () => {
                          const c = charts[selectedIdx];
                          if (!c.kshContent) return;
                          setCloudSaving(true);
                          try {
                            await saveChartToCloud(c.kshContent, c.chart);
                            await loadCloudData();
                          } catch (err) {
                            console.error('Failed to save to cloud:', err);
                          } finally {
                            setCloudSaving(false);
                          }
                        }}
                        disabled={cloudSaving}
                        className="px-4 py-3"
                        style={{ background: '#00BBFF22', color: '#00BBFF', border: '1px solid #00BBFF33' }}
                      >
                        {cloudSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* ===== NAUTICA TAB ===== */}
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

        {/* ===== CACHED TAB ===== */}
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
                    <div className="flex flex-col gap-1">
                      {user && (
                        <button
                          onClick={() => handleSaveToCloud(c)}
                          disabled={cloudSaving}
                          className="p-2 rounded hover:bg-blue-500/10 transition-colors"
                          title="Save to cloud"
                        >
                          <Upload className="w-4 h-4" style={{ color: '#00BBFF' }} />
                        </button>
                      )}
                      <button
                        onClick={() => handleDeleteCached(c.id)}
                        className="p-2 rounded hover:bg-red-500/10 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" style={{ color: '#FF4444' }} />
                      </button>
                    </div>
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
                  Download charts from Nautica or import local files.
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
  jacketUrl?: string;
}> = ({ title, artist, difficulty, level, bpm, noteCount, hasAudio, selected, onClick, getDiffColor, jacketUrl }) => (
  <button
    onClick={onClick}
    className="w-full text-left p-4 rounded-lg transition-all"
    style={{
      background: selected ? 'rgba(0, 187, 255, 0.1)' : 'rgba(20, 20, 40, 0.6)',
      border: `1px solid ${selected ? '#00BBFF44' : '#222'}`,
    }}
  >
    <div className="flex items-start gap-3">
      {jacketUrl && (
        <img src={jacketUrl} alt="" className="w-12 h-12 rounded object-cover shrink-0" />
      )}
      <div className="flex-1 min-w-0">
        <div className="flex justify-between items-start">
          <div className="min-w-0">
            <div className="font-bold text-white text-sm truncate">{title}</div>
            <div className="text-xs mt-1 truncate" style={{ color: '#889' }}>{artist}</div>
          </div>
          <div className="flex items-center gap-2 ml-2 shrink-0">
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
      </div>
    </div>
  </button>
);

export default SongSelect;
);

export default SongSelect;
