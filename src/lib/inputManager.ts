// Input manager for keyboard and gamepad support

import { GameSettings, buildKeyMap, buildKnobKeyMap } from './settings';

export interface InputState {
  btPressed: boolean[];  // [A, B, C, D]
  fxPressed: boolean[];  // [L, R]
  knobValues: number[];  // [left, right] - current position 0-1
  knobDeltas: number[];  // [left, right] - change since last poll
}

export class InputManager {
  private keyMap: Record<string, number>;
  private knobKeyMap: Record<string, { side: number; direction: number }>;
  private keysDown: Set<string> = new Set();
  private knobPositions: number[] = [0.5, 0.5];
  private knobDeltas: number[] = [0, 0];
  private settings: GameSettings;
  private gamepadIndex: number | null = null;
  private prevGamepadButtons: boolean[] = [];
  private prevGamepadAxes: number[] = [];
  
  private keyDownHandler: (e: KeyboardEvent) => void;
  private keyUpHandler: (e: KeyboardEvent) => void;
  private gamepadConnectHandler: (e: GamepadEvent) => void;
  private gamepadDisconnectHandler: (e: GamepadEvent) => void;

  onBTPress?: (lane: number) => void;
  onBTRelease?: (lane: number) => void;
  onFXPress?: (lane: number) => void;
  onFXRelease?: (lane: number) => void;
  onKnobTurn?: (side: number, delta: number) => void;

  constructor(settings: GameSettings) {
    this.settings = settings;
    this.keyMap = buildKeyMap(settings.keyBindings);
    this.knobKeyMap = buildKnobKeyMap(settings.keyBindings);

    this.keyDownHandler = this.handleKeyDown.bind(this);
    this.keyUpHandler = this.handleKeyUp.bind(this);
    this.gamepadConnectHandler = this.handleGamepadConnect.bind(this);
    this.gamepadDisconnectHandler = this.handleGamepadDisconnect.bind(this);
  }

  attach() {
    window.addEventListener('keydown', this.keyDownHandler);
    window.addEventListener('keyup', this.keyUpHandler);
    window.addEventListener('gamepadconnected', this.gamepadConnectHandler);
    window.addEventListener('gamepaddisconnected', this.gamepadDisconnectHandler);
  }

  detach() {
    window.removeEventListener('keydown', this.keyDownHandler);
    window.removeEventListener('keyup', this.keyUpHandler);
    window.removeEventListener('gamepadconnected', this.gamepadConnectHandler);
    window.removeEventListener('gamepaddisconnected', this.gamepadDisconnectHandler);
  }

  private handleKeyDown(e: KeyboardEvent) {
    if (e.repeat) return;
    const key = e.key.toLowerCase();

    // Check BT/FX
    const lane = this.keyMap[key];
    if (lane !== undefined) {
      e.preventDefault();
      this.keysDown.add(key);
      if (lane < 4) {
        this.onBTPress?.(lane);
      } else {
        this.onFXPress?.(lane);
      }
    }

    // Check knobs
    const knob = this.knobKeyMap[key];
    if (knob) {
      e.preventDefault();
      this.keysDown.add(key);
      const delta = knob.direction * 0.05; // Each key press = 5% movement
      this.knobPositions[knob.side] = Math.max(0, Math.min(1, this.knobPositions[knob.side] + delta));
      this.knobDeltas[knob.side] += delta;
      this.onKnobTurn?.(knob.side, delta);
    }
  }

  private handleKeyUp(e: KeyboardEvent) {
    const key = e.key.toLowerCase();
    this.keysDown.delete(key);

    const lane = this.keyMap[key];
    if (lane !== undefined) {
      if (lane < 4) {
        this.onBTRelease?.(lane);
      } else {
        this.onFXRelease?.(lane);
      }
    }
  }

  private handleGamepadConnect(e: GamepadEvent) {
    console.log('Gamepad connected:', e.gamepad.id);
    this.gamepadIndex = e.gamepad.index;
  }

  private handleGamepadDisconnect(e: GamepadEvent) {
    if (this.gamepadIndex === e.gamepad.index) {
      this.gamepadIndex = null;
    }
  }

  // Call this every frame to poll gamepad state
  pollGamepad() {
    if (!this.settings.gamepadEnabled || this.gamepadIndex === null) return;
    
    const gamepads = navigator.getGamepads();
    const gp = gamepads[this.gamepadIndex];
    if (!gp) return;

    const bindings = this.settings.gamepadBindings;
    const deadzone = this.settings.gamepadDeadzone;

    // BT buttons
    for (let i = 0; i < 4; i++) {
      const btnIdx = bindings.bt[i];
      if (btnIdx < gp.buttons.length) {
        const pressed = gp.buttons[btnIdx].pressed;
        const wasPressed = this.prevGamepadButtons[btnIdx] || false;
        if (pressed && !wasPressed) this.onBTPress?.(i);
        if (!pressed && wasPressed) this.onBTRelease?.(i);
      }
    }

    // FX buttons
    for (let i = 0; i < 2; i++) {
      const btnIdx = bindings.fx[i];
      if (btnIdx < gp.buttons.length) {
        const pressed = gp.buttons[btnIdx].pressed;
        const wasPressed = this.prevGamepadButtons[btnIdx] || false;
        if (pressed && !wasPressed) this.onFXPress?.(4 + i);
        if (!pressed && wasPressed) this.onFXRelease?.(4 + i);
      }
    }

    // Knob axes (joysticks)
    for (let side = 0; side < 2; side++) {
      const axisIdx = side === 0 ? bindings.knobLeftAxis : bindings.knobRightAxis;
      if (axisIdx < gp.axes.length) {
        const axisValue = gp.axes[axisIdx];
        const prevAxis = this.prevGamepadAxes[axisIdx] || 0;
        
        if (Math.abs(axisValue) > deadzone) {
          const delta = (axisValue - prevAxis) * 0.1;
          if (Math.abs(delta) > 0.001) {
            this.knobPositions[side] = Math.max(0, Math.min(1, this.knobPositions[side] + delta));
            this.knobDeltas[side] += delta;
            this.onKnobTurn?.(side, delta);
          }
        }
      }
    }

    // Save state for next frame
    this.prevGamepadButtons = gp.buttons.map(b => b.pressed);
    this.prevGamepadAxes = [...gp.axes];
  }

  getKeysDown(): Set<string> {
    return new Set(this.keysDown);
  }

  getKnobPositions(): number[] {
    return [...this.knobPositions];
  }

  resetKnobDeltas() {
    this.knobDeltas = [0, 0];
  }

  isKeyDown(key: string): boolean {
    return this.keysDown.has(key.toLowerCase());
  }

  updateSettings(settings: GameSettings) {
    this.settings = settings;
    this.keyMap = buildKeyMap(settings.keyBindings);
    this.knobKeyMap = buildKnobKeyMap(settings.keyBindings);
  }
}
