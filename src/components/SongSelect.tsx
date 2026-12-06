import React, { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import { parseKSH, Chart } from '@/lib/kshParser';
import { splitSongAndSamples } from '@/lib/effectAudio';
import JSZip from 'jszip';
import { Button } from '@/components/ui/button';
import { getAllCachedCharts, cacheChart, deleteCachedChart, CachedChart } from '@/lib/chartCache';
import SettingsMenu from './SettingsMenu';
import { GameSettings, loadSettings } from '@/lib/settings';
import { Settings, Download, Trash2, Search, RefreshCw, HardDrive, Cloud, Upload, LogIn, LogOut, ArrowUpDown, ChevronDown, ChevronRight, LayoutGrid, List, FolderOpen, Folder } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import {
  CloudChart, CloudScore, SortField, SortDir, GroupMode,
  getCloudChartsPage, getCloudChartsIndex, getMyScores, saveChartToCloud, deleteCloudChart,
  parseCloudChart, parseCloudChartAsync, sortCloudCharts, getCloudChartAudio, getCloudChartFull,
  getCloudChartKsh, getCloudChartJacketUrl, getCloudChartThumb,
} from '@/lib/cloudCharts';
import { pullCloudSettings } from '@/lib/cloudSettings';
import { useNavigate } from 'react-router-dom';
import RadarChart from './RadarChart';
import { computeRadar, dominantAxis, RADAR_LABELS } from '@/lib/chartRadar';
import MenuShell from './menu/MenuShell';
import HexButton from './menu/HexButton';
import NeonPanel from './menu/NeonPanel';
import LazyJacket from './LazyJacket';
import PagerBar from './PagerBar';

interface SongSelectProps {
  onStartGame: (chart: Chart, audioFile: File | null, chartId?: string, jacketUrl?: string, practice?: boolean, sampleFiles?: File[]) => void;
  onBack?: () => void;
}

// A single loaded difficulty
interface LoadedChart {
  chart: Chart;
  audioFile: File | null;
  fileName: string;
  source: 'local' | 'ksm' | 'cached';
  id?: string;
  kshContent?: string;
  jacketUrl?: string;
  /** Non-song audio from the chart folder. Not uploaded to the cloud. */
  sampleFiles?: File[];
}

// Grouped by song (title+artist)
interface SongGroup {
  key: string;
  title: string;
  artist: string;
  bpm: string;
  jacketUrl?: string;
  hasAudio: boolean;
  difficulties: { diff: string; level: number; chart: LoadedChart }[];
}

// Cloud song group
interface CloudSongGroup {
  key: string;
  title: string;
  artist: string;
  bpm: string;
  jacketUrl?: string;
  jacketThumb?: string;
  difficulties: { diff: string; level: number; chart: CloudChart }[];
}

type MenuTab = 'local' | 'ksm' | 'cached' | 'cloud';
type ViewMode = 'list' | 'grid';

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
2000|00|--
2000|00|--
2000|00|--
2000|00|--
0020|00|--
0020|00|--
0020|00|--
0020|00|--
0002|00|--
0002|00|--
0002|00|--
0002|00|--
0200|00|--
0200|00|--
0200|00|--
0200|00|--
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
tilt=normal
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

// Trigger a browser download from a Blob.
function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sanitizeFilename(s: string): string {
  return (s || 'chart').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

// Helpers
const getDiffColor = (diff: string) => {
  switch ((diff || '').toUpperCase()) {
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

// Canonical difficulty order. Aliases (VIVID, EXCEED, ULTIMATE...) collapse here.
const DIFF_ORDER = ['NOV', 'ADV', 'EXH', 'MXM'];
// Lower-priority "extra" slots (5th-tier, vary by version)
const DIFF_EXTRA = ['MXM', 'INF', 'GRV', 'HVN', 'VVD', 'XCD', 'ULT'];

const DIFF_ALIAS: Record<string, string> = {
  NOVICE: 'NOV', NOVI: 'NOV', LIGHT: 'NOV',
  ADVANCED: 'ADV', CHALLENGE: 'ADV',
  EXHAUST: 'EXH', EXTENDED: 'EXH',
  MAXIMUM: 'MXM', MXMUM: 'MXM',
  INFINITE: 'INF', GRAVITY: 'GRV', HEAVENLY: 'HVN', VIVID: 'VVD',
  EXCEED: 'XCD', ULTIMATE: 'ULT',
};

function diffRank(d: string): number {
  const u = (d || '').toUpperCase();
  const canon = DIFF_ALIAS[u] ?? u;
  const i = DIFF_ORDER.indexOf(canon);
  if (i !== -1) return i;
  const j = DIFF_EXTRA.indexOf(canon);
  if (j !== -1) return 4 + j;
  return 99;
}

/** Detect difficulty from a KSH filename, e.g. "song_mxm.ksh" → "MXM". */
function diffFromFilename(fileName: string): string | null {
  const stem = fileName.replace(/\.ksh$/i, '').toLowerCase();
  const tokens = stem.split(/[\s_\-\.]+/).filter(Boolean);
  for (const tok of tokens.reverse()) {
    const upper = tok.toUpperCase();
    if (DIFF_ORDER.includes(upper) || DIFF_EXTRA.includes(upper)) return upper;
    if (DIFF_ALIAS[upper]) return DIFF_ALIAS[upper];
  }
  return null;
}

/** Pick the best jacket for a given difficulty from a list of image files. */
function pickJacketForDifficulty(images: File[], diff: string): File | null {
  if (images.length === 0) return null;
  const target = (DIFF_ALIAS[diff?.toUpperCase()] ?? diff?.toUpperCase() ?? '').toLowerCase();
  // Prefer file containing diff token + 'jk' or 'jacket'
  for (const img of images) {
    const n = img.name.toLowerCase();
    if (target && n.includes(target) && (n.includes('jk') || n.includes('jacket'))) return img;
  }
  for (const img of images) {
    const n = img.name.toLowerCase();
    if (target && n.includes(target)) return img;
  }
  for (const img of images) {
    const n = img.name.toLowerCase();
    if (n.includes('jacket') || n.includes('jk_')) return img;
  }
  return images[0];
}

function groupLocalCharts(charts: LoadedChart[]): SongGroup[] {
  const map = new Map<string, SongGroup>();
  for (const c of charts) {
    const title = c.chart.meta.title || c.fileName;
    const artist = c.chart.meta.artist || '';
    const key = `${title.toLowerCase()}|||${artist.toLowerCase()}`;
    if (!map.has(key)) {
      map.set(key, {
        key,
        title,
        artist,
        bpm: c.chart.meta.bpm,
        jacketUrl: c.jacketUrl,
        hasAudio: !!c.audioFile,
        difficulties: [],
      });
    }
    const group = map.get(key)!;
    if (c.jacketUrl && !group.jacketUrl) group.jacketUrl = c.jacketUrl;
    if (c.audioFile && !group.hasAudio) group.hasAudio = true;
    group.difficulties.push({
      diff: c.chart.meta.difficulty || 'NOV',
      level: c.chart.meta.level || 1,
      chart: c,
    });
  }
  // Sort difficulties within each group
  for (const g of map.values()) {
    g.difficulties.sort((a, b) => diffRank(a.diff) - diffRank(b.diff));
  }
  return Array.from(map.values());
}

function groupCloudCharts(charts: CloudChart[]): CloudSongGroup[] {
  const map = new Map<string, CloudSongGroup>();
  for (const c of charts) {
    const key = `${c.title.toLowerCase()}|||${c.artist.toLowerCase()}`;
    if (!map.has(key)) {
      map.set(key, {
        key,
        title: c.title,
        artist: c.artist,
        bpm: c.bpm,
        jacketUrl: c.jacket_url || undefined,
        jacketThumb: c.jacket_thumb || c.jacket_url || undefined,
        difficulties: [],
      });
    }
    const group = map.get(key)!;
    if (c.jacket_url && !group.jacketUrl) group.jacketUrl = c.jacket_url;
    if ((c.jacket_thumb || c.jacket_url) && !group.jacketThumb) group.jacketThumb = c.jacket_thumb || c.jacket_url || undefined;
    group.difficulties.push({
      diff: c.difficulty || 'NOV',
      level: c.level || 1,
      chart: c,
    });
  }
  for (const g of map.values()) {
    g.difficulties.sort((a, b) => diffRank(a.diff) - diffRank(b.diff));
  }
  return Array.from(map.values());
}

// ─── Generic bucketing for song groups (local + cloud share this shape) ───
type AnyGroup = { key: string; title: string; artist: string; difficulties: { diff: string; level: number }[] };
function bucketByMode<G extends AnyGroup>(
  groups: G[],
  mode: GroupMode,
  gradeFor?: (g: G) => string | undefined,
  radarLabelFor?: (g: G) => string | undefined,
): { label: string; items: G[] }[] {
  if (mode === 'none') return [{ label: '', items: groups }];
  const map = new Map<string, G[]>();
  const labelsFor = (g: G): string[] => {
    if (mode === 'artist') return [g.artist || 'Unknown'];
    if (mode === 'level') {
      // Return ALL unique difficulty levels so a song appears in every level bucket it has
      const levels = new Set(g.difficulties.map(d => d.level || 0));
      return Array.from(levels).map(lv => `Level ${lv}`);
    }
    if (mode === 'grade') return [gradeFor?.(g) || 'No Grade'];
    if (mode === 'radar') return [radarLabelFor?.(g) || 'Unknown'];
    return [''];
  };
  for (const g of groups) {
    for (const k of labelsFor(g)) {
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(g);
    }
  }
  const buckets = Array.from(map.entries()).map(([label, items]) => ({ label, items }));
  if (mode === 'level') buckets.sort((a, b) => parseInt(b.label.replace(/\D/g, '') || '0') - parseInt(a.label.replace(/\D/g, '') || '0'));
  else if (mode === 'grade') {
    const order = ['S', 'AAA+', 'AAA', 'AA+', 'AA', 'A+', 'A', 'B', 'C', 'D', 'No Grade'];
    buckets.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));
  } else if (mode === 'radar') {
    const order = ['Notes', 'Peak', 'Tsumami', 'Tricky', 'Hand-Trip', 'One-Hand', 'Unknown'];
    buckets.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));
  } else buckets.sort((a, b) => a.label.localeCompare(b.label));
  return buckets;
}

const SongSelect: React.FC<SongSelectProps> = ({ onStartGame, onBack }) => {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [charts, setCharts] = useState<LoadedChart[]>([]);
  const [cachedCharts, setCachedCharts] = useState<CachedChart[]>([]);
  const [selectedSongKey, setSelectedSongKey] = useState<string | null>(null);
  const [selectedDiffIdx, setSelectedDiffIdx] = useState<number>(0);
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
  const [localDragOver, setLocalDragOver] = useState(false);
  const [cloudDragOver, setCloudDragOver] = useState(false);

  // Cloud state — paginated
  const [cloudCharts, setCloudCharts] = useState<CloudChart[]>([]);
  const [cloudScores, setCloudScores] = useState<Map<string, CloudScore>>(new Map());
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudSearch, setCloudSearch] = useState('');
  const [cloudSortField, setCloudSortField] = useState<SortField>('created_at');
  const [cloudSortDir, setCloudSortDir] = useState<SortDir>('desc');
  const [cloudSaving, setCloudSaving] = useState(false);
  const [cloudSourceFilter, setCloudSourceFilter] = useState<'all' | 'local' | 'nautica'>('all');
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [cloudPage, setCloudPage] = useState(1);
  const [cloudTotal, setCloudTotal] = useState(0);
  const CLOUD_PAGE_SIZE = 12;
  const LOCAL_PAGE_SIZE = 12;
  /** Parsed Charts for the currently-selected cloud difficulty (key = chart id). */
  const [parsedCloudCharts, setParsedCloudCharts] = useState<Map<string, Chart>>(new Map());
  /** Lazy radar labels for cloud groups, computed in the background after ksh loads. */
  const [cloudRadarLabelMap, setCloudRadarLabelMap] = useState<Map<string, string>>(new Map());
  /** Lazy-fetched jacket URLs per chart id (index doesn't ship them). */
  const [cloudJacketMap, setCloudJacketMap] = useState<Map<string, string | null>>(new Map());
  /** Lazy-fetched jacket thumbs per chart id. */
  const [cloudThumbMap, setCloudThumbMap] = useState<Map<string, string | null>>(new Map());

  /** Fire-and-forget jacket fetch for a single chart id (deduped via the map). */
  const ensureCloudJacket = useCallback(async (id: string) => {
    if (cloudJacketMap.has(id)) return;
    // Optimistically mark to avoid duplicate fetches.
    setCloudJacketMap(prev => {
      if (prev.has(id)) return prev;
      const next = new Map(prev); next.set(id, null); return next;
    });
    const [j, t] = await Promise.all([
      getCloudChartJacketUrl(id),
      getCloudChartThumb(id, null),
    ]);
    setCloudJacketMap(prev => { const next = new Map(prev); next.set(id, j); return next; });
    if (t) setCloudThumbMap(prev => { const next = new Map(prev); next.set(id, t); return next; });
  }, [cloudJacketMap]);

  // Grouping
  const [groupMode, setGroupMode] = useState<GroupMode>('none');
  const [showGroupMenu, setShowGroupMenu] = useState(false);
  /** Folders that are currently expanded (list-view only). Keyed by `<tab>:<label>`. */
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const toggleFolder = useCallback((tab: string, label: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      const k = `${tab}:${label}`;
      next.has(k) ? next.delete(k) : next.add(k);
      return next;
    });
  }, []);
  // Reset expanded folders when the group mode changes — old labels may not exist.
  useEffect(() => { setExpandedFolders(new Set()); }, [groupMode]);
  const [localPage, setLocalPage] = useState(1);

  // View mode & search
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [localSearch, setLocalSearch] = useState('');

  useEffect(() => { loadCachedCharts(); }, []);

  useEffect(() => {
    if (activeTab === 'cloud' && user) loadCloudData(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, user]);

  const loadCloudData = async (page: number) => {
    setCloudLoading(true);
    try {
      // Fetch the full lightweight index (all charts) AND scores in parallel.
      // jackets/ksh are lazy-loaded per-row as the user scrolls / interacts.
      const [indexRes, sc] = await Promise.all([
        getCloudChartsIndex(),
        getMyScores(),
      ]);
      setCloudCharts(indexRes);
      setCloudPage(page);
      setCloudTotal(indexRes.length);
      if (sc) {
        const bestScores = new Map<string, CloudScore>();
        for (const s of sc) {
          const existing = bestScores.get(s.chart_id);
          if (!existing || s.score > existing.score) bestScores.set(s.chart_id, s);
        }
        setCloudScores(bestScores);
      }
    } catch (err) { console.error('Failed to load cloud data:', err); }
    finally { setCloudLoading(false); }
  };

  const loadCachedCharts = async () => {
    try { setCachedCharts(await getAllCachedCharts()); }
    catch (err) { console.error('Failed to load cached charts:', err); }
  };

  const handleSaveToCloud = async (kshContent: string, chart: Chart, sourceUrl?: string, jacketUrl?: string, audioFile?: File | null, chartSource: 'local' | 'nautica' = 'local') => {
    if (!user) return;
    setCloudSaving(true);
    try {
      await saveChartToCloud(kshContent, chart, sourceUrl, jacketUrl, audioFile ?? null, chartSource);
      await loadCloudData(cloudPage);
    } catch (err) { console.error('Failed to save to cloud:', err); }
    finally { setCloudSaving(false); }
  };

  /** Upload every difficulty in a song group together (shares audio + jacket). */
  const handleSaveGroupToCloud = async (
    items: { kshContent: string; chart: Chart; sourceUrl?: string; jacketUrl?: string; audioFile?: File | null }[],
    chartSource: 'local' | 'nautica' = 'local',
  ) => {
    if (!user || items.length === 0) return;
    setCloudSaving(true);
    try {
      for (const it of items) {
        await saveChartToCloud(it.kshContent, it.chart, it.sourceUrl, it.jacketUrl, it.audioFile ?? null, chartSource);
      }
      await loadCloudData(cloudPage);
    } catch (err) { console.error('Failed to save group to cloud:', err); }
    finally { setCloudSaving(false); }
  };

  const handleDeleteCloud = async (id: string) => {
    await deleteCloudChart(id);
    await loadCloudData(cloudPage);
    setSelectedSongKey(null);
  };

  // ─── Shared file processing (used by both input[file] and drag-drop) ───
  const processFileList = async (files: File[]) => {
    const dirMap = new Map<string, { kshFiles: File[]; audioFiles: File[]; jacketFiles: File[] }>();
    const zipFiles: File[] = [];

    for (const f of files) {
      if (f.name.endsWith('.zip')) { zipFiles.push(f); continue; }
      const relPath = (f as any).webkitRelativePath || f.name;
      const parts = relPath.split('/');
      const dir = parts.length > 1 ? parts.slice(0, -1).join('/') : '__root__';

      if (!dirMap.has(dir)) dirMap.set(dir, { kshFiles: [], audioFiles: [], jacketFiles: [] });
      const bucket = dirMap.get(dir)!;

      if (f.name.endsWith('.ksh')) bucket.kshFiles.push(f);
      else if (f.type.startsWith('audio/') || f.name.match(/\.(ogg|mp3|wav|m4a|flac)$/i)) {
        bucket.audioFiles.push(f);
      } else if (f.type.startsWith('image/') || f.name.match(/\.(png|jpg|jpeg|bmp|gif|webp)$/i)) {
        bucket.jacketFiles.push(f);
      }
    }

    const results: LoadedChart[] = [];

    for (const [, bucket] of dirMap) {
      for (const kshFile of bucket.kshFiles) {
        const content = await kshFile.text();
        try {
          const chart = parseKSH(content);
          const fileDiff = diffFromFilename(kshFile.name);
          if (fileDiff && (!chart.meta.difficulty || chart.meta.difficulty === 'NOV' || ['MXM','INF','GRV','HVN','VVD','XCD','ULT'].includes(chart.meta.difficulty))) {
            chart.meta.difficulty = fileDiff;
          }
          const jacketFile = pickJacketForDifficulty(bucket.jacketFiles, chart.meta.difficulty);
          const jacketUrl = jacketFile ? URL.createObjectURL(jacketFile) : undefined;
          const { song, samples } = splitSongAndSamples(bucket.audioFiles, chart.meta.musicFile);
          results.push({ chart, audioFile: song, fileName: kshFile.name, source: 'local', kshContent: content, jacketUrl, sampleFiles: samples });
        } catch (err) { console.error(`Failed to parse KSH: ${kshFile.name}`, err); }
      }
    }

    for (const zipFile of zipFiles) {
      try {
        const zip = await JSZip.loadAsync(zipFile);
        const zipDirMap = new Map<string, { kshContents: { name: string; content: string }[]; audioFiles: File[]; jacketImages: File[] }>();

        for (const [path, entry] of Object.entries(zip.files)) {
          if (entry.dir) continue;
          const name = path.split('/').pop() || path;
          const dir = path.includes('/') ? path.substring(0, path.lastIndexOf('/')) : '__root__';
          if (!zipDirMap.has(dir)) zipDirMap.set(dir, { kshContents: [], audioFiles: [], jacketImages: [] });
          const bucket = zipDirMap.get(dir)!;

          if (name.endsWith('.ksh')) {
            bucket.kshContents.push({ name, content: await entry.async('string') });
          } else if (name.match(/\.(ogg|mp3|wav|m4a|flac)$/i)) {
            const blob = await entry.async('blob');
            bucket.audioFiles.push(new File([blob], name, { type: `audio/${name.split('.').pop()}` }));
          } else if (name.match(/\.(png|jpg|jpeg|bmp|gif|webp)$/i)) {
            const blob = await entry.async('blob');
            bucket.jacketImages.push(new File([blob], name, { type: `image/${name.split('.').pop()}` }));
          }
        }

        for (const [, bucket] of zipDirMap) {
          for (const { name, content } of bucket.kshContents) {
            try {
              const chart = parseKSH(content);
              const fileDiff = diffFromFilename(name);
              if (fileDiff && (!chart.meta.difficulty || chart.meta.difficulty === 'NOV' || ['MXM','INF','GRV','HVN','VVD','XCD','ULT'].includes(chart.meta.difficulty))) {
                chart.meta.difficulty = fileDiff;
              }
              const jacketFile = pickJacketForDifficulty(bucket.jacketImages, chart.meta.difficulty);
              const jacketUrl = jacketFile ? URL.createObjectURL(jacketFile) : undefined;
              const { song, samples } = splitSongAndSamples(bucket.audioFiles, chart.meta.musicFile);
              results.push({ chart, audioFile: song, fileName: name, source: 'local', kshContent: content, jacketUrl, sampleFiles: samples });
            } catch (err) { console.error(`Failed to parse KSH from zip: ${name}`, err); }
          }
        }
      } catch (err) { console.error('Failed to read ZIP:', err); }
    }

    return results;
  };

  // ─── Folder-aware import ───
  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    const arr = Array.from(files);
    const results = await processFileList(arr);
    if (results.length > 0) setCharts(prev => [...prev, ...results]);
    e.target.value = '';
  };

  // ─── Drag & drop handler (local) ───
  const handleLocalDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    const items = e.dataTransfer.items;
    const files: File[] = [];
    // Use webkitGetAsEntry for folder support
    const entries: any[] = [];
    for (let i = 0; i < items.length; i++) {
      const entry = (items[i] as any).webkitGetAsEntry?.();
      if (entry) entries.push(entry);
      else if (items[i].kind === 'file') {
        const f = items[i].getAsFile();
        if (f) files.push(f);
      }
    }
    // Recursively read directory entries
    const readEntry = (entry: any): Promise<File[]> => new Promise(resolve => {
      if (entry.isFile) {
        entry.file((f: File) => resolve([f]));
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        reader.readEntries(async (entries: any[]) => {
          const all: File[] = [];
          for (const e of entries) all.push(...await readEntry(e));
          resolve(all);
        });
      } else resolve([]);
    });
    for (const entry of entries) {
      files.push(...await readEntry(entry));
    }
    if (files.length === 0) return;
    const results = await processFileList(files);
    if (results.length > 0) setCharts(prev => [...prev, ...results]);
  }, []);

  // ─── Drag & drop handler (cloud) — imports then uploads ───
  const handleCloudDrop = useCallback(async (e: React.DragEvent) => {
    e.preventDefault();
    if (!user) return;
    const items = e.dataTransfer.items;
    const files: File[] = [];
    const entries: any[] = [];
    for (let i = 0; i < items.length; i++) {
      const entry = (items[i] as any).webkitGetAsEntry?.();
      if (entry) entries.push(entry);
      else if (items[i].kind === 'file') {
        const f = items[i].getAsFile();
        if (f) files.push(f);
      }
    }
    const readEntry = (entry: any): Promise<File[]> => new Promise(resolve => {
      if (entry.isFile) entry.file((f: File) => resolve([f]));
      else if (entry.isDirectory) {
        const reader = entry.createReader();
        reader.readEntries(async (entries: any[]) => {
          const all: File[] = [];
          for (const e of entries) all.push(...await readEntry(e));
          resolve(all);
        });
      } else resolve([]);
    });
    for (const entry of entries) files.push(...await readEntry(entry));
    if (files.length === 0) return;
    const results = await processFileList(files);
    if (results.length === 0) return;
    setCloudSaving(true);
    try {
      for (const r of results) {
        if (r.kshContent) {
          await saveChartToCloud(r.kshContent, r.chart, undefined, r.jacketUrl, r.audioFile ?? null, 'local');
        }
      }
      await loadCloudData(cloudPage);
    } catch (err) { console.error('Cloud drag-drop upload failed:', err); }
    finally { setCloudSaving(false); }
  }, [user, cloudPage]);

  const handlePlayDemo = () => onStartGame(parseKSH(DEMO_KSH), null);
  const handlePlayLaserDebug = () => onStartGame(parseKSH(LASER_DEBUG_KSH), null);

  const handlePlayCached = (cached: CachedChart) => {
    const audioBlob = cached.audioBlob ? new File([cached.audioBlob], 'audio.ogg', { type: 'audio/ogg' }) : null;
    onStartGame(cached.chart, audioBlob);
  };

  const handleDeleteCached = async (id: string) => {
    await deleteCachedChart(id);
    loadCachedCharts();
  };

  // ─── Nautica ───
  const fetchNauticaPage = async (page: number, append: boolean = false) => {
    setKsmLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('ksm-proxy', { body: { action: 'search', query: '', page } });
      if (error) throw error;
      if (data?.charts) {
        const newCharts = append ? [...ksmAllCharts, ...data.charts] : data.charts;
        setKsmAllCharts(newCharts);
        setKsmFetched(true);
        if (data.pagination) {
          setKsmCurrentPage(data.pagination.currentPage);
          setKsmLastPage(data.pagination.lastPage);
          setKsmTotal(data.pagination.total);
        }
        filterKsmCharts(newCharts, ksmSearch);
      }
    } catch (err) {
      console.error('Nautica fetch failed:', err);
      if (!append) { setKsmAllCharts([]); setKsmResults([]); }
    } finally { setKsmLoading(false); }
  };

  const fetchLatestCharts = () => fetchNauticaPage(1, false);
  const loadMoreCharts = () => { if (ksmCurrentPage < ksmLastPage) fetchNauticaPage(ksmCurrentPage + 1, true); };

  const filterKsmCharts = (allCharts: KSMChart[], query: string) => {
    if (!query.trim()) { setKsmResults(allCharts); return; }
    const q = query.toLowerCase();
    setKsmResults(allCharts.filter(c => c.title.toLowerCase().includes(q) || c.artist.toLowerCase().includes(q)));
  };

  const handleKsmSearch = () => {
    if (!ksmFetched) fetchLatestCharts();
    else filterKsmCharts(ksmAllCharts, ksmSearch);
  };

  useEffect(() => { if (ksmFetched) filterKsmCharts(ksmAllCharts, ksmSearch); }, [ksmSearch]);

  /**
   * Extract a usable .ksh + (optionally) audio + jacket from a Nautica response.
   * Nautica returns either raw ksh text OR a base64 zip bundle. The zip can
   * contain multiple .ksh files (one per difficulty).
   */
    const extractNauticaPayload = async (data: any): Promise<{
      kshEntries: { path: string; kshContent: string }[];
      audioBlob?: Blob;
      audioName?: string;
      jacketBlob?: Blob;
      jacketName?: string;
    } | null> => {
     if (data?.kshContent) return { kshEntries: [{ path: 'chart.ksh', kshContent: data.kshContent }] };
     if (data?.format === 'zip' && data?.data) {
       try {
         const bytes = Uint8Array.from(atob(data.data), c => c.charCodeAt(0));
         const zip = await JSZip.loadAsync(bytes);
         const kshEntries: { path: string; kshContent: string }[] = [];
         for (const [path, entry] of Object.entries(zip.files)) {
           if (entry.dir) continue;
           if (path.toLowerCase().endsWith('.ksh')) {
             kshEntries.push({ path, kshContent: await entry.async('string') });
           }
         }
         if (kshEntries.length === 0) return null;
          let audioBlob: Blob | undefined;
          let audioPath: string | undefined;
          let jacketBlob: Blob | undefined;
          let jacketName: string | undefined;
          // Collect all audio candidates, then pick the best one.
          // Nautica zips often contain a short preview.wav alongside the
          // full song audio (.ogg/.mp3). We must skip preview files and
          // prefer OGG/MP3 over WAV.
          const audioCandidates: { path: string; entry: JSZip.JSZipObject; priority: number }[] = [];
          for (const [path, entry] of Object.entries(zip.files)) {
            if (entry.dir) continue;
            const lower = path.toLowerCase();
            const fname = lower.split('/').pop() || '';
            if (/\.(ogg|mp3|wav|m4a|flac)$/.test(lower)) {
              // Skip preview files (common in Nautica zips)
              const isPreview = /preview/i.test(fname);
              // Priority: ogg/mp3 non-preview > m4a/flac non-preview > any preview > wav
              let priority = 0;
              if (/\.(ogg|mp3)$/.test(lower) && !isPreview) priority = 4;
              else if (/\.(m4a|flac)$/.test(lower) && !isPreview) priority = 3;
              else if (/\.(ogg|mp3)$/.test(lower)) priority = 2;
              else if (!isPreview) priority = 1;
              // preview wav gets priority 0
              audioCandidates.push({ path, entry, priority });
            } else if (!jacketBlob && /\.(png|jpg|jpeg|webp|bmp|gif)$/.test(lower)) {
              jacketBlob = await entry.async('blob');
              jacketName = path.split('/').pop();
            }
          }
          if (audioCandidates.length > 0) {
            audioCandidates.sort((a, b) => b.priority - a.priority);
            audioBlob = await audioCandidates[0].entry.async('blob');
            audioPath = audioCandidates[0].path;
          }
         return { kshEntries, audioBlob, audioName: audioPath?.split('/').pop(), jacketBlob, jacketName };
       } catch (err) {
         console.error('Failed to parse Nautica zip:', err);
         return null;
       }
     }
     return null;
   };

   const downloadKSMChart = async (ksmChart: KSMChart) => {
     setKsmDownloading(ksmChart.id);
     try {
       const { data, error } = await supabase.functions.invoke('ksm-proxy', { body: { action: 'download', chartId: ksmChart.id } });
       if (error) throw error;
       const payload = await extractNauticaPayload(data);
       if (payload && payload.kshEntries.length > 0) {
         // Cache every difficulty from the zip
         for (const entry of payload.kshEntries) {
           const chart = parseKSH(entry.kshContent);
           const cached: CachedChart = {
             id: `${ksmChart.id}_${chart.meta.difficulty || 'UNK'}`,
             kshContent: entry.kshContent, chart,
             title: chart.meta.title || ksmChart.title,
             artist: chart.meta.artist || ksmChart.artist,
             difficulty: chart.meta.difficulty || ksmChart.difficulty,
             level: chart.meta.level || ksmChart.level,
             bpm: chart.meta.bpm || ksmChart.bpm,
             cachedAt: Date.now(), sourceUrl: ksmChart.downloadUrl, jacketUrl: ksmChart.jacketUrl,
           };
           if (payload.audioBlob) cached.audioBlob = payload.audioBlob;
           await cacheChart(cached);
         }
         await loadCachedCharts();
       }
     } catch (err) { console.error('KSM download failed:', err); }
     finally { setKsmDownloading(null); }
   };

   const saveKSMToDevice = async (ksmChart: KSMChart) => {
     setKsmDownloading(ksmChart.id);
     try {
       const { data, error } = await supabase.functions.invoke('ksm-proxy', { body: { action: 'download', chartId: ksmChart.id } });
       if (error) throw error;
       if (data?.format === 'zip' && data?.data) {
         const bytes = Uint8Array.from(atob(data.data), c => c.charCodeAt(0));
         const blob = new Blob([bytes as BlobPart], { type: 'application/zip' });
         triggerDownload(blob, `${sanitizeFilename(ksmChart.title)}.zip`);
         return;
       }
       const payload = await extractNauticaPayload(data);
       if (payload && payload.kshEntries.length > 0) {
         const blob = new Blob([payload.kshEntries[0].kshContent], { type: 'text/plain' });
         triggerDownload(blob, `${sanitizeFilename(ksmChart.title)} [${ksmChart.difficulty}].ksh`);
       }
     } catch (err) { console.error('KSM download failed:', err); }
     finally { setKsmDownloading(null); }
   };

   const saveKSMToCloud = async (ksmChart: KSMChart) => {
     if (!user) return;
     setKsmDownloading(ksmChart.id);
     try {
       const { data, error } = await supabase.functions.invoke('ksm-proxy', { body: { action: 'download', chartId: ksmChart.id } });
       if (error) throw error;
       const payload = await extractNauticaPayload(data);
       if (!payload || payload.kshEntries.length === 0) {
         console.warn('No usable chart in Nautica response', data);
         return;
       }

       // Build shared audio File
        const audioExt = (payload.audioName?.split('.').pop() || 'ogg').toLowerCase();
        const mimeMap: Record<string, string> = { ogg: 'audio/ogg', mp3: 'audio/mpeg', wav: 'audio/wav', m4a: 'audio/mp4', flac: 'audio/flac' };
        const audioFile = payload.audioBlob
          ? new File([payload.audioBlob], payload.audioName || 'audio.ogg', { type: mimeMap[audioExt] || 'audio/ogg' })
          : null;
       if (!audioFile) console.warn(`Nautica chart "${ksmChart.title}": no audio found in download`);

       // Build shared jacket data URL
       let jacket: string | undefined = ksmChart.jacketUrl;
       if (payload.jacketBlob) {
         try { jacket = await blobToDataUrl(payload.jacketBlob); }
         catch { /* keep ksmChart.jacketUrl */ }
       }
       if (!jacket) console.warn(`Nautica chart "${ksmChart.title}": no jacket found in download`);

       // Save ALL difficulties from the zip
       const items = payload.kshEntries.map(entry => {
         const chart = parseKSH(entry.kshContent);
         return {
           kshContent: entry.kshContent, chart,
           sourceUrl: ksmChart.downloadUrl, jacketUrl: jacket, audioFile,
         };
       });
       await handleSaveGroupToCloud(items, 'nautica');
     } catch (err) { console.error('KSM cloud save failed:', err); }
     finally { setKsmDownloading(null); }
   };

  // ─── Grouped data ───
  const localGroups = useMemo(() => {
    const groups = groupLocalCharts(charts);
    if (!localSearch.trim()) return groups;
    const q = localSearch.toLowerCase();
    return groups.filter(g => g.title.toLowerCase().includes(q) || g.artist.toLowerCase().includes(q));
  }, [charts, localSearch]);

  // Reset local pagination when filter changes
  useEffect(() => { setLocalPage(1); }, [localSearch, charts.length]);
  // Reset cloud pagination on search/group changes (full index already loaded).
  useEffect(() => { setCloudPage(1); }, [cloudSearch, groupMode]);

  const localPaged = useMemo(() => {
    if (groupMode !== 'none') return localGroups; // no pagination when grouped
    const start = (localPage - 1) * LOCAL_PAGE_SIZE;
    return localGroups.slice(start, start + LOCAL_PAGE_SIZE);
  }, [localGroups, localPage, groupMode]);
  const localTotalPages = groupMode === 'none' ? Math.max(1, Math.ceil(localGroups.length / LOCAL_PAGE_SIZE)) : 1;

  /** Same as cloudRadarLabels but for local charts — already-parsed, so cheap. */
  const localRadarLabels = useMemo(() => {
    const m = new Map<string, string>();
    for (const g of localPaged) {
      try {
        const top = g.difficulties.reduce((a, b) => (a.level > b.level ? a : b));
        const profile = computeRadar(top.chart.chart);
        m.set(g.key, RADAR_LABELS[dominantAxis(profile)]);
      } catch { m.set(g.key, 'Unknown'); }
    }
    return m;
  }, [localPaged]);

  const filteredCloudCharts = useMemo(() => {
    let filtered = cloudCharts;
    if (cloudSourceFilter !== 'all') {
      filtered = filtered.filter(c => (c.chart_source || 'local') === cloudSourceFilter);
    }
    if (cloudSearch.trim()) {
      const q = cloudSearch.toLowerCase();
      filtered = filtered.filter(c => c.title.toLowerCase().includes(q) || c.artist.toLowerCase().includes(q));
    }
    return sortCloudCharts(filtered, cloudScores, cloudSortField, cloudSortDir);
  }, [cloudCharts, cloudSearch, cloudScores, cloudSortField, cloudSortDir, cloudSourceFilter]);

  const cloudGroups = useMemo(() => groupCloudCharts(filteredCloudCharts), [filteredCloudCharts]);
  // Pagination only applies when ungrouped — grouped views show every saved song.
  const cloudGroupsPaged = useMemo(() => {
    if (groupMode !== 'none') return cloudGroups;
    const start = (cloudPage - 1) * CLOUD_PAGE_SIZE;
    return cloudGroups.slice(start, start + CLOUD_PAGE_SIZE);
  }, [cloudGroups, cloudPage, groupMode]);
  const cloudTotalPages = groupMode === 'none' ? Math.max(1, Math.ceil(cloudGroups.length / CLOUD_PAGE_SIZE)) : 1;

  /**
   * Lazy radar labels for cloud groups. Initially empty; once a chart's ksh has
   * been fetched (e.g. when the user selects it), we compute the dominant axis
   * in the background. Groups without a label sort under "Unknown".
   */
  const cloudRadarLabels = cloudRadarLabelMap;

  /** Kick off ksh + parse for a cloud chart; populates parsedCloudCharts + radar map. */
  const ensureCloudParsed = useCallback(async (c: CloudChart, groupKey?: string) => {
    if (parsedCloudCharts.has(c.id)) return parsedCloudCharts.get(c.id)!;
    try {
      const chart = await parseCloudChartAsync(c);
      setParsedCloudCharts(prev => {
        if (prev.has(c.id)) return prev;
        const next = new Map(prev);
        next.set(c.id, chart);
        return next;
      });
      if (groupKey) {
        try {
          const profile = computeRadar(chart);
          const label = RADAR_LABELS[dominantAxis(profile)];
          setCloudRadarLabelMap(prev => {
            if (prev.get(groupKey) === label) return prev;
            const next = new Map(prev);
            next.set(groupKey, label);
            return next;
          });
        } catch { /* ignore */ }
      }
      return chart;
    } catch (err) { console.warn('parse cloud chart failed', err); return null; }
  }, [parsedCloudCharts]);

  const sortOptions: { field: SortField; label: string }[] = [
    { field: 'created_at', label: 'Date Added' },
    { field: 'title', label: 'Title' },
    { field: 'artist', label: 'Artist' },
    { field: 'level', label: 'Level' },
    { field: 'score', label: 'Score' },
    { field: 'grade', label: 'Grade' },
    { field: 'last_played', label: 'Last Played' },
  ];

  const groupOptions: { mode: GroupMode; label: string }[] = [
    { mode: 'none', label: 'No Grouping' },
    { mode: 'artist', label: 'By Artist' },
    { mode: 'level', label: 'By Level' },
    { mode: 'grade', label: 'By Grade' },
    { mode: 'radar', label: 'By Radar' },
  ];

  // ─── Render helpers ───
  const renderDiffPills = (
    difficulties: { diff: string; level: number }[],
    selectedDiff: number,
    onSelect: (idx: number) => void
  ) => (
    <div className="flex gap-1.5 flex-wrap">
      {difficulties.map((d, i) => {
        const col = getDiffColor(d.diff);
        const sel = selectedDiff === i;
        return (
          <button
            key={i}
            onClick={(e) => { e.stopPropagation(); onSelect(i); }}
            className="clip-hex-sm px-2.5 py-1 text-[10px] font-black tracking-[0.2em] transition-all"
            style={{
              background: sel
                ? `linear-gradient(135deg, ${col}, ${col}aa)`
                : `${col}1a`,
              color: sel ? '#FFF' : col,
              boxShadow: sel ? `0 0 14px ${col}88, inset 0 0 8px ${col}44` : 'none',
              textShadow: sel ? `0 0 8px ${col}` : 'none',
            }}
          >
            {d.diff.toUpperCase()} <span className="opacity-80">·</span> {d.level}
          </button>
        );
      })}
    </div>
  );

  const renderViewToggle = () => (
    <div className="flex rounded-lg overflow-hidden" style={{ border: '1px solid #222' }}>
      <button
        onClick={() => setViewMode('list')}
        className="p-2 transition-colors"
        style={{ background: viewMode === 'list' ? '#00BBFF22' : 'transparent', color: viewMode === 'list' ? '#00BBFF' : '#556' }}
      >
        <List className="w-4 h-4" />
      </button>
      <button
        onClick={() => setViewMode('grid')}
        className="p-2 transition-colors"
        style={{ background: viewMode === 'grid' ? '#00BBFF22' : 'transparent', color: viewMode === 'grid' ? '#00BBFF' : '#556' }}
      >
        <LayoutGrid className="w-4 h-4" />
      </button>
    </div>
  );

  const renderSearchBar = (value: string, onChange: (v: string) => void, extra?: React.ReactNode) => (
    <div className="flex gap-2 mb-4">
      <div className="flex-1 flex items-center gap-2 px-3 py-2 rounded-lg" style={{ background: '#111', border: '1px solid #222' }}>
        <Search className="w-4 h-4 shrink-0" style={{ color: '#556' }} />
        <input
          type="text"
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder="Search by title or artist..."
          className="flex-1 bg-transparent text-sm outline-none"
          style={{ color: '#FFF' }}
        />
      </div>
      {extra}
      {renderViewToggle()}
    </div>
  );

  // ─── Song card (list mode) ───
  const SongListItem: React.FC<{
    title: string; artist: string; bpm: string; jacketUrl?: string; jacketThumb?: string;
    difficulties: { diff: string; level: number }[];
    isSelected: boolean; selectedDiff: number;
    onSelect: () => void; onSelectDiff: (i: number) => void;
    extra?: React.ReactNode;
    actions?: React.ReactNode;
    /** Parsed chart for the currently-selected difficulty (for radar). */
    chart?: Chart;
  }> = ({ title, artist, bpm, jacketUrl, jacketThumb, difficulties, isSelected, selectedDiff, onSelect, onSelectDiff, extra, actions, chart }) => {
    const radar = useMemo(() => (isSelected && chart ? computeRadar(chart) : null), [isSelected, chart]);
    const accent = isSelected
      ? getDiffColor(difficulties[selectedDiff]?.diff || 'NOV')
      : '#00BBFF';
    // When selected: bigger jacket + radar to the right of it.
    const jacketSize = isSelected ? 'w-28 h-28' : 'w-14 h-14';
    return (
      <div
        onClick={onSelect}
        role="button" tabIndex={0}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(); } }}
        className="w-full text-left p-4 rounded-lg transition-all cursor-pointer"
        style={{
          background: isSelected ? 'rgba(0, 187, 255, 0.1)' : 'rgba(20, 20, 40, 0.6)',
          border: `1px solid ${isSelected ? '#00BBFF44' : '#222'}`,
        }}
      >
        <div className="flex items-start gap-3">
          {jacketUrl ? (
            <LazyJacket thumbSrc={jacketThumb} src={jacketUrl} className={`${jacketSize} rounded shrink-0 transition-all`} focused={isSelected} />
          ) : (
            <div className={`${jacketSize} rounded shrink-0 flex items-center justify-center transition-all`} style={{ background: '#151528' }}>
              <span className={isSelected ? 'text-4xl' : 'text-lg'} style={{ color: '#334' }}>♪</span>
            </div>
          )}
          <div className="flex-1 min-w-0">
            <div className={`font-bold text-white truncate ${isSelected ? 'text-base' : 'text-sm'}`}>{title}</div>
            <div className="text-xs mt-0.5 truncate" style={{ color: '#889' }}>{artist}</div>
            <div className="text-[10px] mt-0.5" style={{ color: '#556' }}>{bpm} BPM</div>
            <div className="mt-2">
              {renderDiffPills(difficulties, selectedDiff, onSelectDiff)}
            </div>
            {extra && <div className="mt-2">{extra}</div>}
          </div>
          {radar && (
            <div className="shrink-0" onClick={e => e.stopPropagation()}>
              <RadarChart profile={radar} size={140} color={accent} />
            </div>
          )}
        </div>
        {isSelected && actions && (
          <div className="mt-3 pt-3 border-t border-white/5" onClick={e => e.stopPropagation()}>
            {actions}
          </div>
        )}
      </div>
    );
  };

  // ─── Song card (grid mode) ───
  const SongGridItem: React.FC<{
    title: string; artist: string; jacketUrl?: string; jacketThumb?: string;
    difficulties: { diff: string; level: number }[];
    isSelected: boolean; selectedDiff: number;
    onSelect: () => void; onSelectDiff: (i: number) => void;
    actions?: React.ReactNode;
    chart?: Chart;
  }> = ({ title, artist, jacketUrl, jacketThumb, difficulties, isSelected, selectedDiff, onSelect, onSelectDiff, actions, chart }) => {
    const radar = useMemo(() => (isSelected && chart ? computeRadar(chart) : null), [isSelected, chart]);
    const accent = isSelected ? getDiffColor(difficulties[selectedDiff]?.diff || 'NOV') : '#00BBFF';
    // Intermittent fade for radar overlay (3s cycle: 1s in, 1s hold, 1s out, 1s gone)
    const [radarVisible, setRadarVisible] = React.useState(false);
    useEffect(() => {
      if (!radar) { setRadarVisible(false); return; }
      let cancelled = false;
      const tick = () => {
        if (cancelled) return;
        setRadarVisible(v => !v);
      };
      // Start hidden, fade in after a short delay
      setRadarVisible(false);
      const t0 = window.setTimeout(() => setRadarVisible(true), 300);
      const id = window.setInterval(tick, 2200);
      return () => { cancelled = true; clearTimeout(t0); clearInterval(id); };
    }, [radar]);

    return (
      <div
        onClick={onSelect}
        role="button" tabIndex={0}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(); } }}
        className="text-left rounded-lg overflow-hidden transition-all flex flex-col cursor-pointer"
        style={{
          background: isSelected ? 'rgba(0, 187, 255, 0.15)' : 'rgba(20, 20, 40, 0.6)',
          border: `2px solid ${isSelected ? '#00BBFF66' : '#1a1a2e'}`,
        }}
      >
        <div className="relative w-full aspect-square">
          {jacketUrl ? (
            <LazyJacket thumbSrc={jacketThumb} src={jacketUrl} className="w-full h-full" focused={isSelected} />
          ) : (
            <div className="w-full h-full flex items-center justify-center" style={{ background: '#151528' }}>
              <span className="text-3xl" style={{ color: '#334' }}>♪</span>
            </div>
          )}
          {radar && (
            <div
              className="absolute inset-0 flex items-center justify-center pointer-events-none"
              style={{
                background: 'rgba(6, 8, 18, 0.72)',
                opacity: radarVisible ? 1 : 0,
                transition: 'opacity 900ms ease-in-out',
              }}
            >
              <RadarChart profile={radar} size={210} color={accent} />
            </div>
          )}
        </div>
        <div className="p-2.5">
          <div className="font-bold text-white text-xs truncate">{title}</div>
          <div className="text-[10px] mt-0.5 truncate" style={{ color: '#889' }}>{artist}</div>
          <div className="mt-1.5">
            {renderDiffPills(difficulties, selectedDiff, onSelectDiff)}
          </div>
          {isSelected && actions && (
            <div className="mt-2 pt-2 border-t border-white/5 [&_>div]:flex-wrap [&_button]:min-w-0 [&_button]:px-2 [&_button]:text-xs" onClick={e => e.stopPropagation()}>
              {actions}
            </div>
          )}
        </div>
      </div>
    );
  };

  // Track which chart is being downloaded for the loading overlay
  const downloadingChart = ksmDownloading
    ? ksmAllCharts.find(c => c.id === ksmDownloading)
    : null;

  return (
    <MenuShell systemLabel="WEBVOLTEX // SONG SELECT" systemValue="MUSIC SELECT 01">

      {/* Loading overlay during chart downloads — without it the app looks frozen */}
      {ksmDownloading && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center backdrop-blur-md"
          style={{ background: 'rgba(4, 4, 12, 0.78)' }}>
          <NeonPanel size="md" background="rgba(15, 15, 32, 0.95)">
            <div className="flex flex-col items-center gap-5 px-10 py-8">
              <div className="relative w-16 h-16">
                <div className="absolute inset-0 rounded-full border-4 border-transparent animate-spin"
                  style={{ borderTopColor: '#00BBFF', borderRightColor: '#FF00AA', animationDuration: '1s' }} />
                <div className="absolute inset-2 rounded-full border-2 border-transparent animate-spin"
                  style={{ borderBottomColor: '#FF00AA', animationDuration: '1.4s', animationDirection: 'reverse' }} />
              </div>
              <div className="text-center">
                <div className="text-xs tracking-[0.4em] font-bold mb-2" style={{ color: '#00BBFF' }}>DOWNLOADING</div>
                {downloadingChart && (
                  <>
                    <div className="text-base font-bold text-white truncate max-w-[320px]">{downloadingChart.title}</div>
                    <div className="text-xs mt-1 truncate max-w-[320px]" style={{ color: '#778' }}>{downloadingChart.artist}</div>
                  </>
                )}
              </div>
            </div>
          </NeonPanel>
        </div>
      )}

      <div className="w-full flex flex-col items-center px-6 py-12">
        {/* Header */}
        <div className="w-full max-w-3xl flex items-center justify-between mb-6">
          <div>
            <h1 className="font-black tracking-[0.18em] animate-arcade-flicker"
              style={{
                fontSize: 'clamp(1.75rem, 4vw, 2.75rem)',
                lineHeight: 1,
                background: 'linear-gradient(180deg, #FFFFFF 0%, #00BBFF 55%, #FF00AA 100%)',
                WebkitBackgroundClip: 'text',
                WebkitTextFillColor: 'transparent',
                filter: 'drop-shadow(0 0 14px rgba(0, 187, 255, 0.4))',
              }}>
              SONG SELECT
            </h1>
            <p className="text-[10px] tracking-[0.4em] mt-1 font-mono" style={{ color: '#556' }}>
              MUSIC LIBRARY · CHOOSE YOUR TARGET
            </p>
          </div>
          <div className="flex items-center gap-2">
            {onBack && (
              <HexButton size="sm" accent="#778" onClick={onBack}>← MENU</HexButton>
            )}
            {user ? (
              <HexButton size="sm" accent="#FF5577" onClick={signOut} icon={<LogOut className="w-3.5 h-3.5" />}>
                SIGN OUT
              </HexButton>
            ) : (
              <HexButton size="sm" accent="#00BBFF" onClick={() => navigate('/auth')} icon={<LogIn className="w-3.5 h-3.5" />}>
                SIGN IN
              </HexButton>
            )}
            <HexButton size="sm" accent="#AA88FF" onClick={() => setSettingsOpen(true)} icon={<Settings className="w-3.5 h-3.5" />}>
              SYS
            </HexButton>
          </div>
        </div>

        {/* Controls info */}
        <div className="mb-6 flex gap-3 items-center flex-wrap justify-center">
          <div className="flex gap-1">
            {settings.keyBindings.knobLeft.map((k, i) => (
              <div key={`kl-${i}`} className="clip-hex-sm w-7 h-7 flex items-center justify-center text-xs font-bold" style={{ color: '#00BBFF', background: 'linear-gradient(135deg, #001a2e, #002844)', boxShadow: 'inset 0 0 6px #00BBFF44' }}>{k.toUpperCase()}</div>
            ))}
          </div>
          <span className="text-[10px] font-mono tracking-[0.3em]" style={{ color: '#00BBFF' }}>L-KNOB</span>
          <div className="flex gap-1">
            {settings.keyBindings.bt.map((k, i) => (
              <div key={`bt-${i}`} className="clip-hex-sm w-7 h-7 flex items-center justify-center text-xs font-bold" style={{ color: '#AAB', background: '#181828', boxShadow: 'inset 0 0 6px rgba(255,255,255,0.05)' }}>{k.toUpperCase()}</div>
            ))}
          </div>
          <span className="text-[10px] font-mono tracking-[0.3em]" style={{ color: '#778' }}>BT</span>
          <div className="flex gap-1">
            {settings.keyBindings.fx.map((k, i) => (
              <div key={`fx-${i}`} className="clip-hex-sm w-7 h-7 flex items-center justify-center text-xs font-bold" style={{ color: '#FA4', background: 'linear-gradient(135deg, #2a1100, #3a1a00)', boxShadow: 'inset 0 0 6px #FFAA0044' }}>{k.toUpperCase()}</div>
            ))}
          </div>
          <span className="text-[10px] font-mono tracking-[0.3em]" style={{ color: '#FA4' }}>FX</span>
          <div className="flex gap-1">
            {settings.keyBindings.knobRight.map((k, i) => (
              <div key={`kr-${i}`} className="clip-hex-sm w-7 h-7 flex items-center justify-center text-xs font-bold" style={{ color: '#FF00AA', background: 'linear-gradient(135deg, #1a0014, #2a001f)', boxShadow: 'inset 0 0 6px #FF00AA44' }}>{k.toUpperCase()}</div>
            ))}
          </div>
          <span className="text-[10px] font-mono tracking-[0.3em]" style={{ color: '#FF00AA' }}>R-KNOB</span>
        </div>

        {/* Hex tab navigation with sliding underline */}
        <div className="w-full max-w-3xl mb-6">
          <div className="flex gap-2 overflow-x-auto overflow-y-visible pt-3 pb-2">
            {([
              { id: 'cloud' as MenuTab, label: 'CLOUD', icon: <Cloud className="w-3.5 h-3.5" /> },
              { id: 'local' as MenuTab, label: 'LOCAL', icon: <FolderOpen className="w-3.5 h-3.5" /> },
              { id: 'ksm' as MenuTab, label: 'NAUTICA', icon: <Download className="w-3.5 h-3.5" /> },
              { id: 'cached' as MenuTab, label: `CACHED · ${cachedCharts.length}`, icon: <HardDrive className="w-3.5 h-3.5" /> },
            ]).map((tab, i) => {
              const sel = activeTab === tab.id;
              return (
                <div key={tab.id} className="relative">
                  <HexButton
                    size="sm"
                    accent={sel ? '#00BBFF' : '#445'}
                    focused={sel}
                    icon={tab.icon}
                    topLabel={`TAB 0${i + 1}`}
                    onClick={() => { setActiveTab(tab.id); setSelectedSongKey(null); setSelectedDiffIdx(0); }}
                  >
                    {tab.label}
                  </HexButton>
                  {sel && (
                    <span
                      className="absolute -bottom-1 left-3 right-3 h-[2px] origin-center"
                      style={{
                        background: 'linear-gradient(90deg, transparent, #00BBFF, #FF00AA, transparent)',
                        animation: 'arcade-tab-underline 280ms ease-out both',
                      }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Tab content */}
      <div className="w-full max-w-3xl">

        {/* ===== CLOUD TAB ===== */}
        {activeTab === 'cloud' && (
          <>
            {!user ? (
              <div className="text-center py-16">
                <Cloud className="w-10 h-10 mx-auto mb-4" style={{ color: '#334' }} />
                <p className="text-sm mb-4" style={{ color: '#556' }}>Sign in to save and browse your charts in the cloud.</p>
                <Button onClick={() => navigate('/auth')} className="px-6 py-2.5 font-bold tracking-wider text-sm" style={{ background: 'linear-gradient(135deg, #00BBFF, #0088CC)', border: 'none', color: '#FFF' }}>SIGN IN</Button>
              </div>
            ) : (
              <>
                {renderSearchBar(cloudSearch, setCloudSearch, (
                  <div className="flex gap-1.5">
                    <div className="relative">
                      <button onClick={() => { setShowSortMenu(!showSortMenu); setShowGroupMenu(false); }} className="flex items-center gap-1.5 px-3 py-2.5 rounded-lg text-xs" style={{ background: '#111', border: '1px solid #222', color: '#889' }}>
                        <ArrowUpDown className="w-3.5 h-3.5" />
                        {sortOptions.find(o => o.field === cloudSortField)?.label}
                        <ChevronDown className="w-3 h-3" />
                      </button>
                      {showSortMenu && (
                        <div className="absolute right-0 top-full mt-1 rounded-lg py-1 z-50 min-w-[160px]" style={{ background: '#1a1a2e', border: '1px solid #222' }}>
                          {sortOptions.map(opt => (
                            <button key={opt.field} onClick={() => {
                              if (cloudSortField === opt.field) setCloudSortDir(d => d === 'asc' ? 'desc' : 'asc');
                              else { setCloudSortField(opt.field); setCloudSortDir(opt.field === 'created_at' || opt.field === 'score' || opt.field === 'last_played' ? 'desc' : 'asc'); }
                              setShowSortMenu(false);
                            }} className="w-full text-left px-4 py-2 text-xs hover:bg-white/5 transition-colors flex items-center justify-between" style={{ color: cloudSortField === opt.field ? '#00BBFF' : '#889' }}>
                              {opt.label}
                              {cloudSortField === opt.field && <span className="text-[10px]">{cloudSortDir === 'asc' ? '↑' : '↓'}</span>}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="relative">
                      <button onClick={() => { setShowGroupMenu(!showGroupMenu); setShowSortMenu(false); }} className="flex items-center gap-1.5 px-3 py-2.5 rounded-lg text-xs" style={{ background: '#111', border: '1px solid #222', color: groupMode !== 'none' ? '#00BBFF' : '#889' }}>
                        {groupOptions.find(o => o.mode === groupMode)?.label}
                        <ChevronDown className="w-3 h-3" />
                      </button>
                      {showGroupMenu && (
                        <div className="absolute right-0 top-full mt-1 rounded-lg py-1 z-50 min-w-[140px]" style={{ background: '#1a1a2e', border: '1px solid #222' }}>
                          {groupOptions.map(opt => (
                            <button key={opt.mode} onClick={() => { setGroupMode(opt.mode); setShowGroupMenu(false); }}
                              className="w-full text-left px-4 py-2 text-xs hover:bg-white/5 transition-colors"
                              style={{ color: groupMode === opt.mode ? '#00BBFF' : '#889' }}>
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex rounded-lg overflow-hidden" style={{ border: '1px solid #222' }}>
                      {([
                        { v: 'all' as const, label: 'ALL' },
                        { v: 'local' as const, label: 'LOCAL' },
                        { v: 'nautica' as const, label: 'NAUTICA' },
                      ]).map(opt => (
                        <button key={opt.v} onClick={() => setCloudSourceFilter(opt.v)}
                          className="px-2.5 py-2 text-[10px] font-bold tracking-wider transition-colors"
                          style={{
                            background: cloudSourceFilter === opt.v ? '#00BBFF22' : 'transparent',
                            color: cloudSourceFilter === opt.v ? '#00BBFF' : '#556',
                          }}>
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}

                {cloudLoading ? (
                  <div className="text-center py-12">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2" style={{ color: '#00BBFF' }} />
                    <p className="text-xs" style={{ color: '#556' }}>Loading cloud charts...</p>
                  </div>
                ) : cloudGroups.length > 0 ? (
                  <>
                    {bucketByMode(
                      cloudGroupsPaged,
                      groupMode,
                      g => cloudScores.get(g.difficulties[0]?.chart.id || '')?.grade,
                      g => cloudRadarLabels.get(g.key),
                    ).map(bucket => {
                      // In list view + a real grouping, the bucket is a collapsible folder.
                      const isFolder = viewMode === 'list' && groupMode !== 'none' && !!bucket.label;
                      const folderKey = `cloud:${bucket.label}`;
                      const open = !isFolder || expandedFolders.has(folderKey);
                      return (
                      <div key={bucket.label || 'all'} className="mb-3">
                        {bucket.label && (
                          isFolder ? (
                            <button
                              onClick={() => toggleFolder('cloud', bucket.label)}
                              className="w-full flex items-center gap-2 text-[10px] font-mono tracking-[0.3em] mb-2 px-2 py-2 rounded transition-colors hover:bg-white/5"
                              style={{ color: '#00BBFF', background: 'rgba(0,187,255,0.05)', borderLeft: '3px solid #00BBFF' }}>
                              {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                              {open ? <FolderOpen className="w-3.5 h-3.5" /> : <Folder className="w-3.5 h-3.5" />}
                              <span className="flex-1 text-left">{bucket.label.toUpperCase()}</span>
                              <span style={{ color: '#445' }}>{bucket.items.length}</span>
                            </button>
                          ) : (
                            <div className="text-[10px] font-mono tracking-[0.3em] mb-2 px-2 py-1 rounded" style={{ color: '#00BBFF', background: 'rgba(0,187,255,0.05)', borderLeft: '3px solid #00BBFF' }}>
                              {bucket.label.toUpperCase()} <span style={{ color: '#445' }}>· {bucket.items.length}</span>
                            </div>
                          )
                        )}
                        {open && (
                        <div className={viewMode === 'grid' ? 'grid grid-cols-2 sm:grid-cols-3 gap-3' : 'flex flex-col gap-2'}>
                          {bucket.items.map(g => {
                            const isSelected = selectedSongKey === g.key;
                            const diffIdx = isSelected ? Math.min(selectedDiffIdx, g.difficulties.length - 1) : 0;
                            const selChart = g.difficulties[diffIdx].chart;
                            const bestScore = cloudScores.get(selChart.id);
                            const parsedSel = parsedCloudCharts.get(selChart.id);

                            // Per-difficulty jacket: prefer the selected diff's
                            // own jacket (lazy-fetched), fall back to any other
                            // diff's jacket so a placeholder is rare.
                            const selJacket = cloudJacketMap.get(selChart.id) ?? selChart.jacket_url ?? null;
                            const selThumb  = cloudThumbMap.get(selChart.id) ?? selChart.jacket_thumb ?? null;
                            const fallbackJacket = g.difficulties
                              .map(d => cloudJacketMap.get(d.chart.id) ?? d.chart.jacket_url)
                              .find(j => !!j) || undefined;
                            const displayJacket = selJacket || fallbackJacket;
                            const displayThumb  = selThumb || displayJacket;

                            const scoreExtra = bestScore ? (
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-bold" style={{ color: getGradeColor(bestScore.grade) }}>{bestScore.grade}</span>
                                <span className="text-[10px] font-mono" style={{ color: '#667' }}>{bestScore.score.toString().padStart(8, '0')}</span>
                                {bestScore.cleared && <span className="text-[10px]" style={{ color: '#00FF88' }}>✓ CLEAR</span>}
                              </div>
                            ) : undefined;

                            const launchCloud = async (practiceMode: boolean) => {
                              const chart = parsedSel ?? await ensureCloudParsed(selChart, g.key);
                              if (!chart) return;
                              const audio = await getCloudChartAudio(selChart.id);
                              const jacketForGame = displayJacket || (await getCloudChartJacketUrl(selChart.id)) || undefined;
                              onStartGame(chart, audio, selChart.id, jacketForGame || undefined, practiceMode);
                            };
                            const downloadZip = async () => {
                              const full = await getCloudChartFull(selChart.id);
                              if (!full) return;
                              const zip = new JSZip();
                              const stem = sanitizeFilename(`${full.meta.title} [${full.meta.difficulty}]`);
                              zip.file(`${stem}.ksh`, full.ksh);
                              if (full.audio) zip.file('audio.ogg', full.audio as any);
                              if (full.jacket && full.jacket.startsWith('data:')) {
                                const m = full.jacket.match(/^data:(.+?);base64,(.+)$/);
                                if (m) {
                                  const bin = atob(m[2]);
                                  const bytes = new Uint8Array(bin.length);
                                  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
                                  const ext = m[1].split('/')[1] || 'png';
                                  zip.file(`jacket.${ext}`, bytes);
                                }
                              }
                              const blob = await zip.generateAsync({ type: 'blob' });
                              triggerDownload(blob, `${stem}.zip`);
                            };

                            const actions = (
                              <div className="flex gap-2">
                                <Button onClick={() => launchCloud(false)} className="flex-1 py-2 text-sm font-bold tracking-wider" style={{ background: 'linear-gradient(135deg, #FF00AA, #CC0088)', border: 'none', color: '#FFF' }}>
                                  START
                                </Button>
                                <Button onClick={() => launchCloud(true)} className="px-3 py-2 text-sm font-bold tracking-wider" style={{ background: 'linear-gradient(135deg, #00BBFF, #0077AA)', border: 'none', color: '#FFF' }}>
                                  PRACTICE
                                </Button>
                                <Button onClick={downloadZip} className="px-3 py-2" style={{ background: '#00FF8822', color: '#00FF88', border: '1px solid #00FF8833' }} title="Download chart bundle (.zip)">
                                  <Download className="w-4 h-4" />
                                </Button>
                                {selChart.user_id === user?.id && (
                                  <Button onClick={() => handleDeleteCloud(selChart.id)} className="px-3 py-2" style={{ background: '#FF222222', color: '#FF4444', border: '1px solid #FF222233' }}>
                                    <Trash2 className="w-4 h-4" />
                                  </Button>
                                )}
                              </div>
                            );

                            const onSelect = () => {
                              const next = isSelected ? null : g.key;
                              setSelectedSongKey(next);
                              setSelectedDiffIdx(0);
                              if (next) {
                                ensureCloudParsed(selChart, g.key);
                                ensureCloudJacket(selChart.id);
                              }
                            };

                            // Kick off lazy jacket fetch for the visible diff (debounced via map dedupe).
                            if (!cloudJacketMap.has(selChart.id)) {
                              ensureCloudJacket(selChart.id);
                            }

                            return viewMode === 'grid' ? (
                              <SongGridItem
                                key={g.key} title={g.title} artist={g.artist} jacketUrl={displayJacket} jacketThumb={displayThumb}
                                difficulties={g.difficulties} isSelected={isSelected}
                                selectedDiff={diffIdx}
                                onSelect={onSelect}
                                onSelectDiff={i => {
                                  setSelectedDiffIdx(i);
                                  ensureCloudParsed(g.difficulties[i].chart, g.key);
                                  ensureCloudJacket(g.difficulties[i].chart.id);
                                }}
                                actions={actions}
                                chart={isSelected ? parsedSel : undefined}
                              />
                            ) : (
                              <SongListItem
                                key={g.key} title={g.title} artist={g.artist} bpm={g.bpm} jacketUrl={displayJacket} jacketThumb={displayThumb}
                                difficulties={g.difficulties} isSelected={isSelected}
                                selectedDiff={diffIdx}
                                onSelect={onSelect}
                                onSelectDiff={i => {
                                  setSelectedDiffIdx(i);
                                  ensureCloudParsed(g.difficulties[i].chart, g.key);
                                  ensureCloudJacket(g.difficulties[i].chart.id);
                                }}
                                extra={scoreExtra}
                                actions={actions}
                                chart={isSelected ? parsedSel : undefined}
                              />
                            );
                          })}
                        </div>
                        )}
                      </div>
                    );})}
                    {groupMode === 'none' && (
                      <PagerBar page={cloudPage} totalPages={cloudTotalPages} loading={cloudLoading} onPage={p => { setSelectedSongKey(null); setCloudPage(p); }} />
                    )}
                    <div className="text-center text-[10px] mt-2" style={{ color: '#445' }}>{cloudTotal} chart{cloudTotal !== 1 ? 's' : ''} total</div>
                  </>
                ) : (
                  <div
                    className="text-center py-12 rounded-xl transition-all"
                    style={{
                      border: `2px dashed ${cloudDragOver ? '#00BBFF' : '#222'}`,
                      background: cloudDragOver ? 'rgba(0, 187, 255, 0.06)' : 'transparent',
                    }}
                    onDragOver={e => { e.preventDefault(); setCloudDragOver(true); }}
                    onDragLeave={() => setCloudDragOver(false)}
                    onDrop={e => { setCloudDragOver(false); handleCloudDrop(e); }}
                  >
                    <Cloud className="w-8 h-8 mx-auto mb-3" style={{ color: cloudDragOver ? '#00BBFF' : '#334' }} />
                    <p className="text-sm" style={{ color: cloudDragOver ? '#00BBFF' : '#556' }}>
                      {cloudDragOver ? 'Drop to upload charts' : (cloudSearch ? `No charts matching "${cloudSearch}"` : 'No charts saved yet.')}
                    </p>
                    <p className="text-xs mt-1" style={{ color: '#334' }}>Drag & drop .ksh/.zip/folders here, or download from Nautica.</p>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* ===== LOCAL TAB ===== */}
        {activeTab === 'local' && (
          <>
            <div
              className="mb-6 flex flex-col items-center gap-4 rounded-xl p-6 transition-all"
              style={{
                border: `2px dashed ${localDragOver ? '#00BBFF' : '#333'}`,
                background: localDragOver ? 'rgba(0, 187, 255, 0.06)' : 'transparent',
              }}
              onDragOver={e => { e.preventDefault(); setLocalDragOver(true); }}
              onDragLeave={() => setLocalDragOver(false)}
              onDrop={e => { setLocalDragOver(false); handleLocalDrop(e); }}
            >
              <input ref={fileInputRef} type="file" accept=".ksh,.zip,.ogg,.mp3,.wav,.m4a,.flac,.png,.jpg,.jpeg,.bmp,.gif,.webp" multiple onChange={handleFileImport} className="hidden" />
              <input ref={folderInputRef} type="file" {...{ webkitdirectory: '', directory: '' } as any} onChange={handleFileImport} className="hidden" />
              <div className="flex gap-3">
                <Button onClick={() => fileInputRef.current?.click()} className="px-6 py-3 rounded-lg font-bold tracking-wider" style={{ background: 'linear-gradient(135deg, #00BBFF, #0088CC)', border: 'none', color: '#FFF' }}>
                  IMPORT FILES
                </Button>
                <Button onClick={() => folderInputRef.current?.click()} className="px-6 py-3 rounded-lg font-bold tracking-wider" style={{ background: 'linear-gradient(135deg, #8844FF, #6622CC)', border: 'none', color: '#FFF' }}>
                  IMPORT FOLDER
                </Button>
              </div>
              <p className="text-xs" style={{ color: localDragOver ? '#00BBFF' : '#445' }}>
                {localDragOver ? 'Drop .ksh, .zip, or chart folder here' : 'Drag & drop or click to import .ksh, .zip, audio, or entire chart folders'}
              </p>
            </div>

            {charts.length > 0 && (
              <>
                {renderSearchBar(localSearch, setLocalSearch, (
                  <div className="relative">
                    <button onClick={() => setShowGroupMenu(!showGroupMenu)} className="flex items-center gap-1.5 px-3 py-2.5 rounded-lg text-xs" style={{ background: '#111', border: '1px solid #222', color: groupMode !== 'none' ? '#00BBFF' : '#889' }}>
                      {groupOptions.find(o => o.mode === groupMode)?.label}
                      <ChevronDown className="w-3 h-3" />
                    </button>
                    {showGroupMenu && (
                      <div className="absolute right-0 top-full mt-1 rounded-lg py-1 z-50 min-w-[140px]" style={{ background: '#1a1a2e', border: '1px solid #222' }}>
                        {groupOptions.map(opt => (
                          <button key={opt.mode} onClick={() => { setGroupMode(opt.mode); setShowGroupMenu(false); }}
                            className="w-full text-left px-4 py-2 text-xs hover:bg-white/5 transition-colors"
                            style={{ color: groupMode === opt.mode ? '#00BBFF' : '#889' }}>
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}

                {bucketByMode(localPaged, groupMode, undefined, g => localRadarLabels.get(g.key)).map(bucket => {
                  const isFolder = viewMode === 'list' && groupMode !== 'none' && !!bucket.label;
                  const folderKey = `local:${bucket.label}`;
                  const open = !isFolder || expandedFolders.has(folderKey);
                  return (
                  <div key={bucket.label || 'all'} className="mb-3">
                    {bucket.label && (
                      isFolder ? (
                        <button
                          onClick={() => toggleFolder('local', bucket.label)}
                          className="w-full flex items-center gap-2 text-[10px] font-mono tracking-[0.3em] mb-2 px-2 py-2 rounded transition-colors hover:bg-white/5"
                          style={{ color: '#00BBFF', background: 'rgba(0,187,255,0.05)', borderLeft: '3px solid #00BBFF' }}>
                          {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                          {open ? <FolderOpen className="w-3.5 h-3.5" /> : <Folder className="w-3.5 h-3.5" />}
                          <span className="flex-1 text-left">{bucket.label.toUpperCase()}</span>
                          <span style={{ color: '#445' }}>{bucket.items.length}</span>
                        </button>
                      ) : (
                        <div className="text-[10px] font-mono tracking-[0.3em] mb-2 px-2 py-1 rounded" style={{ color: '#00BBFF', background: 'rgba(0,187,255,0.05)', borderLeft: '3px solid #00BBFF' }}>
                          {bucket.label.toUpperCase()} <span style={{ color: '#445' }}>· {bucket.items.length}</span>
                        </div>
                      )
                    )}
                    {open && (
                    <div className={viewMode === 'grid' ? 'grid grid-cols-2 sm:grid-cols-3 gap-3' : 'flex flex-col gap-2'}>
                      {bucket.items.map(g => {
                        const isSelected = selectedSongKey === g.key;
                        const dIdx = isSelected ? Math.min(selectedDiffIdx, g.difficulties.length - 1) : 0;
                        const sel = g.difficulties[dIdx].chart;
                        const actions = (
                          <div className="flex gap-2">
                            <Button onClick={() => onStartGame(sel.chart, sel.audioFile, undefined, sel.jacketUrl, undefined, sel.sampleFiles)}
                              className="flex-1 py-2 text-sm font-bold tracking-wider" style={{ background: 'linear-gradient(135deg, #FF00AA, #CC0088)', border: 'none', color: '#FFF' }}>
                              START
                            </Button>
                            <Button onClick={() => onStartGame(sel.chart, sel.audioFile, undefined, sel.jacketUrl, true, sel.sampleFiles)}
                              className="px-3 py-2 text-sm font-bold tracking-wider" style={{ background: 'linear-gradient(135deg, #00BBFF, #0077AA)', border: 'none', color: '#FFF' }}>
                              PRACTICE
                            </Button>
                            {user && sel.kshContent && (
                              <Button
                                onClick={() => handleSaveGroupToCloud(
                                  g.difficulties
                                    .filter(d => d.chart.kshContent)
                                    .map(d => ({
                                      kshContent: d.chart.kshContent!,
                                      chart: d.chart.chart,
                                      jacketUrl: d.chart.jacketUrl,
                                      audioFile: d.chart.audioFile,
                                    })),
                                )}
                                disabled={cloudSaving}
                                title={`Upload all ${g.difficulties.length} difficulties to cloud`}
                                className="px-3 py-2" style={{ background: '#00BBFF22', color: '#00BBFF', border: '1px solid #00BBFF33' }}>
                                {cloudSaving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                              </Button>
                            )}
                          </div>
                        );
                        return viewMode === 'grid' ? (
                          <SongGridItem
                            key={g.key} title={g.title} artist={g.artist} jacketUrl={g.jacketUrl} jacketThumb={g.jacketUrl}
                            difficulties={g.difficulties} isSelected={isSelected}
                            selectedDiff={dIdx}
                            onSelect={() => { setSelectedSongKey(isSelected ? null : g.key); setSelectedDiffIdx(0); }}
                            onSelectDiff={i => setSelectedDiffIdx(i)}
                            actions={actions}
                            chart={isSelected ? sel.chart : undefined}
                          />
                        ) : (
                          <SongListItem
                            key={g.key} title={g.title} artist={g.artist} bpm={g.bpm} jacketUrl={g.jacketUrl} jacketThumb={g.jacketUrl}
                            difficulties={g.difficulties} isSelected={isSelected}
                            selectedDiff={dIdx}
                            onSelect={() => { setSelectedSongKey(isSelected ? null : g.key); setSelectedDiffIdx(0); }}
                            onSelectDiff={i => setSelectedDiffIdx(i)}
                            extra={g.hasAudio ? <span className="text-[10px]" style={{ color: '#556' }}>🎵 Audio</span> : undefined}
                            actions={actions}
                            chart={isSelected ? sel.chart : undefined}
                          />
                        );
                      })}
                    </div>
                    )}
                  </div>
                );})}
                {groupMode === 'none' && (
                  <PagerBar page={localPage} totalPages={localTotalPages} onPage={p => { setSelectedSongKey(null); setLocalPage(p); }} />
                )}
                <div className="text-center text-[10px] mt-2" style={{ color: '#445' }}>{localGroups.length} song{localGroups.length !== 1 ? 's' : ''} loaded</div>
              </>
            )}
          </>
        )}

        {/* ===== NAUTICA TAB ===== */}
        {activeTab === 'ksm' && (
          <>
            <div className="flex gap-2 mb-4">
              <input type="text" value={ksmSearch} onChange={e => setKsmSearch(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleKsmSearch()}
                placeholder="Filter charts by title or artist..." className="flex-1 px-4 py-2.5 rounded-lg text-sm" style={{ background: '#111', border: '1px solid #222', color: '#FFF', outline: 'none' }} />
              <Button onClick={handleKsmSearch} disabled={ksmLoading} className="px-4 py-2.5" style={{ background: '#00BBFF22', color: '#00BBFF', border: '1px solid #00BBFF33' }}>
                {ksmLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              </Button>
            </div>
            {!ksmFetched && (
              <div className="flex justify-center mb-6">
                <Button onClick={fetchLatestCharts} disabled={ksmLoading} className="px-6 py-2.5 font-bold tracking-wider text-sm" style={{ background: 'linear-gradient(135deg, #00BBFF, #0088CC)', border: 'none', color: '#FFF' }}>
                  {ksmLoading ? <RefreshCw className="w-4 h-4 animate-spin mr-2" /> : null} CHECK LATEST CHARTS
                </Button>
              </div>
            )}
            {ksmFetched && (
              <div className="flex justify-between items-center mb-4">
                <p className="text-xs" style={{ color: '#556' }}>{ksmResults.length} chart{ksmResults.length !== 1 ? 's' : ''}{ksmSearch ? ` matching "${ksmSearch}"` : ''}</p>
                <Button onClick={fetchLatestCharts} disabled={ksmLoading} className="px-3 py-1.5 text-xs" style={{ background: 'transparent', color: '#556', border: '1px solid #222' }}>
                  {ksmLoading ? <RefreshCw className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
                </Button>
              </div>
            )}
            {ksmResults.length > 0 ? (
              <div className="flex flex-col gap-2">
                {ksmResults.map(chart => (
                  <div key={chart.id} className="flex items-center justify-between p-4 rounded-lg" style={{ background: 'rgba(20, 20, 40, 0.6)', border: '1px solid #222' }}>
                    <div className="flex items-start gap-3 flex-1 min-w-0">
                      {chart.jacketUrl ? (
                        <img src={chart.jacketUrl} alt="" className="w-12 h-12 rounded object-cover shrink-0" />
                      ) : (
                        <div className="w-12 h-12 rounded shrink-0 flex items-center justify-center" style={{ background: '#151528' }}>
                          <span className="text-lg" style={{ color: '#334' }}>♪</span>
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="font-bold text-white text-sm truncate">{chart.title}</div>
                        <div className="text-xs mt-1 truncate" style={{ color: '#889' }}>{chart.artist}</div>
                        <div className="text-xs mt-1" style={{ color: '#556' }}>
                          {chart.bpm ? `${chart.bpm} BPM · ` : ''}{Array.isArray(chart.difficulty) ? chart.difficulty.map((d: any) => `Lv.${d.level}`).join(', ') : `${chart.difficulty} Lv.${chart.level}`}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button onClick={() => saveKSMToDevice(chart)} disabled={ksmDownloading === chart.id}
                        className="p-2 rounded hover:bg-white/5 transition-colors" title="Save to device">
                        <Download className="w-3.5 h-3.5" style={{ color: '#00FF88' }} />
                      </button>
                      <button onClick={() => downloadKSMChart(chart)} disabled={ksmDownloading === chart.id}
                        className="p-2 rounded hover:bg-white/5 transition-colors" title="Save to cache">
                        <HardDrive className="w-3.5 h-3.5" style={{ color: '#FFAA00' }} />
                      </button>
                      {user && (
                        <button onClick={() => saveKSMToCloud(chart)} disabled={ksmDownloading === chart.id || cloudSaving}
                          className="p-2 rounded hover:bg-white/5 transition-colors" title="Save to cloud">
                          <Cloud className="w-3.5 h-3.5" style={{ color: '#00BBFF' }} />
                        </button>
                      )}
                      {ksmDownloading === chart.id && <RefreshCw className="w-3.5 h-3.5 animate-spin ml-1" style={{ color: '#556' }} />}
                    </div>
                  </div>
                ))}
                {ksmCurrentPage < ksmLastPage && !ksmSearch && (
                  <Button onClick={loadMoreCharts} disabled={ksmLoading} className="w-full mt-3 py-2.5 font-bold tracking-wider text-xs" style={{ background: '#00BBFF11', color: '#00BBFF', border: '1px solid #00BBFF22' }}>
                    {ksmLoading ? <RefreshCw className="w-3.5 h-3.5 animate-spin mr-2" /> : null}
                    LOAD MORE (page {ksmCurrentPage}/{ksmLastPage} · {ksmAllCharts.length}/{ksmTotal} charts)
                  </Button>
                )}
              </div>
            ) : ksmFetched ? (
              <div className="text-center py-12"><p className="text-sm" style={{ color: '#556' }}>No charts found{ksmSearch ? ` matching "${ksmSearch}"` : ''}.</p></div>
            ) : (
              <div className="text-center py-12">
                <p className="text-sm" style={{ color: '#556' }}>Press "Check Latest Charts" or enter a search term to browse Nautica charts.</p>
                <p className="text-xs mt-2" style={{ color: '#334' }}>Downloaded charts will be cached for offline play.</p>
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
                    <button onClick={() => { setSelectedSongKey(c.id); setSelectedDiffIdx(0); }}
                      className="flex-1 text-left p-4 rounded-lg transition-all"
                      style={{
                        background: selectedSongKey === c.id ? 'rgba(0, 187, 255, 0.1)' : 'rgba(20, 20, 40, 0.6)',
                        border: `1px solid ${selectedSongKey === c.id ? '#00BBFF44' : '#222'}`,
                      }}>
                      <div className="flex items-start gap-3">
                        {c.jacketUrl ? <img src={c.jacketUrl} alt="" className="w-12 h-12 rounded object-cover shrink-0" /> : null}
                        <div className="flex-1 min-w-0">
                          <div className="font-bold text-white text-sm truncate">{c.title}</div>
                          <div className="text-xs mt-0.5 truncate" style={{ color: '#889' }}>{c.artist}</div>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-xs font-bold px-2 py-0.5 rounded" style={{ background: getDiffColor(c.difficulty) + '22', color: getDiffColor(c.difficulty) }}>{c.difficulty} Lv.{c.level}</span>
                            <span className="text-[10px]" style={{ color: '#556' }}>{c.bpm} BPM{c.audioBlob ? ' · 🎵' : ''}</span>
                          </div>
                        </div>
                      </div>
                    </button>
                    <div className="flex flex-col gap-1">
                      {user && (
                        <button onClick={() => handleSaveToCloud(c.kshContent, c.chart, c.sourceUrl, c.jacketUrl)} disabled={cloudSaving}
                          className="p-2 rounded hover:bg-blue-500/10 transition-colors" title="Save to cloud">
                          <Upload className="w-4 h-4" style={{ color: '#00BBFF' }} />
                        </button>
                      )}
                      <button onClick={() => handleDeleteCached(c.id)} className="p-2 rounded hover:bg-red-500/10 transition-colors">
                        <Trash2 className="w-4 h-4" style={{ color: '#FF4444' }} />
                      </button>
                    </div>
                  </div>
                ))}
                {selectedSongKey && cachedCharts.find(c => c.id === selectedSongKey) && (
                  <Button onClick={() => handlePlayCached(cachedCharts.find(c => c.id === selectedSongKey)!)}
                    className="w-full mt-4 py-3 font-bold tracking-wider" style={{ background: 'linear-gradient(135deg, #FF00AA, #CC0088)', border: 'none', color: '#FFF' }}>
                    START GAME
                  </Button>
                )}
              </div>
            ) : (
              <div className="text-center py-12">
                <HardDrive className="w-8 h-8 mx-auto mb-3" style={{ color: '#334' }} />
                <p className="text-sm" style={{ color: '#556' }}>No cached charts yet.</p>
                <p className="text-xs mt-1" style={{ color: '#334' }}>Download charts from Nautica or import local files.</p>
              </div>
            )}
          </>
        )}
      </div>

      {/* Demo buttons */}
      <div className="mt-8 flex flex-col items-center gap-2">
        <button onClick={handlePlayDemo} className="text-xs underline transition-colors" style={{ color: '#556' }}
          onMouseOver={(e) => (e.currentTarget.style.color = '#AAB')} onMouseOut={(e) => (e.currentTarget.style.color = '#556')}>
          Play Demo Chart (no audio)
        </button>
        <button onClick={handlePlayLaserDebug} className="text-xs underline transition-colors" style={{ color: '#00BBFF55' }}
          onMouseOver={(e) => (e.currentTarget.style.color = '#00BBFF')} onMouseOut={(e) => (e.currentTarget.style.color = '#00BBFF55')}>
          Play Laser Debug Chart (no audio)
        </button>
        </div>
      </div>

      <SettingsMenu isOpen={settingsOpen} onClose={() => setSettingsOpen(false)} onSettingsChange={setSettings} />
    </MenuShell>
  );
};

export default SongSelect;
