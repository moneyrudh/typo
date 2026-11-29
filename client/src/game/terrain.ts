import { OBSTACLES } from "./actions";
import type { Ground, Platform, Slot } from "./types";

// The ground profile of a map: the height of the ground along the course, as contiguous
// segments that are flat or sloped (stairs). The runner's feet and the camera follow it, and the
// renderer builds rooftops (and later hills and ramps) from it. Neighbouring segments
// always meet at the same height, so pieces join seamlessly.

/** Where the course starts and how far past the finish it runs, in world x. */
export const TERRAIN_START = -2000;
export const TERRAIN_TAIL = 2000;

/** A flight of stairs: ground sloping from (x0, y0) to (x1, y1), with no word. */
export type Stairs = { x0: number; x1: number; y0: number; y1: number };

/**
 * Build the profile: the ground steps up/down at each climb / drop, falls away under
 * gaps between rooftops, and slopes along stairs.
 */
export function buildTerrain(slots: Slot[], stairs: Stairs[], endX: number): Ground[] {
  type Event = { x: number; apply(): void };
  const ground: Ground[] = [];
  let x0 = TERRAIN_START;
  let y = 0;
  const flatTo = (x: number) => {
    if (x > x0) ground.push({ x0, x1: x, y0: y, y1: y });
    x0 = x;
  };
  const events: Event[] = [];
  for (const s of slots) {
    const span = OBSTACLES[s.obstacle].span;
    if (span) {
      events.push({
        x: s.x,
        apply: () => {
          flatTo(s.x);
          ground.push({ x0: s.x, x1: s.x + span, y0: 0, y1: 0 });
          x0 = s.x + span;
        },
      });
    } else if (s.toElev !== s.elev) {
      events.push({
        x: s.x,
        apply: () => {
          flatTo(s.x);
          y = s.toElev;
        },
      });
    }
  }
  for (const st of stairs) {
    events.push({
      x: st.x0,
      apply: () => {
        flatTo(st.x0);
        ground.push({ x0: st.x0, x1: st.x1, y0: st.y0, y1: st.y1 });
        x0 = st.x1;
        y = st.y1;
      },
    });
  }
  events.sort((a, b) => a.x - b.x).forEach((e) => e.apply());
  flatTo(endX + TERRAIN_TAIL);
  return ground;
}

/** Ground height at world x (segments are sorted and contiguous). */
export function groundAt(ground: Ground[], x: number): number {
  let lo = 0;
  let hi = ground.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ground[mid].x0 <= x) lo = mid;
    else hi = mid - 1;
  }
  const g = ground[lo];
  if (g.y0 === g.y1) return g.y0;
  const t = Math.min(1, Math.max(0, (x - g.x0) / (g.x1 - g.x0)));
  return g.y0 + (g.y1 - g.y0) * t;
}

/** Raised flat stretches become container platforms (one per stretch). */
export function platformsFrom(ground: Ground[]): Platform[] {
  return ground
    .filter((g) => g.y0 === g.y1 && g.y0 > 0)
    .map((g) => ({ x0: g.x0, x1: g.x1, h: g.y0, skins: [] }));
}
