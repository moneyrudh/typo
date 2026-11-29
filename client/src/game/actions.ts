import type { Action, ObstacleKind } from "./types";

// The move registry (game side): how long each move takes, when it reaches its obstacle,
// and how it changes the runner's height. Obstacles list the actions that can clear them.
// A new move is one entry here, its words in content/words.ts, and its animation + effects
// in render/character/anim.ts and render/moveFx.ts.

export type ActionSpec = {
  /** Game-seconds the move takes, starting at t2. */
  duration: number;
  /** Fraction of the move at which the runner reaches the obstacle's contact point. */
  contact: number;
  /** Game-seconds the crash + recovery takes, starting at the contact point. */
  crashDur: number;
  /** Levels the move takes the runner up (+) or down (-); a crash ends up there too. */
  rise: number;
  /** A fight move: against an enemy, with the runner's blade drawn. */
  fight?: boolean;
  /**
   * Scored on timing instead of speed: the last letter has to land just before the window
   * closes (see Session.complete). Such words don't count towards wpm.
   */
  timing?: boolean;
};

export const ACTIONS: Record<Action, ActionSpec> = {
  jump: { duration: 0.66, contact: 0.5, crashDur: 0.6, rise: 0 },
  slide: { duration: 0.85, contact: 0.5, crashDur: 0.75, rise: 0 },
  vault: { duration: 0.64, contact: 0.5, crashDur: 0.6, rise: 0 },
  climb: { duration: 1.0, contact: 0.3, crashDur: 0.95, rise: 1 },
  drop: { duration: 0.75, contact: 0.12, crashDur: 0.8, rise: -1 },
  // gap moves reach the near edge (take-off) at `contact`; a miss catches the far ledge
  leap: { duration: 1.1, contact: 0.24, crashDur: 0.95, rise: 0 },
  wallrun: { duration: 1.1, contact: 0.2, crashDur: 1.05, rise: 0 },
  flip: { duration: 1.05, contact: 0.5, crashDur: 0.6, rise: 0 },
  flipoff: { duration: 1.1, contact: 0.12, crashDur: 0.8, rise: -1 },
  // combat: `contact` is when blade meets blade (parry) or the cut lands (strike)
  parry: { duration: 0.8, contact: 0.3, crashDur: 0.85, rise: 0, fight: true, timing: true },
  strike: { duration: 0.95, contact: 0.3, crashDur: 0.9, rise: 0, fight: true },
};

/** Height of one level (a raised platform), in world units. */
export const PLATFORM_H = 84;

export type ObstacleSpec = {
  /**
   * Every action that clears it (all with the same rise); the generator picks one per slot,
   * so the same obstacle can ask for different words. The first is the classic one.
   */
  actions: Action[];
  width: number;
  /** Top surface (hand/feet contact) height above its base. */
  height: number;
  /** For overhead obstacles: height of the underside. */
  underside?: number;
  /** For gaps: how far the ground falls away after the contact point (the near edge). */
  span?: number;
  /**
   * Levels the obstacle can stand on, inclusive (0 = street, 1+ = rooftops, negative =
   * underground). Omitted = anywhere. The generator only places it where it fits.
   */
  levels?: [number, number];
  /**
   * How it's drawn, if not as an object of its own: part of the terrain (walls and edges,
   * drawn with the platforms) or an enemy (drawn and animated by render/enemy.ts).
   */
  draw?: "terrain" | "enemy";
  /** Part of the ground (walls, edges) rather than an object, so it may repeat a bit more. */
  structural?: boolean;
};

export const OBSTACLES: Record<ObstacleKind, ObstacleSpec> = {
  crate: { actions: ["jump", "flip"], width: 48, height: 48 },
  barrier: { actions: ["jump", "flip"], width: 66, height: 44, levels: [0, 0] }, // road works
  acunit: { actions: ["jump", "flip"], width: 58, height: 50 },
  beam: { actions: ["slide"], width: 18, height: 86, underside: 64 },
  sign: { actions: ["slide"], width: 84, height: 96, underside: 66, levels: [0, 0] }, // shop sign
  railing: { actions: ["vault"], width: 8, height: 42 },
  bench: { actions: ["vault"], width: 30, height: 44, levels: [0, 0] }, // street furniture
  ledge: { actions: ["climb"], width: 0, height: PLATFORM_H, structural: true, draw: "terrain" },
  edge: { actions: ["drop", "flipoff"], width: 0, height: PLATFORM_H, structural: true, draw: "terrain" },
  gap: { actions: ["leap"], width: 0, height: 0, span: 165, levels: [1, Infinity] }, // between rooftops
  wallgap: { actions: ["wallrun"], width: 0, height: 0, span: 230, levels: [1, Infinity] },
  ninja: { actions: ["parry"], width: 0, height: 0, draw: "enemy" }, // streets and rooftops
  brawler: { actions: ["strike"], width: 0, height: 0, levels: [0, 0], draw: "enemy" }, // street
};
