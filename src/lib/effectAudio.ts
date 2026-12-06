/**
 * Sound-effect gain.
 *
 * USC Game.cpp InitSFX / OnButtonHit:
 *   g_audio->SetGlobalVolume(MasterVolume);
 *   sample->SetVolume(sampleVolume * FXVolume * SlamVolume);
 * FXVolume defaults to 1 and has no settings-screen slider.
 * The slider the player sees is "Slam/Clap volume" (SlamVolume), and it
 * scales slam, click and FX-chip samples together, under master.
 *
 * webvoltex stores that slider as effectVolume (percent, default 80).
 * Song audio uses masterVolume only.
 */

/** Skin samples USC loads by name (Game.cpp InitSFX default_sfx). */
export const BUILTIN_FX_SAMPLE_KEYS = ['clap', 'clap_impact', 'clap_punchy', 'snare', 'snare_lo'] as const;

/** Sample played on a hit laser slam (Game.cpp OnLaserSlamHit → "laser_slam"). */
export const SLAM_SAMPLE_KEY = 'laser_slam';

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

/**
 * Linear gain for one effect sample.
 * `sampleVolume` is the per-chip gain from `fx-l_se=name;vol` (1 = 100%).
 * The result is clamped to 1 so a chip volume above 100% cannot exceed full scale.
 */
export function effectSampleGain(masterPercent: number, effectPercent: number, sampleVolume = 1): number {
  const master = clampPercent(masterPercent) / 100;
  const effect = clampPercent(effectPercent) / 100;
  const chip = Number.isFinite(sampleVolume) ? Math.max(0, sampleVolume) : 1;
  return Math.min(1, master * effect * chip);
}

/** `clap.wav`, `folder/Clap.WAV` and `clap` all become `clap`. */
export function normalizeSampleKey(name: string): string {
  const base = name.trim().split(/[/\\]/).pop() || '';
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  return stem.toLowerCase();
}

/**
 * Pick the song file out of a chart folder and leave the rest as FX samples.
 * When `musicFileName` matches a file (KSH `m=`), that file is the song.
 * Otherwise the first file stays the song, which is the previous import rule.
 */
export function splitSongAndSamples(
  files: File[],
  musicFileName: string | undefined | null,
): { song: File | null; samples: File[] } {
  if (files.length === 0) return { song: null, samples: [] };
  const wanted = (musicFileName || '').split(/[/\\]/).pop()?.trim().toLowerCase() || '';
  let song = files[0];
  if (wanted) {
    const match = files.find(f => f.name.toLowerCase() === wanted);
    if (match) song = match;
  }
  return { song, samples: files.filter(f => f !== song) };
}
