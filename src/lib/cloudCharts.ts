import { supabase } from '@/integrations/supabase/client';
import { parseKSH, Chart } from './kshParser';
import { GameState, calculateScore, getGrade, calculateExScore, getTotalObjects } from './gameEngine';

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
  source_url: string | null;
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
}

export type SortField = 'title' | 'artist' | 'level' | 'created_at' | 'score' | 'grade';
export type SortDir = 'asc' | 'desc';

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
): Promise<string | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  // If jacket is a blob: URL (local), convert to data URL so it's portable.
  let jacket: string | null = jacketUrl || null;
  if (jacket && jacket.startsWith('blob:')) {
    jacket = (await blobUrlToDataUrl(jacket)) ?? null;
  }

  // Encode audio as base64 (server stores in bytea column via implicit cast).
  let audioPayload: string | null = null;
  if (audioFile) {
    try {
      const b64 = await fileToBase64(audioFile);
      // postgres bytea hex format requires `\x...` prefix — base64 is simpler via supabase auto-cast
      // We store as bytea using the `\x` hex form to be safe.
      const bin = atob(b64);
      let hex = '\\x';
      for (let i = 0; i < bin.length; i++) hex += bin.charCodeAt(i).toString(16).padStart(2, '0');
      audioPayload = hex;
    } catch (e) { console.warn('audio encode failed', e); }
  }

  const { data, error } = await supabase.from('charts').insert({
    user_id: user.id,
    title: chart.meta.title || 'Untitled',
    artist: chart.meta.artist || 'Unknown',
    difficulty: chart.meta.difficulty || 'NOV',
    level: chart.meta.level || 1,
    bpm: chart.meta.bpm || '',
    ksh_content: kshContent,
    jacket_url: jacket,
    source_url: sourceUrl || null,
    note_count: chart.notes.length,
    audio_data: audioPayload,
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

export async function getCloudCharts(): Promise<CloudChart[]> {
  // Exclude heavy `audio_data` from list query.
  const { data, error } = await supabase
    .from('charts')
    .select('id,user_id,title,artist,difficulty,level,bpm,ksh_content,jacket_url,source_url,note_count,created_at,updated_at')
    .order('created_at', { ascending: false });

  if (error) { console.error('Fetch charts error:', error); return []; }
  return (data as any[]) || [];
}

/** Fetch the bytea audio for a single cloud chart (lazy loaded). */
export async function getCloudChartAudio(id: string): Promise<File | null> {
  const { data, error } = await supabase
    .from('charts')
    .select('audio_data')
    .eq('id', id)
    .maybeSingle();
  if (error) { console.warn('audio fetch failed', error); return null; }
  return cloudAudioToFile((data as any)?.audio_data, `${id}.ogg`);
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
  } as any);

  if (error) { console.error('Save score error:', error); return false; }
  return true;
}

export async function deleteCloudChart(id: string): Promise<boolean> {
  const { error } = await supabase.from('charts').delete().eq('id', id);
  if (error) { console.error('Delete chart error:', error); return false; }
  return true;
}

export function parseCloudChart(cloudChart: CloudChart): Chart {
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
