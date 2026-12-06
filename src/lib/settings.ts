// Persistent game settings with localStorage

export type GaugeType = 'EFFECTIVE' | 'EXCESSIVE' | 'EXCESSIVE+ARS' | 'MAXXIVE' | 'MAXXIVE+ARS';

export type AutoPlayMode = 'off' | 'laser' | 'button' | 'all';

export type LaneSpeedType = 'HI-SPEED' | 'CONSTANT' | 'MMOD';

/** classic = the previous hard-coded look. exceed-gear = the procedural EG-style skin. */
export type GameplaySkinId = 'classic' | 'exceed-gear';

export type InputMode = 'keyboard' | 'mouse+keyboard' | 'mouse+keyboard-poll' | 'gamepad';

export interface KeyBindings {
  bt: [string, string, string, string]; // BT A,B,C,D
  fx: [string, string]; // FX L,R
  knobLeft: [string, string]; // left knob CCW, CW
  knobRight: [string, string]; // right knob CCW, CW
  pause: string; // pause key
  start: string; // USC "Start" button — open menu / confirm / skip countdown
}

export interface GamepadBindings {
  bt: [number, number, number, number]; // button indices for BT
  fx: [number, number]; // button indices for FX
  knobLeftAxis: number; // axis index for left knob
  knobRightAxis: number; // axis index for right knob
  start: number; // start button index
}

/** Menu navigation key+gamepad bindings. Each action has a primary keyboard key
 *  AND a primary gamepad button so KB and controller can be used simultaneously. */
export interface MenuBindings {
  // Keyboard
  up: string; down: string; left: string; right: string;
  confirm: string; back: string; start: string;
  // Gamepad button indices (-1 = unset)
  gpUp: number; gpDown: number; gpLeft: number; gpRight: number;
  gpConfirm: number; gpBack: number; gpStart: number;
}

export interface GameSettings {
  audioOffset: number;
  inputOffset: number;
  /** Independent offset applied ONLY to laser tick judgement timing (ms). */
  laserOffset: number;
  visualOffset: number; // ms to shift visuals earlier (negative = notes appear earlier)
  scrollSpeed: number; // HI-SPEED multiplier (1.0 - 10.0); for CONSTANT it scales fixed speed; for MMOD it's the target peak px/beat
  laneSpeedType: LaneSpeedType;
  mmodTarget: number; // MMOD target effective scroll multiplier at the chart's PEAK BPM
  gaugeType: GaugeType;
  inputMode: InputMode;
  /** Bindings used for the currently-active inputMode. */
  keyBindings: KeyBindings;
  /** Persisted per-mode bindings so switching modes restores that mode's last layout. */
  perInputModeBindings: Record<InputMode, KeyBindings>;
  gamepadBindings: GamepadBindings;
  gamepadEnabled: boolean;
  gamepadDeadzone: number;
  /**
   * USC Controller_Sensitivity (Input.cpp). 1 = the previous gamepad knob scale (0.1 per axis step).
   * Slider range matches USC's 0–20. Separate from keyLaserSensitivity and mouseSensitivity.
   */
  laserSensitivity: number;
  /**
   * USC Key_Sensitivity (Input.cpp). 3 = the previous keyboard knob step (0.05 per key press).
   * Slider range matches USC's 0–20. Mouse knobs keep using mouseSensitivity.
   */
  keyLaserSensitivity: number;
  mouseSensitivity: number;
  mouseKnobMapping: 'split-screen' | 'axis';
  mouseVerticalKnob: 0 | 1;
  mouseHorizontalKnob: 0 | 1;
  invertVerticalKnob: boolean;
  invertHorizontalKnob: boolean;
  masterVolume: number;
  effectVolume: number;
  bgDim: number;
  autoPlayLasers: boolean;
  /** Fine-grained autoplay: off | laser | button | all. Overrides legacy autoPlayLasers. */
  autoPlayMode: AutoPlayMode;
  framerateCap: number;
  landscapeZoom: number;
  /** Menu navigation bindings (KB + gamepad pair per action). */
  menuBindings: MenuBindings;
  /** Laser cursor/body colors. */
  laserColors: { left: string; right: string };
  /** Chain (combo) display position during play. */
  chainPosition: 'center' | 'upper' | 'upper+' | 'judge-line';
  /** Gameplay art. Saved values other than the two ids fall back to exceed-gear. */
  gameplaySkin: GameplaySkinId;
}

// USC-style defaults for each input mode. Switching mode restores its layout.
const KB_DEFAULT: KeyBindings = {
  bt: ['s', 'd', 'k', 'l'],     // SDKL — index/middle on each hand
  fx: ['c', ','],                // C / , — thumbs
  knobLeft: ['w', 'e'],          // W=CCW, E=CW
  knobRight: ['o', 'p'],         // O=CCW, P=CW
  pause: 'Escape',
  start: ' ',                    // Space = Start
};
const MOUSE_KB_DEFAULT: KeyBindings = {
  // BT DFJK / FX CM / knobs handled by mouse, knob keys still useful as fallback
  bt: ['d', 'f', 'j', 'k'],
  fx: ['c', 'm'],
  knobLeft: ['q', 'w'],
  knobRight: ['o', 'p'],
  pause: 'Escape',
  start: ' ',
};
const MOUSE_KB_POLL_DEFAULT: KeyBindings = { ...MOUSE_KB_DEFAULT };
const GAMEPAD_DEFAULT: KeyBindings = {
  // gamepad mode still allows KB fallback, give classic ASDE/GF
  bt: ['a', 's', 'd', 'f'],
  fx: ['z', 'x'],
  knobLeft: ['q', 'w'],
  knobRight: ['o', 'p'],
  pause: 'Escape',
  start: ' ',
};

const DEFAULT_PER_MODE: Record<InputMode, KeyBindings> = {
  'keyboard': KB_DEFAULT,
  'mouse+keyboard': MOUSE_KB_DEFAULT,
  'mouse+keyboard-poll': MOUSE_KB_POLL_DEFAULT,
  'gamepad': GAMEPAD_DEFAULT,
};

const DEFAULT_MENU_BINDINGS: MenuBindings = {
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
  confirm: 'Enter', back: 'Escape', start: ' ',
  // Standard gamepad layout: A=0 confirm, B=1 back, Start=9, D-pad up=12 down=13 left=14 right=15
  gpUp: 12, gpDown: 13, gpLeft: 14, gpRight: 15,
  gpConfirm: 0, gpBack: 1, gpStart: 9,
};

export const DEFAULT_LASER_COLORS = { left: '#00BBFF', right: '#FF00AA' } as const;

const DEFAULT_SETTINGS: GameSettings = {
  audioOffset: 0,
  inputOffset: 0,
  laserOffset: 0,
  visualOffset: -30,
  scrollSpeed: 1.0,
  laneSpeedType: 'HI-SPEED',
  mmodTarget: 4.0,
  gaugeType: 'EFFECTIVE',
  inputMode: 'keyboard',
  keyBindings: KB_DEFAULT,
  perInputModeBindings: DEFAULT_PER_MODE,
  gamepadBindings: {
    bt: [0, 1, 2, 3],
    fx: [4, 5],
    knobLeftAxis: 0,
    knobRightAxis: 1,
    start: 9,
  },
  gamepadEnabled: false,
  gamepadDeadzone: 0.15,
  laserSensitivity: 1.0,
  keyLaserSensitivity: 3.0,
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
  autoPlayMode: 'off',
  framerateCap: 0,
  landscapeZoom: 1.3,
  menuBindings: DEFAULT_MENU_BINDINGS,
  laserColors: { ...DEFAULT_LASER_COLORS },
  chainPosition: 'center',
  gameplaySkin: 'exceed-gear',
};

const STORAGE_KEY = 'sdvx-web-settings';

/** Deep-merge defaults with saved values so newly-added fields appear automatically. */
function mergeWithDefaults(saved: any): GameSettings {
  const merged: GameSettings = { ...DEFAULT_SETTINGS, ...(saved || {}) };
  // Keep nested objects intact when saved partial.
  merged.perInputModeBindings = {
    ...DEFAULT_PER_MODE,
    ...((saved?.perInputModeBindings) || {}),
  };
  for (const m of Object.keys(DEFAULT_PER_MODE) as InputMode[]) {
    merged.perInputModeBindings[m] = {
      ...DEFAULT_PER_MODE[m],
      ...(merged.perInputModeBindings[m] || {}),
    };
  }
  merged.menuBindings = { ...DEFAULT_MENU_BINDINGS, ...(saved?.menuBindings || {}) };
  merged.laserColors = { ...DEFAULT_SETTINGS.laserColors, ...(saved?.laserColors || {}) };
  if (merged.gameplaySkin !== 'classic' && merged.gameplaySkin !== 'exceed-gear') {
    merged.gameplaySkin = 'exceed-gear';
  }
  merged.gamepadBindings = { ...DEFAULT_SETTINGS.gamepadBindings, ...(saved?.gamepadBindings || {}) };
  // Ensure keyBindings reflects current inputMode's per-mode binds (back-compat)
  merged.keyBindings = {
    ...merged.perInputModeBindings[merged.inputMode],
    ...(saved?.keyBindings || {}),
  };
  return merged;
}

export function loadSettings(): GameSettings {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return mergeWithDefaults(JSON.parse(saved));
  } catch (e) {
    console.warn('Failed to load settings:', e);
  }
  return mergeWithDefaults(null);
}

export function saveSettings(settings: GameSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch (e) {
    console.warn('Failed to save settings:', e);
  }
}

export function getDefaultSettings(): GameSettings {
  return mergeWithDefaults(null);
}

/** Switch active input mode and pull in that mode's saved bindings. */
export function switchInputMode(s: GameSettings, mode: InputMode): GameSettings {
  return {
    ...s,
    inputMode: mode,
    keyBindings: { ...s.perInputModeBindings[mode] },
  };
}

/** Update the bindings for the active input mode (also stores into perInputModeBindings). */
export function updateActiveBindings(s: GameSettings, bindings: KeyBindings): GameSettings {
  return {
    ...s,
    keyBindings: bindings,
    perInputModeBindings: {
      ...s.perInputModeBindings,
      [s.inputMode]: bindings,
    },
  };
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
