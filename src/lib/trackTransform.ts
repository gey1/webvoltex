// The gameplay console is attached the way USC's default skin attaches it.
//
// bin/skins/Default/scripts/gameplay.lua:
//   SetUpCritTransform() resets the gfx transform, translates to
//   gameplay.critLine (x, y) and rotates by gameplay.critLine.rotation.
//   Those crit-line values are the track transform projected to the screen
//   (the critical line's center and its on-screen roll). render_crit_overlay
//   then draws the console in that local space. The skin does not recompute
//   zoom, tilt, or spin for the console.
//
// In this renderer the track group element is that transform. The highway
// canvas (judgement bar and its hit effects) and the EXCEED GEAR deck are
// both children of it, and that group is itself inside the screen-space
// spin wrapper. The deck's top edge sits on the critical line in
// track-local pixels (y = JUDGE_Y). Pitch, zoom and laser roll are written
// onto the track group. The lane spin is the parent wrapper's 2D rotate,
// around the critical line — not a rotateZ on this group. Putting the full
// spin into rotateZ turns the 2400px plane edge-on.
//
// Do not give the console its own rotateX/rotateZ. A previous Nemsys
// attempt did that, with a different transform-origin than the highway,
// so the booth stayed on the canvas bottom while the critical line swung
// away from it.

export interface TrackTransform {
  /** Horizontal swing. Omitted by the current camera (treated as 0). */
  translateX?: number;
  translateY: number;
  /**
   * Horizontal scale of the whole track, the hook a lane-split or zoom
   * can use. Omitted by the current camera (treated as 1). A split that
   * only moves lane vertices inside the canvas will not move the console
   * until it also changes this scale (or `extra`).
   */
  scaleX?: number;
  scaleY: number;
  rotateX: number;
  rotateZ: number;
  /** Extra CSS transform functions, applied last (leftmost in CSS order). */
  extra?: string;
}

/**
 * CSS transform for the track group. rotateX/rotateZ stay the rightmost
 * functions so they apply first, matching the previous highway canvas
 * (`rotateX(...) rotateZ(...)`). translate and scale at identity do not
 * move the mesh.
 */
export function formatTrackTransform(t: TrackTransform): string {
  const tx = finiteOr(t.translateX, 0);
  const ty = finiteOr(t.translateY, 0);
  const sx = finiteOr(t.scaleX, 1);
  const sy = finiteOr(t.scaleY, 1);
  const parts = [
    `translate(${tx}px, ${ty}px)`,
    `scale(${sx}, ${sy})`,
    `rotateX(${t.rotateX}deg)`,
    `rotateZ(${t.rotateZ}deg)`,
  ];
  if (t.extra) parts.push(t.extra);
  return parts.join(' ');
}

function finiteOr(value: number | undefined, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}
