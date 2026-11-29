import type { Ground, Platform, Slot } from "./types";

// The ground profile of a map: the height of the ground along the course, as contiguous
// segments that are flat or sloped. The runner's feet and the camera follow it, and the
// renderer builds rooftops (and later hills and ramps) from it. Neighbouring segments
// always meet at the same height, so pieces join seamlessly.

/** Where the course starts and how far past the finish it runs, in world x. */
export const TERRAIN_START = -2000;
export const TERRAIN_TAIL = 2000;

/** Build the profile from the slots: the ground changes height at each climb / drop. */
export function buildTerrain(slots: Slot[], endX: number): Ground[] {
  const ground: Ground[] = [];
  let x0 = TERRAIN_START;
  let y = 0;
  for (const s of slots) {
    if (s.toElev === s.elev) continue;
    ground.push({ x0, x1: s.x, y0: y, y1: y });
    x0 = s.x;
    y = s.toElev;
  }
  ground.push({ x0, x1: endX + TERRAIN_TAIL, y0: y, y1: y });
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
