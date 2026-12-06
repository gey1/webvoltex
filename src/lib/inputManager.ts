// Input manager for keyboard, mouse+keyboard, and gamepad support

import { GameSettings, InputMode, buildKeyMap, buildKnobKeyMap } from './settings';
import { gamepadKnobDelta, keyboardKnobStep } from './laserInput';

export type MousePollMode = 'off' | 'active';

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
  
  // Mouse tracking
  private mouseActive = false;
  private lastMouseX: number | null = null;
  private lastMouseY: number | null = null;
  private lastPollX: number | null = null;
  private lastPollY: number | null = null;
  private mousePollRAF: number = 0;
  private canvasElement: HTMLElement | null = null;
  
  private keyDownHandler: (e: KeyboardEvent) => void;
  private keyUpHandler: (e: KeyboardEvent) => void;
  private gamepadConnectHandler: (e: GamepadEvent) => void;
  private gamepadDisconnectHandler: (e: GamepadEvent) => void;
  private mouseMoveHandler: (e: MouseEvent) => void;
  private mouseDownHandler: (e: MouseEvent) => void;
  private mouseUpHandler: (e: MouseEvent) => void;
  private contextMenuHandler: (e: Event) => void;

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
    this.mouseMoveHandler = this.handleMouseMove.bind(this);
    this.mouseDownHandler = this.handleMouseDown.bind(this);
    this.mouseUpHandler = this.handleMouseUp.bind(this);
    this.contextMenuHandler = (e: Event) => { if (this.settings.inputMode === 'mouse+keyboard' || this.settings.inputMode === 'mouse+keyboard-poll') e.preventDefault(); };
  }

  attach(canvasElement?: HTMLElement) {
    this.canvasElement = canvasElement || null;
    window.addEventListener('keydown', this.keyDownHandler);
    window.addEventListener('keyup', this.keyUpHandler);
    window.addEventListener('gamepadconnected', this.gamepadConnectHandler);
    window.addEventListener('gamepaddisconnected', this.gamepadDisconnectHandler);
    
    // Mouse events for mouse+keyboard mode
    window.addEventListener('mousemove', this.mouseMoveHandler);
    window.addEventListener('mousedown', this.mouseDownHandler);
    window.addEventListener('mouseup', this.mouseUpHandler);
    window.addEventListener('contextmenu', this.contextMenuHandler);

    // Start mouse polling if in poll mode
    if (this.settings.inputMode === 'mouse+keyboard-poll') {
      this.startMousePoll();
    }
  }

  detach() {
    window.removeEventListener('keydown', this.keyDownHandler);
    window.removeEventListener('keyup', this.keyUpHandler);
    window.removeEventListener('gamepadconnected', this.gamepadConnectHandler);
    window.removeEventListener('gamepaddisconnected', this.gamepadDisconnectHandler);
    window.removeEventListener('mousemove', this.mouseMoveHandler);
    window.removeEventListener('mousedown', this.mouseDownHandler);
    window.removeEventListener('mouseup', this.mouseUpHandler);
    window.removeEventListener('contextmenu', this.contextMenuHandler);
    this.lastMouseX = null;
    this.lastMouseY = null;
    this.lastPollX = null;
    this.lastPollY = null;
    this.stopMousePoll();
  }

  private startMousePoll() {
    this.stopMousePoll();
    // Track absolute position via mousemove
    const trackPos = (e: MouseEvent) => {
      this.lastPollX = e.clientX;
      this.lastPollY = e.clientY;
    };
    window.addEventListener('mousemove', trackPos);
    (this as any)._pollTracker = trackPos;

    let prevX: number | null = null;
    let prevY: number | null = null;
    const poll = () => {
      const x = this.lastPollX;
      const y = this.lastPollY;
      if (x !== null && y !== null && prevX !== null && prevY !== null) {
        const sensitivity = (this.settings.mouseSensitivity || 1.0) * 0.003;
        const dx = (x - prevX) * sensitivity;
        const dy = (y - prevY) * sensitivity;
        
        const hKnob = this.settings.mouseHorizontalKnob;
        const vKnob = this.settings.mouseVerticalKnob;
        
        if (Math.abs(dx) > 0.0001) {
          const dxFinal = this.settings.invertHorizontalKnob ? -dx : dx;
          this.knobPositions[hKnob] = Math.max(0, Math.min(1, this.knobPositions[hKnob] + dxFinal));
          this.knobDeltas[hKnob] += dxFinal;
          this.onKnobTurn?.(hKnob, dxFinal);
        }
        if (Math.abs(dy) > 0.0001) {
          // Invert Y so moving up = positive, then apply user invert setting
          let dyInv = -dy;
          if (this.settings.invertVerticalKnob) dyInv = -dyInv;
          this.knobPositions[vKnob] = Math.max(0, Math.min(1, this.knobPositions[vKnob] + dyInv));
          this.knobDeltas[vKnob] += dyInv;
          this.onKnobTurn?.(vKnob, dyInv);
        }
      }
      prevX = x;
      prevY = y;
      this.mousePollRAF = requestAnimationFrame(poll);
    };
    this.mousePollRAF = requestAnimationFrame(poll);
  }

  private stopMousePoll() {
    if (this.mousePollRAF) {
      cancelAnimationFrame(this.mousePollRAF);
      this.mousePollRAF = 0;
    }
    if ((this as any)._pollTracker) {
      window.removeEventListener('mousemove', (this as any)._pollTracker);
      (this as any)._pollTracker = null;
    }
  }

  private handleMouseDown(e: MouseEvent) {
    if (this.settings.inputMode !== 'mouse+keyboard') return;
    // Left click = left knob snap, Right click = right knob snap
    // We don't use clicks for knobs, mouse movement handles it
  }

  private handleMouseUp(_e: MouseEvent) {
    if (this.settings.inputMode !== 'mouse+keyboard') return;
  }

  private handleMouseMove(e: MouseEvent) {
    if (this.settings.inputMode !== 'mouse+keyboard') return;
    
    const sensitivity = (this.settings.mouseSensitivity || 1.0) * 0.003;
    const dx = e.movementX * sensitivity;
    
    if (Math.abs(dx) < 0.0001) return;
    
    // Determine which knob to control:
    // Left half of screen = left knob, right half = right knob
    const screenMid = window.innerWidth / 2;
    const side = e.clientX < screenMid ? 0 : 1;
    
    this.knobPositions[side] = Math.max(0, Math.min(1, this.knobPositions[side] + dx));
    this.knobDeltas[side] += dx;
    this.onKnobTurn?.(side, dx);
  }

  private handleKeyDown(e: KeyboardEvent) {
    if (e.repeat) return;
    const key = e.key.toLowerCase();

    // Check BT/FX (works in keyboard, mouse+keyboard, and mouse+keyboard-poll modes)
    if (this.settings.inputMode !== 'gamepad') {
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
    }

    // Check knobs (only in pure keyboard mode)
    if (this.settings.inputMode === 'keyboard') {
      const knob = this.knobKeyMap[key];
      if (knob) {
        e.preventDefault();
        this.keysDown.add(key);
        const delta = keyboardKnobStep(knob.direction, this.settings.keyLaserSensitivity);
        this.knobPositions[knob.side] = Math.max(0, Math.min(1, this.knobPositions[knob.side] + delta));
        this.knobDeltas[knob.side] += delta;
        this.onKnobTurn?.(knob.side, delta);
      }
    }
  }

  private handleKeyUp(e: KeyboardEvent) {
    const key = e.key.toLowerCase();
    this.keysDown.delete(key);

    if (this.settings.inputMode !== 'gamepad') {
      const lane = this.keyMap[key];
      if (lane !== undefined) {
        if (lane < 4) {
          this.onBTRelease?.(lane);
        } else {
          this.onFXRelease?.(lane);
        }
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
    if (this.settings.inputMode !== 'gamepad' || this.gamepadIndex === null) return;
    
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
          const delta = gamepadKnobDelta(axisValue - prevAxis, this.settings.laserSensitivity);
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
