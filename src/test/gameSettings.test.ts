import { describe, expect, it, beforeEach } from 'vitest';
import { parseKSH, type LaserSegment } from '@/lib/kshParser';
import { createLaserState, processLaserTick } from '@/lib/laserEngine';
import { getDefaultSettings, loadSettings, saveSettings } from '@/lib/settings';
import {
  buttonInputTime,
  gamepadKnobDelta,
  keyboardKnobStep,
  laserInputTime,
  nextSlamSoundMarks,
  USC_CONTROLLER_SENSITIVITY,
  USC_KEY_LASER_SENSITIVITY,
} from '@/lib/laserInput';
import {
  BUILTIN_FX_SAMPLE_KEYS,
  effectSampleGain,
  normalizeSampleKey,
  SLAM_SAMPLE_KEY,
  splitSongAndSamples,
} from '@/lib/effectAudio';

describe('laser offset vs button offset', () => {
  it('adds each offset only to its own clock, with the same sign', () => {
    expect(laserInputTime(1000, 25)).toBe(1025);
    expect(laserInputTime(1000, -10)).toBe(990);
    expect(laserInputTime(1000, 0)).toBe(1000);
    expect(buttonInputTime(1000, 25)).toBe(1025);
    expect(laserInputTime(1000, 25)).not.toBe(buttonInputTime(1000, 0));
  });

  it('shifts slam judgement onto the laser clock and leaves the raw chart time alone', () => {
    const lasers: LaserSegment[] = [{
      side: 0,
      points: [
        { time: 1000, value: 0 },
        { time: 1010, value: 1 },
      ],
    }];
    const hit = processLaserTick(createLaserState(), lasers, laserInputTime(990, 15), 1 / 60, [0.2, 0]);
    expect(hit.slamHitSegment[0]).toBe(1000);

    const miss = processLaserTick(createLaserState(), lasers, laserInputTime(990, 0), 1 / 60, [0.2, 0]);
    expect(miss.slamHitSegment[0]).toBeNull();
  });
});

describe('knob sensitivity preserves the previous step at USC defaults', () => {
  it('keyboard step is 0.05 at key sensitivity 3 and scales from there', () => {
    expect(USC_KEY_LASER_SENSITIVITY).toBe(3);
    expect(keyboardKnobStep(1, 3)).toBeCloseTo(0.05);
    expect(keyboardKnobStep(-1, 3)).toBeCloseTo(-0.05);
    expect(keyboardKnobStep(1, 6)).toBeCloseTo(0.1);
    expect(keyboardKnobStep(1, 0)).toBe(0);
  });

  it('gamepad delta is 0.1 at controller sensitivity 1 and scales from there', () => {
    expect(USC_CONTROLLER_SENSITIVITY).toBe(1);
    expect(gamepadKnobDelta(1, 1)).toBeCloseTo(0.1);
    expect(gamepadKnobDelta(0.5, 2)).toBeCloseTo(0.1);
    expect(gamepadKnobDelta(-1, 1)).toBeCloseTo(-0.1);
    expect(gamepadKnobDelta(1, 0)).toBe(0);
  });
});

describe('effect volume under master', () => {
  it('scales slam and chip samples by master × effect × chip volume', () => {
    expect(effectSampleGain(100, 80, 1)).toBeCloseTo(0.8);
    expect(effectSampleGain(50, 80, 0.5)).toBeCloseTo(0.2);
    expect(effectSampleGain(0, 100, 1)).toBe(0);
    expect(effectSampleGain(100, 0, 1)).toBe(0);
    expect(effectSampleGain(100, 100, 2)).toBe(1);
  });

  it('normalizes USC sample names', () => {
    expect(normalizeSampleKey('clap')).toBe('clap');
    expect(normalizeSampleKey('Clap.WAV')).toBe('clap');
    expect(normalizeSampleKey('folder/snare_lo.wav')).toBe('snare_lo');
    expect(BUILTIN_FX_SAMPLE_KEYS).toEqual(['clap', 'clap_impact', 'clap_punchy', 'snare', 'snare_lo']);
    expect(SLAM_SAMPLE_KEY).toBe('laser_slam');
  });

  it('keeps the song file and leaves the other audio as samples', () => {
    const song = new File(['song'], 'track.ogg');
    const clap = new File(['clap'], 'clap.wav');
    const picked = splitSongAndSamples([clap, song], 'track.ogg');
    expect(picked.song).toBe(song);
    expect(picked.samples).toEqual([clap]);

    const fallback = splitSongAndSamples([song, clap], '');
    expect(fallback.song).toBe(song);
    expect(fallback.samples).toEqual([clap]);
  });
});

describe('fx-l_se / fx-r_se', () => {
  const chart = parseKSH(`t=120
m=track.ogg
--
fx-l_se=clap;50
1000|20|--
0000|00|--
0000|20|--
0000|00|--
--
fx-r_se=custom/snare.wav
0000|02|--
0000|11|--
0000|11|--
0000|00|--
--
`);

  it('attaches the sample only to FX chips, with volume and sticky names', () => {
    const chips = chart.notes.filter(n => n.duration === 0);
    const bt = chips.find(n => n.lane === 0);
    const fxL = chips.filter(n => n.lane === 4);
    const fxR = chips.filter(n => n.lane === 5);
    expect(bt?.sample).toBeUndefined();
    expect(fxL.map(n => n.sample)).toEqual(['clap', 'clap']);
    expect(fxL.map(n => n.sampleVolume)).toEqual([0.5, 0.5]);
    expect(fxR.map(n => [n.sample, n.sampleVolume])).toEqual([['custom/snare.wav', 1]]);
  });

  it('does not put the sample on an FX hold', () => {
    const holds = chart.notes.filter(n => n.duration > 0);
    expect(holds.some(n => n.sample)).toBe(false);
    expect(holds.some(n => n.lane === 4 || n.lane === 5)).toBe(true);
  });
});

describe('slam sample dedupe', () => {
  it('plays once per slam segment', () => {
    const first = nextSlamSoundMarks([1000, null], [null, null]);
    expect(first.play).toEqual([true, false]);
    const again = nextSlamSoundMarks([1000, null], first.marks);
    expect(again.play).toEqual([false, false]);
    const other = nextSlamSoundMarks([1200, 1200], again.marks);
    expect(other.play).toEqual([true, true]);
  });
});

describe('settings persistence', () => {
  beforeEach(() => localStorage.clear());

  it('defaults keep the previous feel and fill in when a save is missing the new key', () => {
    const fresh = getDefaultSettings();
    expect(fresh.laserOffset).toBe(0);
    expect(fresh.effectVolume).toBe(80);
    expect(fresh.masterVolume).toBe(100);
    expect(fresh.laserSensitivity).toBe(1);
    expect(fresh.keyLaserSensitivity).toBe(3);
    expect(fresh.mouseSensitivity).toBe(9);

    saveSettings({ ...fresh, masterVolume: 40, laserOffset: 12, effectVolume: 25 });
    localStorage.setItem('sdvx-web-settings', JSON.stringify({ masterVolume: 40, mouseSensitivity: 9 }));
    const merged = loadSettings();
    expect(merged.masterVolume).toBe(40);
    expect(merged.mouseSensitivity).toBe(9);
    expect(merged.keyLaserSensitivity).toBe(3);
    expect(merged.laserSensitivity).toBe(1);
    expect(merged.effectVolume).toBe(80);
    expect(merged.laserOffset).toBe(0);
  });
});
