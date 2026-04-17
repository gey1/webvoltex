// Persistent game settings with localStorage

export type GaugeType = 'EFFECTIVE' | 'EXCESSIVE' | 'EXCESSIVE+ARS' | 'MAXXIVE' | 'MAXXIVE+ARS';

export type LaneSpeedType = 'HI-SPEED' | 'CONSTANT' | 'MMOD';

export type InputMode = 'keyboard' | 'mouse+keyboard' | 'mouse+keyboard-poll' | 'gamepad';

export interface KeyBindings {
  bt: [string, string, string, string]; // BT A,B,C,D
  fx: [string, string]; // FX L,R
  knobLeft: [string, string]; // left knob CCW, CW
  knobRight: [string, string]; // right knob CCW, CW
  pause: string; // pause key
}

export interface GamepadBindings {
  bt: [number, number, number, number]; // button indices for BT
  fx: [number, number]; // button indices for FX
  knobLeftAxis: number; // axis index for left knob
  knobRightAxis: number; // axis index for right knob
}

export interface GameSettings {
  audioOffset: number;
  inputOffset: number;
  visualOffset: number; // ms to shift visuals earlier (negative = notes appear earlier)
  scrollSpeed: number; // HI-SPEED multiplier (1.0 - 10.0); for CONSTANT it scales fixed speed; for MMOD it's the target peak px/beat
  laneSpeedType: LaneSpeedType;
  mmodTarget: number; // MMOD target effective scroll multiplier at the chart's PEAK BPM (e.g. 4.0 = like ×4 hi-speed at peak BPM)
  gaugeType: GaugeType;
  inputMode: InputMode;
  keyBindings: KeyBindings;
  gamepadBindings: GamepadBindings;
  gamepadEnabled: boolean;
  gamepadDeadzone: number;
  mouseSensitivity: number; // mouse knob sensitivity multiplier
  mouseKnobMapping: 'split-screen' | 'axis'; // split-screen or axis-based
  mouseVerticalKnob: 0 | 1; // which knob vertical movement controls (axis mode)
  mouseHorizontalKnob: 0 | 1; // which knob horizontal movement controls (axis mode)
  invertVerticalKnob: boolean;
  invertHorizontalKnob: boolean;
  masterVolume: number;
  effectVolume: number;
  bgDim: number;
  autoPlayLasers: boolean;
  framerateCap: number; // 0 = uncapped, else target FPS (60/120/144/240)
  landscapeZoom: number; // highway scale boost in landscape orientation (1.0 - 1.5)
}

const DEFAULT_SETTINGS: GameSettings = {
  audioOffset: 0,
  inputOffset: 0,
  visualOffset: -30, // default -30ms to compensate for audio output latency
  scrollSpeed: 1.0, // HI-SPEED default
  laneSpeedType: 'HI-SPEED',
  mmodTarget: 4.0,
  gaugeType: 'EFFECTIVE',
  inputMode: 'keyboard',
  keyBindings: {
    bt: ['a', 'b', 'd', 'e'],
    fx: ['g', 'f'],
    knobLeft: ['q', 'w'],
    knobRight: ['o', 'p'],
    pause: 'Escape',
  },
  gamepadBindings: {
    bt: [0, 1, 2, 3],
    fx: [4, 5],
    knobLeftAxis: 0,
    knobRightAxis: 1,
  },
  gamepadEnabled: false,
  gamepadDeadzone: 0.15,
  mouseSensitivity: 9.0,
  mouseKnobMapping: 'axis',
  mouseVerticalKnob: 1,
  mouseHorizontalKnob: 0,
  invertVerticalKnob: true,
  invertHorizontalKnob: false,
  masterVolume: 100,
  effectVolume: 80,
  bgDim: 80,
  autoPlayLasers: false,
  framerateCap: 0,
  landscapeZoom: 1.3,
};

const STORAGE_KEY = 'sdvx-web-settings';

export function loadSettings(): GameSettings {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      return { ...DEFAULT_SETTINGS, ...parsed };
    }
  } catch (e) {
    console.warn('Failed to load settings:', e);
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch (e) {
    console.warn('Failed to save settings:', e);
  }
}

export function getDefaultSettings(): GameSettings {
  return { ...DEFAULT_SETTINGS };
}

export function buildKeyMap(bindings: KeyBindings): Record<string, number> {
  const map: Record<string, number> = {};
  bindings.bt.forEach((key, i) => { map[key.toLowerCase()] = i; });
  bindings.fx.forEach((key, i) => { map[key.toLowerCase()] = 4 + i; });
  return map;
}

export function buildKnobKeyMap(bindings: KeyBindings): Record<string, { side: number; direction: number }> {
  const map: Record<string, { side: number; direction: number }> = {};
  map[bindings.knobLeft[0].toLowerCase()] = { side: 0, direction: -1 };
  map[bindings.knobLeft[1].toLowerCase()] = { side: 0, direction: 1 };
  map[bindings.knobRight[0].toLowerCase()] = { side: 1, direction: -1 };
  map[bindings.knobRight[1].toLowerCase()] = { side: 1, direction: 1 };
  return map;
}
