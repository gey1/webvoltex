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

export async function saveChartToCloud(
  kshContent: string,
  chart: Chart,
  sourceUrl?: string,
  jacketUrl?: string,
): Promise<string | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;

  const { data, error } = await supabase.from('charts').insert({
    user_id: user.id,
    title: chart.meta.title || 'Untitled',
    artist: chart.meta.artist || 'Unknown',
    difficulty: chart.meta.difficulty || 'NOV',
    level: chart.meta.level || 1,
    bpm: chart.meta.bpm || '',
    ksh_content: kshContent,
    jacket_url: jacketUrl || null,
    source_url: sourceUrl || null,
    note_count: chart.notes.length,
  } as any).select('id').single();

  if (error) { console.error('Save chart error:', error); return null; }
  return (data as any)?.id || null;
}

export async function getCloudCharts(): Promise<CloudChart[]> {
  const { data, error } = await supabase
    .from('charts')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) { console.error('Fetch charts error:', error); return []; }
  return (data as any[]) || [];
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
