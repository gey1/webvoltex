/**
 * Laser input timing and knob speed.
 *
 * Matched to USC (Drewol/unnamed-sdvx-clone):
 * - Scoring.cpp: laser ticks and m_UpdateLasers use playback time + LaserOffset.
 *   Button ticks use InputOffset. The two offsets are not mixed.
 * - Input.cpp: Key_Sensitivity (default 3) and Controller_Sensitivity (default 1)
 *   are separate from Mouse_Sensitivity.
 *
 * Keyboard knobs here are one step per keydown (this client ignores key repeat).
 * USC spins continuously while the key is held (`rawKeyState * deltaTime`).
 * The default of 3 keeps the previous hard-coded step of 0.05, which is what
 * USC's default produces in a single 60 Hz frame (3 * 1/60).
 * Gamepad keeps the previous axis scale of 0.1 at controller sensitivity 1.
 */

/** Previous keyboard knob step, preserved at USC's default key sensitivity. */
export const KEY_LASER_STEP_AT_USC_DEFAULT = 0.05;
/** GameConfigKeys::Key_Sensitivity default in USC GameConfig.cpp. */
export const USC_KEY_LASER_SENSITIVITY = 3;
/** Previous gamepad axis delta scale, preserved at USC's default controller sensitivity. */
export const GAMEPAD_KNOB_SCALE_AT_USC_DEFAULT = 0.1;
/** GameConfigKeys::Controller_Sensitivity default in USC GameConfig.cpp. */
export const USC_CONTROLLER_SENSITIVITY = 1;

function finiteOr(value: number, fallback: number): number {
  return Number.isFinite(value) ? value : fallback;
}

/** Chart time used for button hit tests. USC: playback + InputOffset. */
export function buttonInputTime(chartTimeMs: number, inputOffsetMs: number): number {
  return chartTimeMs + finiteOr(inputOffsetMs, 0);
}

/**
 * Chart time used for laser cursor, slam windows and laser tick judgement.
 * USC Scoring.cpp: `m_playback->GetLastTime() + m_laserOffset`.
 * Positive offset judges lasers later, same sign as button input offset.
 * Visuals do not use this.
 */
export function laserInputTime(chartTimeMs: number, laserOffsetMs: number): number {
  return chartTimeMs + finiteOr(laserOffsetMs, 0);
}

/** Signed knob step for one keyboard laser-key press. */
export function keyboardKnobStep(direction: number, keyLaserSensitivity: number): number {
  const sens = finiteOr(keyLaserSensitivity, USC_KEY_LASER_SENSITIVITY);
  return direction * KEY_LASER_STEP_AT_USC_DEFAULT * (sens / USC_KEY_LASER_SENSITIVITY);
}

/**
 * Gamepad knob delta for one poll.
 * `axisDelta` is the change in the axis since the previous poll (USC non-direct mode).
 */
export function gamepadKnobDelta(axisDelta: number, laserSensitivity: number): number {
  const sens = finiteOr(laserSensitivity, USC_CONTROLLER_SENSITIVITY);
  return axisDelta * GAMEPAD_KNOB_SCALE_AT_USC_DEFAULT * (sens / USC_CONTROLLER_SENSITIVITY);
}

/**
 * Which laser sides should trigger a slam sample this frame.
 * The engine reports the chart time of a slam on every frame it counts as hit;
 * the sample plays once per segment (USC OnLaserSlamHit).
 */
export function nextSlamSoundMarks(
  reported: [number | null, number | null],
  alreadyPlayed: [number | null, number | null],
): { play: [boolean, boolean]; marks: [number | null, number | null] } {
  const play: [boolean, boolean] = [false, false];
  const marks: [number | null, number | null] = [alreadyPlayed[0], alreadyPlayed[1]];
  for (let i = 0; i < 2; i++) {
    const seg = reported[i];
    if (seg !== null && seg !== alreadyPlayed[i]) {
      play[i] = true;
      marks[i] = seg;
    }
  }
  return { play, marks };
}
