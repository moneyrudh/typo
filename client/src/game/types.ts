export type Action =
  | "jump"
  | "slide"
  | "vault"
  | "climb"
  | "drop"
  | "leap"
  | "wallrun"
  | "flip" // front flip over a low obstacle
  | "flipoff" // front flip off the end of a raised platform
  | "parry" // block an enemy's attack: timing, not speed (see game/session.ts)
  | "strike"; // hit an enemy left open

export type ObstacleKind =
  | "crate"
  | "barrier"
  | "acunit"
  | "beam"
  | "sign"
  | "railing"
  | "bench"
  | "ledge" // wall face of a raised platform (climb)
  | "edge" // end of a raised platform (drop)
  | "gap" // gap between rooftops (leap)
  | "wallgap" // wide gap with a wall behind it to run along (wallrun)
  | "ninja" // a rooftop ninja swinging at the runner (parry)
  | "opening"; // the same ninja after the exchange, guard open (strike)

export type Biome = "city";

/** One word/obstacle in the daily map, fully resolved with timings. */
export type Slot = {
  index: number;
  word: string;
  action: Action;
  obstacle: ObstacleKind;
  tricky: boolean;
  /** World x of the obstacle's contact point (centre, wall face or edge). */
  x: number;
  /** Ground height the runner is on before / after this slot. */
  elev: number;
  toElev: number;
  /** Game time the word appears and slow-mo is fully in. */
  t1: number;
  /** Game time the action happens (or the crash run-up starts). */
  t2: number;
  /** Game-seconds the action animation takes. */
  actionDur: number;
  /** Game time the runner reaches the obstacle (crash moment if missed). */
  hitT: number;
  /** Real seconds the player has to type the word. */
  windowReal: number;
  /** Time scale during the window: WINDOW_GAME_GAP / windowReal. */
  slowmo: number;
  /** Which look the obstacle has today (index into its skin list, see content/skins.ts). */
  skin: number;
};

/** One piece of the ground profile: height y0 at x0 rising/falling linearly to y1 at x1. */
export type Ground = { x0: number; x1: number; y0: number; y1: number };

/** A raised block the runner climbs onto and later drops off. */
export type Platform = {
  x0: number;
  x1: number;
  h: number;
  /** Skin of each container segment, left to right. */
  skins: number[];
};

/** One enemy: it attacks (a parry slot), then is open to a strike (the next slot). */
export type Encounter = { parry: number; strike: number };

export type DailyMap = {
  date: string; // YYYY-MM-DD
  day: number; // daily #, 1 = launch day
  biome: Biome;
  slots: Slot[];
  /** Ground height along the course (see game/terrain.ts). */
  terrain: Ground[];
  platforms: Platform[];
  /** Enemy fights: the slot index of the enemy's attack and of the runner's strike after it. */
  encounters: Encounter[];
  /** Game time at which the run is over. */
  endT: number;
};

/** How well a word was typed. Speed sets the tier; any typo drops it one step. */
export type Rating = "perfect" | "great" | "nice" | "phew";
export type SlotOutcome = Rating | "missed";
