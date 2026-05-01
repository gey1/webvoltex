import { supabase } from '@/integrations/supabase/client';
import { parseKSH, Chart } from './kshParser';
import { GameState, calculateScore, getGrade, calculateExScore, getTotalObjects } from './gameEngine';
import { compressJacket } from './imageCompress';

export interface CloudChart {
  id: string;
  user_id: string;
  title: string;
  artist: string;
  difficulty: string;
  level: number;
  bpm: string;
  ksh_content: string;
  jacket_url: string | null;
  /** Tiny WebP thumbnail (data URL) for fast list rendering. Falls back to jacket_url. */
  jacket_thumb?: string | null;
  source_url: string | null;
  chart_source: string;
  note_count: number;
  audio_data?: string | null;
  created_at: string;
  updated_at: string;
  // Joined score data (best)
  best_score?: number;
  best_grade?: string;
}

export interface CloudScore {
  id: string;
  chart_id: string;
  score: number;
  grade: string;
  ex_score: number;
  max_combo: number;
  gauge: number;
  gauge_type: string;
  cleared: boolean;
  created_at: string;
  last_played_at?: string;
}

export type SortField = 'title' | 'artist' | 'level' | 'created_at' | 'score' | 'grade' | 'last_played';
export type SortDir = 'asc' | 'desc';
export type GroupMode = 'none' | 'artist' | 'level' | 'grade' | 'radar';

async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  let binary = '';
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)) as any);
  }
  return btoa(binary);
}

async function blobUrlToDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  } catch (e) { console.warn('blobUrlToDataUrl failed', e); return null; }
}

export async function saveChartToCloud(
  kshContent: string,
  chart: Chart,
  sourceUrl?: string,
  jacketUrl?: string,
  audioFile?: File | null,
  chartSource: 'local' | 'nautica' = 'local',
): Promise<string | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  let jacket: string | null = jacketUrl || null;
  if (jacket && jacket.startsWith('blob:')) {
    jacket = (await blobUrlToDataUrl(jacket)) ?? null;
  }
  let jacketThumb: string | null = null;
  if (jacket) {
    try { jacketThumb = await compressJacket(jacket, { maxSize: 96, quality: 0.7 }); }
    catch { jacketThumb = jacket; }
  }

  let audioPayload: string | null = null;
  if (audioFile) {
    try {
      const b64 = await fileToBase64(audioFile);
      const bin = atob(b64);
      let hex = '\\x';
      for (let i = 0; i < bin.length; i++) hex += bin.charCodeAt(i).toString(16).padStart(2, '0');
      audioPayload = hex;
    } catch (e) { console.warn('audio encode failed', e); }
  }

  // Duplicate detection: look for existing charts with same title + artist +
  // difficulty owned by this user AND matching source category.
  // Nautica charts are only matched against other Nautica charts; local vs local.
  const title = chart.meta.title || 'Untitled';
  const artist = chart.meta.artist || 'Unknown';
  const difficulty = chart.meta.difficulty || 'NOV';
  const { data: dupes } = await supabase
    .from('charts')
    .select('id,created_at')
    .eq('user_id', user.id)
    .eq('title', title)
    .eq('artist', artist)
    .eq('difficulty', difficulty)
    .eq('chart_source', chartSource)
    .order('created_at', { ascending: false });

  // If duplicates exist, delete the oldest ones (keep the newest to be replaced).
  if (dupes && dupes.length > 0) {
    // Delete ALL existing copies — we're about to insert the replacement.
    const idsToDelete = (dupes as any[]).map((d: any) => d.id);
    for (const id of idsToDelete) {
      await supabase.from('charts').delete().eq('id', id);
      // Clear caches
      kshCache.delete(id);
      thumbCache.delete(id);
      jacketUrlCache.delete(id);
    }
  }

  const { data, error } = await supabase.from('charts').insert({
    user_id: user.id,
    title,
    artist,
    difficulty,
    level: chart.meta.level || 1,
    bpm: chart.meta.bpm || '',
    ksh_content: kshContent,
    jacket_url: jacket,
    jacket_thumb: jacketThumb,
    source_url: sourceUrl || null,
    note_count: chart.notes.length,
    audio_data: audioPayload,
    chart_source: chartSource,
  } as any).select('id').single();

  if (error) { console.error('Save chart error:', error); return null; }
  return (data as any)?.id || null;
}

/** Build a playable File from cloud audio_data (bytea returned as `\x...` hex string or base64). */
export function cloudAudioToFile(audio_data: string | null | undefined, name = 'audio.ogg'): File | null {
  if (!audio_data) return null;
  try {
    let bytes: Uint8Array;
    if (audio_data.startsWith('\\x')) {
      const hex = audio_data.slice(2);
      bytes = new Uint8Array(hex.length / 2);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    } else {
      const bin = atob(audio_data);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    }
    return new File([bytes as BlobPart], name, { type: 'audio/ogg' });
  } catch (e) { console.warn('cloudAudioToFile failed', e); return null; }
}

/** Returns the raw bytes of cloud audio (no File wrapper). */
export function cloudAudioToBytes(audio_data: string | null | undefined): Uint8Array | null {
  if (!audio_data) return null;
  try {
    if (audio_data.startsWith('\\x')) {
      const hex = audio_data.slice(2);
      const bytes = new Uint8Array(hex.length / 2);
      for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
      return bytes;
    }
    const bin = atob(audio_data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch { return null; }
}

// Slim list query: NO ksh_content (50-130KB each) and NO jacket_thumb in initial
// fetch — those bloat payload massively. Thumbs come from a separate small fetch.
const CLOUD_LIST_COLS = 'id,user_id,title,artist,difficulty,level,bpm,jacket_url,source_url,note_count,created_at,updated_at';

// Even slimmer "index" query: only basic info needed to render placeholder rows.
// jacket comes via a separate lazy fetch (getCloudChartThumb).
const CLOUD_INDEX_COLS = 'id,user_id,title,artist,difficulty,level,bpm,note_count,chart_source,created_at,updated_at';

/** Paginated cloud chart fetch. Returns charts for the page + total count. */
export async function getCloudChartsPage(page: number, pageSize: number): Promise<{ data: CloudChart[]; total: number }> {
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const { data, error, count } = await supabase
    .from('charts')
    .select(CLOUD_LIST_COLS, { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(from, to);
  if (error) { console.error('Fetch charts page error:', error); return { data: [], total: 0 }; }
  return { data: (data as any[]) || [], total: count || 0 };
}

/** Lightweight index of every chart the user can see (no jackets, no ksh).
 *  Used so song-select can render placeholders for the entire library
 *  immediately, then progressively hydrate jackets / ksh on demand. */
export async function getCloudChartsIndex(): Promise<CloudChart[]> {
  // Supabase default limit is 1000; bump explicitly so larger libraries work.
  const { data, error } = await supabase
    .from('charts')
    .select(CLOUD_INDEX_COLS)
    .order('created_at', { ascending: false })
    .limit(5000);
  if (error) { console.error('Fetch charts index error:', error); return []; }
  return (data as any[]) || [];
}

// ───── Per-chart caches for on-demand fetches ─────
const kshCache = new Map<string, string>();
const thumbCache = new Map<string, string | null>();
const jacketUrlCache = new Map<string, string | null>();

/** Lazy-load ksh_content for a single chart (cached). Needed before play / radar. */
export async function getCloudChartKsh(id: string): Promise<string | null> {
  const hit = kshCache.get(id);
  if (hit) return hit;
  const { data, error } = await supabase.from('charts').select('ksh_content').eq('id', id).maybeSingle();
  if (error || !data) return null;
  const ksh = (data as any).ksh_content as string;
  kshCache.set(id, ksh);
  return ksh;
}

/** Lazy-load jacket_url for a single chart (only needed when not present in slim row). */
export async function getCloudChartJacketUrl(id: string): Promise<string | null> {
  if (jacketUrlCache.has(id)) return jacketUrlCache.get(id) ?? null;
  const { data } = await supabase.from('charts').select('jacket_url').eq('id', id).maybeSingle();
  const j = (data as any)?.jacket_url as string | null | undefined;
  jacketUrlCache.set(id, j ?? null);
  return j ?? null;
}

/** Lazy-load jacket_thumb for a single chart. Falls back to jacket_url when no thumb. */
export async function getCloudChartThumb(id: string, fallbackJacketUrl?: string | null): Promise<string | null> {
  if (thumbCache.has(id)) return thumbCache.get(id) ?? fallbackJacketUrl ?? null;
  const { data } = await supabase.from('charts').select('jacket_thumb').eq('id', id).maybeSingle();
  const t = (data as any)?.jacket_thumb as string | null | undefined;
  // Treat oversized "thumbs" (legacy backfill kept full image) as no-thumb so
  // we render the URL directly and skip the megabyte payload entirely.
  const usable = t && t.length < 30_000 ? t : null;
  thumbCache.set(id, usable);
  return usable ?? fallbackJacketUrl ?? null;
}

/** Legacy: returns every chart (kept for any callers that still want it). */
export async function getCloudCharts(): Promise<CloudChart[]> {
  const { data, error } = await supabase
    .from('charts')
    .select(CLOUD_LIST_COLS)
    .order('created_at', { ascending: false });
  if (error) { console.error('Fetch charts error:', error); return []; }
  return (data as any[]) || [];
}

// ───── In-memory audio cache with LRU eviction (≈100MB) ─────
const AUDIO_CACHE_MAX_BYTES = 100 * 1024 * 1024;
interface AudioCacheEntry { file: File; bytes: number; lastUsed: number; }
const audioCache = new Map<string, AudioCacheEntry>();
let audioCacheBytes = 0;

function touchAudio(id: string) {
  const e = audioCache.get(id);
  if (e) e.lastUsed = Date.now();
}

function evictAudioIfNeeded() {
  if (audioCacheBytes <= AUDIO_CACHE_MAX_BYTES) return;
  const entries = Array.from(audioCache.entries()).sort((a, b) => a[1].lastUsed - b[1].lastUsed);
  for (const [id, e] of entries) {
    if (audioCacheBytes <= AUDIO_CACHE_MAX_BYTES * 0.85) break;
    audioCache.delete(id);
    audioCacheBytes -= e.bytes;
  }
}

/** Fetch the bytea audio for a single cloud chart, with LRU caching. */
export async function getCloudChartAudio(id: string): Promise<File | null> {
  const hit = audioCache.get(id);
  if (hit) { touchAudio(id); return hit.file; }
  const { data, error } = await supabase
    .from('charts')
    .select('audio_data')
    .eq('id', id)
    .maybeSingle();
  if (error) { console.warn('audio fetch failed', error); return null; }
  const file = cloudAudioToFile((data as any)?.audio_data, `${id}.ogg`);
  if (file) {
    audioCache.set(id, { file, bytes: file.size, lastUsed: Date.now() });
    audioCacheBytes += file.size;
    evictAudioIfNeeded();
  }
  return file;
}

export function getAudioCacheStats() {
  return { entries: audioCache.size, bytes: audioCacheBytes, maxBytes: AUDIO_CACHE_MAX_BYTES };
}

/** Fetch the full chart row (incl. audio + jacket) for export bundling. */
export async function getCloudChartFull(id: string): Promise<{
  ksh: string; audio: Uint8Array | null; jacket: string | null; meta: { title: string; artist: string; difficulty: string };
} | null> {
  const { data, error } = await supabase
    .from('charts')
    .select('ksh_content,audio_data,jacket_url,title,artist,difficulty')
    .eq('id', id)
    .maybeSingle();
  if (error || !data) { console.warn('getCloudChartFull failed', error); return null; }
  const d = data as any;
  return {
    ksh: d.ksh_content,
    audio: cloudAudioToBytes(d.audio_data),
    jacket: d.jacket_url || null,
    meta: { title: d.title, artist: d.artist, difficulty: d.difficulty },
  };
}

export async function getMyScores(): Promise<CloudScore[]> {
  const { data, error } = await supabase
    .from('scores')
    .select('*')
    .order('score', { ascending: false });

  if (error) { console.error('Fetch scores error:', error); return []; }
  return (data as any[]) || [];
}

export async function saveScore(
  chartId: string,
  gameState: GameState,
  chart: Chart,
): Promise<boolean> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return false;

  const totalObjects = getTotalObjects(gameState);
  const score = calculateScore(gameState, totalObjects);
  const grade = getGrade(score);
  const exScore = calculateExScore(gameState);
  const isHardGauge = gameState.gaugeType !== 'EFFECTIVE';
  const cleared = isHardGauge ? gameState.gauge > 0 : gameState.gauge >= 70;

  const { error } = await supabase.from('scores').insert({
    user_id: user.id,
    chart_id: chartId,
    score,
    grade,
    ex_score: exScore,
    max_combo: gameState.maxCombo,
    gauge: gameState.gauge,
    gauge_type: gameState.gaugeType,
    cleared,
    judgments: gameState.judgments,
    last_played_at: new Date().toISOString(),
  } as any);

  if (error) { console.error('Save score error:', error); return false; }
  return true;
}

export async function deleteCloudChart(id: string): Promise<boolean> {
  const { error } = await supabase.from('charts').delete().eq('id', id);
  if (error) { console.error('Delete chart error:', error); return false; }
  // drop from caches too
  const e = audioCache.get(id);
  if (e) { audioCacheBytes -= e.bytes; audioCache.delete(id); }
  return true;
}

/** Sync parse — only works after the ksh has been lazy-loaded into the row. */
export function parseCloudChart(cloudChart: CloudChart): Chart {
  if (!cloudChart.ksh_content) throw new Error('ksh_content not loaded for chart ' + cloudChart.id);
  return parseKSH(cloudChart.ksh_content);
}

/** Async parse — fetches ksh on demand, caches result on the chart row. */
export async function parseCloudChartAsync(cloudChart: CloudChart): Promise<Chart> {
  if (!cloudChart.ksh_content) {
    const ksh = await getCloudChartKsh(cloudChart.id);
    if (!ksh) throw new Error('failed to load ksh');
    cloudChart.ksh_content = ksh;
  }
  return parseKSH(cloudChart.ksh_content);
}

// Sort cloud charts with best scores merged
export function sortCloudCharts(
  charts: CloudChart[],
  scores: Map<string, CloudScore>,
  field: SortField,
  dir: SortDir
): CloudChart[] {
  const sorted = [...charts];
  const gradeOrder = ['S', 'AAA+', 'AAA', 'AA+', 'AA', 'A+', 'A', 'B', 'C', 'D', ''];

  sorted.sort((a, b) => {
    let cmp = 0;
    switch (field) {
      case 'title': cmp = a.title.localeCompare(b.title); break;
      case 'artist': cmp = a.artist.localeCompare(b.artist); break;
      case 'level': cmp = a.level - b.level; break;
      case 'created_at': cmp = new Date(a.created_at).getTime() - new Date(b.created_at).getTime(); break;
      case 'last_played': {
        const la = scores.get(a.id)?.last_played_at;
        const lb = scores.get(b.id)?.last_played_at;
        const ta = la ? new Date(la).getTime() : 0;
        const tb = lb ? new Date(lb).getTime() : 0;
        cmp = ta - tb;
        break;
      }
      case 'score': {
        const sa = scores.get(a.id)?.score ?? -1;
        const sb = scores.get(b.id)?.score ?? -1;
        cmp = sa - sb;
        break;
      }
      case 'grade': {
        const ga = scores.get(a.id)?.grade ?? '';
        const gb = scores.get(b.id)?.grade ?? '';
        cmp = gradeOrder.indexOf(gb) - gradeOrder.indexOf(ga);
        break;
      }
    }
    return dir === 'asc' ? cmp : -cmp;
  });
  return sorted;
}
