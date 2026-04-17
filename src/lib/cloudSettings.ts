import { supabase } from '@/integrations/supabase/client';
import { GameSettings, loadSettings, saveSettings } from './settings';

const PUSH_DEBOUNCE_MS = 800;
let pushTimer: ReturnType<typeof setTimeout> | null = null;

/** Pull settings from cloud (if logged in) and merge into local. Returns merged or null. */
export async function pullCloudSettings(): Promise<GameSettings | null> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase
    .from('user_settings')
    .select('settings')
    .eq('user_id', user.id)
    .maybeSingle();
  if (error) { console.warn('pullCloudSettings error', error); return null; }
  if (!data) return null;
  const local = loadSettings();
  const merged = { ...local, ...((data.settings as any) || {}) } as GameSettings;
  saveSettings(merged);
  return merged;
}

/** Push settings to cloud (debounced). Silently no-ops when logged out. */
export function pushCloudSettings(settings: GameSettings): void {
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { error } = await supabase
      .from('user_settings')
      .upsert({ user_id: user.id, settings: settings as any }, { onConflict: 'user_id' });
    if (error) console.warn('pushCloudSettings error', error);
  }, PUSH_DEBOUNCE_MS);
}
