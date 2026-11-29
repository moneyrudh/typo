import type { Vector3 } from "three";
import type { Action, Slot } from "../game/types";
import type { Effects } from "./effects";

// The move registry (effects side): one-shot puffs and lettering timed to points in each
// move and crash, a continuous trail while a move is underway, and what happens when the
// runner hits an obstacle that has no mesh to shatter (like a wall).

/** Effects plus a camera shake, so moves can punch the frame. */
export type FxCtx = { effects: Effects; shake(amount: number): void };

/** Fired once when a move / crash passes `p`. `x` is the runner, `y` the ground it lands on. */
export type Beat = { p: number; fire(fx: FxCtx, s: Slot, x: number, y: number): void };

type MoveFx = {
  beats?: Beat[];
  crashBeats?: Beat[];
  /**
   * Fired every `every` game-seconds between p0 and p1 of the move, alternating feet.
   * `x` is the runner; `foot` is the sole of the foot whose turn it is.
   */
  trail?: { p0: number; p1: number; every: number; fire(fx: FxCtx, s: Slot, x: number, foot: Vector3): void };
  /** Crash impact when the obstacle has no mesh (otherwise the mesh shatters). */
  impact?(fx: FxCtx, s: Slot): void;
};

/** Missed gap: slam into the far wall (dust off the ledge), then a puff on hauling up. */
const gapCrashBeats: Beat[] = [
  {
    p: 0.29,
    fire: (fx, s, x) => {
      fx.effects.dust(x + 12, s.elev, 4, 0.6);
      fx.effects.text(x + 10, s.elev + 80, "WHUMP!");
      fx.shake(0.25);
    },
  },
  { p: 0.8, fire: (fx, s, x) => fx.effects.dust(x, s.elev, 4, 0.6) },
];

const defaultCrash: Beat[] = [{ p: 0.4, fire: (fx, _s, x, y) => fx.effects.dust(x, y, 5, 0.9) }];

export const MOVE_FX: Record<Action, MoveFx> = {
  jump: { crashBeats: defaultCrash },
  slide: {
    trail: { p0: 0.2, p1: 0.75, every: 0.05, fire: (fx, s, x) => fx.effects.dust(x + 18, s.elev, 1, 0.6) },
    crashBeats: [{ p: 0.38, fire: (fx, _s, x, y) => fx.effects.dust(x - 10, y, 7, 1) }],
  },
  vault: {
    beats: [{ p: 0.3, fire: (fx, s) => fx.effects.dust(s.x, s.elev + 42, 3, 0.4) }],
    crashBeats: defaultCrash,
  },
  climb: {
    beats: [
      { p: 0.32, fire: (fx, s) => fx.effects.dust(s.x - 4, s.elev + 26, 3, 0.4) },
      { p: 0.4, fire: (fx, s) => fx.effects.dust(s.x + 4, s.toElev, 4, 0.5) },
    ],
    crashBeats: [{ p: 0.44, fire: (fx, s, x) => fx.effects.cloud(x + 10, s.elev + 40, 1.4) }],
    impact(fx, s) {
      fx.effects.cloud(s.x - 10, s.elev + 30, 0.6);
      fx.effects.text(s.x + 30, s.elev + 120, "SPLAT!");
      fx.shake(0.3);
    },
  },
  drop: {
    beats: [{ p: 0.53, fire: (fx, _s, x, y) => fx.effects.dust(x, y, 8, 1.2) }],
    crashBeats: [
      {
        p: 0.38,
        fire: (fx, _s, x, y) => {
          fx.effects.cloud(x + 10, y, 0.7);
          fx.effects.text(x + 20, y + 100, "OOF!");
          fx.shake(0.25);
        },
      },
    ],
  },
  leap: {
    beats: [
      { p: 0.24, fire: (fx, s) => fx.effects.dust(s.x - 6, s.elev, 3, 0.5) },
      { p: 0.78, fire: (fx, _s, x, y) => fx.effects.dust(x, y, 6, 1) },
    ],
    crashBeats: gapCrashBeats,
  },
  wallrun: {
    beats: [{ p: 0.88, fire: (fx, _s, x, y) => fx.effects.dust(x, y, 6, 1) }],
    // scuffs on the wall where each foot strikes, following the runner up and down
    trail: { p0: 0.26, p1: 0.74, every: 0.09, fire: (fx, _s, _x, foot) => fx.effects.scuff(foot.x, foot.y, foot.z - 4) },
    crashBeats: gapCrashBeats,
  },
};
