import { FRAME_H, FRAME_W, MAX_AHEAD, PANEL_H, RUNNER_SCREEN_X } from "./config";

// The frame's size in logical units. The scale is whatever fits the smallest frame
// (FRAME_W × FRAME_H) on screen; the frame then takes the screen's own shape in those units,
// so a wide screen gets a wider game view and a tall one a taller game view, while the HUD,
// keyboard and text keep the same size. Updated by fit() on every resize.

export const view = { w: FRAME_W, h: FRAME_H, gameH: FRAME_H - PANEL_H, scale: 1 };

const safeProbe = document.createElement("div");
safeProbe.style.cssText =
  "position:fixed;visibility:hidden;pointer-events:none;padding:var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left)";
document.body.appendChild(safeProbe);

/** Size the frame to the screen, clear of notches and home indicators. */
export function fit(): typeof view {
  // read the resolved env(safe-area-inset-*) values off a probe element's padding
  const css = getComputedStyle(safeProbe);
  const inset = (side: string) => parseFloat(css.getPropertyValue(`padding-${side}`)) || 0;
  const vw = (window.visualViewport?.width ?? window.innerWidth) - inset("left") - inset("right");
  const vh = (window.visualViewport?.height ?? window.innerHeight) - inset("top") - inset("bottom");
  view.scale = Math.min(vw / FRAME_W, vh / FRAME_H);
  view.w = vw / view.scale;
  view.h = vh / view.scale;
  view.gameH = view.h - PANEL_H;
  return view;
}

/** Where the runner sits across the game view: the left, unless that would show too much ahead. */
export function runnerScreenX(): number {
  return Math.max(RUNNER_SCREEN_X, view.w - MAX_AHEAD);
}
