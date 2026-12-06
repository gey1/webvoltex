import clapUrl from '@/assets/sfx/clap.wav';
import snareUrl from '@/assets/sfx/snare.wav';
import snareLoUrl from '@/assets/sfx/snare_lo.wav';
import slamUrl from '@/assets/sfx/laser_slam.wav';
import { BUILTIN_FX_SAMPLE_KEYS, SLAM_SAMPLE_KEY, normalizeSampleKey } from './effectAudio';

/**
 * USC Default skin ships clap.wav, clap_impact.wav and clap_punchy.wav as the
 * same bytes, so one file covers all three names.
 */
const BUILTIN_URLS: Record<string, string> = {
  clap: clapUrl,
  clap_impact: clapUrl,
  clap_punchy: clapUrl,
  snare: snareUrl,
  snare_lo: snareLoUrl,
  [SLAM_SAMPLE_KEY]: slamUrl,
};

for (const key of BUILTIN_FX_SAMPLE_KEYS) {
  if (!BUILTIN_URLS[key]) throw new Error(`Missing built-in FX sample: ${key}`);
}

/**
 * Plays slam / clap / FX-chip samples. Built-in names come from the USC skin.
 * Any other name is loaded from chart-folder files (USC loads those from the
 * chart directory). Built-ins win over a same-named file in the folder, matching
 * Game.cpp InitSFX (`default_sfx` uses the skin sample).
 */
export class EffectPlayer {
  private ctx: AudioContext | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private inflight = new Map<string, Promise<void>>();
  private missing = new Set<string>();

  constructor(private extraFiles: File[] = []) {}

  setExtraFiles(files: File[]) {
    this.extraFiles = files;
  }

  preload(names: Iterable<string>) {
    for (const name of names) void this.ensure(name);
  }

  play(name: string, gain: number) {
    if (!(gain > 0) || !name) return;
    const key = normalizeSampleKey(name);
    if (!key || this.missing.has(key)) return;
    let ctx: AudioContext;
    try {
      ctx = this.context();
    } catch {
      return;
    }
    void ctx.resume?.();
    const ready = this.buffers.get(key);
    if (ready) {
      this.start(ctx, ready, gain);
      return;
    }
    void this.ensure(key).then(() => {
      const buf = this.buffers.get(key);
      if (!buf) return;
      try {
        this.start(this.context(), buf, gain);
      } catch {
        /* context closed */
      }
    });
  }

  dispose() {
    const ctx = this.ctx;
    this.ctx = null;
    this.buffers.clear();
    if (ctx) void ctx.close?.();
  }

  private context(): AudioContext {
    if (!this.ctx) this.ctx = new AudioContext();
    return this.ctx;
  }

  private async ensure(rawName: string): Promise<void> {
    const key = normalizeSampleKey(rawName);
    if (!key || this.buffers.has(key) || this.missing.has(key)) return;
    const existing = this.inflight.get(key);
    if (existing) return existing;
    const job = this.load(key).finally(() => this.inflight.delete(key));
    this.inflight.set(key, job);
    return job;
  }

  private async load(key: string): Promise<void> {
    try {
      const builtin = BUILTIN_URLS[key];
      if (builtin) {
        const res = await fetch(builtin);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await this.decode(key, await res.arrayBuffer());
        return;
      }
      const file = this.extraFiles.find(f => normalizeSampleKey(f.name) === key);
      if (!file) {
        this.missing.add(key);
        return;
      }
      await this.decode(key, await file.arrayBuffer());
    } catch (err) {
      this.missing.add(key);
      console.warn('Failed to load FX sample', key, err);
    }
  }

  private async decode(key: string, raw: ArrayBuffer): Promise<void> {
    const buf = await this.context().decodeAudioData(raw.slice(0));
    this.buffers.set(key, buf);
  }

  private start(ctx: AudioContext, buffer: AudioBuffer, gainValue: number) {
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = buffer;
    gain.gain.value = gainValue;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }
}
