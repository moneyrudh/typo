import type { Vector3 } from "three";
import type { SoundOpts } from "../audio/audio";
import type { SoundId } from "../audio/sounds";
import { RUN_SPEED } from "../config";
import type { SlotRun } from "../game/session";
import type { Action, Slot } from "../game/types";
import { STRIKE_HIDDEN, STRIKE_LAND } from "./character/anim";
import type { Effects } from "./effects";
import { STRIKE_REACH } from "./enemy";

// The move registry (effects side): one-shot puffs, lettering and sounds timed to points in
// each move and crash, a continuous trail while a move is underway, and what happens when
// the runner hits an obstacle that has no mesh to shatter (like a wall).

/** Effects plus ways to punch the whole frame, and a look at how each word went. */
export type FxCtx = {
  effects: Effects;
  shake(amount: number): void;
  /** Hit-stop: hold the game still for a moment (real seconds). */
  freeze(sec: number): void;
  /** Print the frame as a riso negative for `invert` real seconds; split the inks by `split`. */
  flash(invert: number, split: number): void;
  /** Push the camera in by `amount` (0..1); it eases back out. */
  punch(amount: number): void;
  /** How the player did on a slot (e.g. whether a parry was a deflect or a block). */
  run(slot: Slot): SlotRun;
  /** Play a sound (see audio/sounds.ts). */
  sound(id: SoundId, opts?: SoundOpts): void;
};

/** Fired once when a move / crash passes `p`. `x` is the runner, `y` the ground it lands on. */
export type Beat = { p: number; fire(fx: FxCtx, s: Slot, x: number, y: number): void };

export type MoveFx = {
  /** Played as the move sets off (the word is done and the runner commits). */
  sound?: SoundId;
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
      fx.sound("crash");
      fx.shake(0.25);
    },
  },
  { p: 0.8, fire: (fx, s, x) => (fx.effects.dust(x, s.elev, 4, 0.6), fx.sound("step")) },
];

/**
 * Blade meets blade. A perfect deflect gets the full anime moment (ROADMAP §5.6): hit-stop,
 * a one-frame riso negative, the inks splitting, sparks, speed lines, a camera punch-in
 * and CLANG. A block is a smaller clank.
 */
function clash(fx: FxCtx, s: Slot, x: number) {
  const cx = x + 30;
  const cy = s.elev + 100;
  if (fx.run(s).parry === "deflect") {
    fx.freeze(0.09);
    fx.flash(0.16, 1);
    fx.punch(1);
    fx.effects.sparks(cx, cy, 22, 1.4);
    fx.effects.flash("speed", cx, cy, 520, 520, 0.4, 0, 1.25);
    fx.effects.flash("glint", cx, cy, 90, 90, 0.3, 0.4);
    fx.effects.text(cx + 10, cy + 60, "CLANG!", 1.4);
    fx.sound("clang");
    fx.shake(0.35);
  } else {
    fx.flash(0, 0.4);
    fx.effects.sparks(cx, cy, 8, 0.8);
    fx.effects.text(cx + 10, cy + 50, "CLANK");
    fx.sound("clank");
    fx.shake(0.15);
  }
}

const defaultCrash: Beat[] = [{ p: 0.4, fire: (fx, _s, x, y) => fx.effects.dust(x, y, 5, 0.9) }];

/** Feet back on the ground after a move: dust, and a thud `gain` loud. */
const landing = (p: number, puffs: number, size: number, gain = 0.8): Beat => ({
  p,
  fire: (fx, _s, x, y) => {
    fx.effects.dust(x, y, puffs, size);
    fx.sound("land", { gain });
  },
});

export const MOVE_FX: Record<Action, MoveFx> = {
  jump: { sound: "whoosh", crashBeats: defaultCrash },
  slide: {
    sound: "scrape",
    trail: { p0: 0.2, p1: 0.75, every: 0.05, fire: (fx, s, x) => fx.effects.dust(x + 18, s.elev, 1, 0.6) },
    crashBeats: [{ p: 0.38, fire: (fx, _s, x, y) => fx.effects.dust(x - 10, y, 7, 1) }],
  },
  vault: {
    sound: "whoosh",
    beats: [{ p: 0.3, fire: (fx, s) => (fx.effects.dust(s.x, s.elev + 42, 3, 0.4), fx.sound("step", { pitch: 1.4 })) }],
    crashBeats: defaultCrash,
  },
  climb: {
    beats: [
      { p: 0.32, fire: (fx, s) => (fx.effects.dust(s.x - 4, s.elev + 26, 3, 0.4), fx.sound("step", { pitch: 1.2 })) },
      { p: 0.4, fire: (fx, s) => (fx.effects.dust(s.x + 4, s.toElev, 4, 0.5), fx.sound("step")) },
    ],
    crashBeats: [{ p: 0.44, fire: (fx, s, x) => fx.effects.cloud(x + 10, s.elev + 40, 1.4) }],
    impact(fx, s) {
      fx.effects.cloud(s.x - 10, s.elev + 30, 0.6);
      fx.effects.text(s.x + 30, s.elev + 120, "SPLAT!");
      fx.sound("crash");
      fx.shake(0.3);
    },
  },
  drop: {
    beats: [landing(0.53, 8, 1.2, 1)],
    crashBeats: [
      {
        p: 0.38,
        fire: (fx, _s, x, y) => {
          fx.effects.cloud(x + 10, y, 0.7);
          fx.effects.text(x + 20, y + 100, "OOF!");
          fx.sound("crash");
          fx.shake(0.25);
        },
      },
    ],
  },
  leap: {
    beats: [
      { p: 0.24, fire: (fx, s) => (fx.effects.dust(s.x - 6, s.elev, 3, 0.5), fx.sound("whoosh")) },
      landing(0.78, 6, 1),
    ],
    crashBeats: gapCrashBeats,
  },
  wallrun: {
    sound: "whoosh",
    beats: [landing(0.88, 6, 1)],
    // scuffs on the wall where each foot strikes, following the runner up and down
    trail: {
      p0: 0.26,
      p1: 0.74,
      every: 0.09,
      fire: (fx, _s, _x, foot) => {
        fx.effects.scuff(foot.x, foot.y, foot.z - 4);
        fx.sound("step", { pitch: 1.3, gain: 0.7 });
      },
    },
    crashBeats: gapCrashBeats,
  },
  flip: {
    beats: [
      // take-off: the runner's timeline position at p 0.24, before the obstacle
      { p: 0.24, fire: (fx, s) => (fx.effects.dust(s.x - RUN_SPEED * s.actionDur * 0.26, s.elev, 3, 0.6), fx.sound("whoosh", { pitch: 0.8 })) },
      landing(0.84, 6, 1),
    ],
    crashBeats: defaultCrash,
  },
  flipoff: {
    sound: "whoosh",
    beats: [landing(0.64, 8, 1.2, 1)],
    crashBeats: [
      {
        p: 0.38,
        fire: (fx, _s, x, y) => {
          fx.effects.cloud(x + 10, y, 0.7);
          fx.effects.text(x + 20, y + 100, "OOF!");
          fx.sound("crash");
          fx.shake(0.25);
        },
      },
    ],
  },
  parry: {
    beats: [{ p: 0.3, fire: (fx, s, x) => clash(fx, s, x) }],
    crashBeats: [
      {
        p: 0.01,
        fire: (fx, s, x) => {
          // the cut lands: a slash across the runner
          fx.effects.flash("slash", x + 6, s.elev + 70, 170, 26, 0.45, -0.9);
          fx.effects.ink(x + 6, s.elev + 70, 6, 1);
          fx.effects.text(x + 20, s.elev + 130, "OUCH!");
          fx.sound("shing", { pitch: 0.7 });
          fx.sound("crash", { gain: 0.6 });
          fx.flash(0, 0.6);
          fx.shake(0.3);
        },
      },
    ],
  },
  strike: {
    beats: [
      {
        // vanish: a burst of ink and streaks to where the runner will reappear
        p: STRIKE_HIDDEN[0],
        fire: (fx, s, x) => {
          const land = s.x + STRIKE_LAND;
          fx.effects.ink(x, s.elev + 50, 10, 1.4);
          fx.effects.flash("streak", (x + land) / 2, s.elev + 52, land - x + 40, 70, 0.35, 0, 1);
          fx.sound("blink");
        },
      },
      {
        // reappear past the enemy; one cut across it, a beat of stillness
        p: STRIKE_HIDDEN[1],
        fire: (fx, s, x) => {
          const enemy = s.x + STRIKE_REACH;
          fx.effects.ink(x, s.elev + 40, 8, 1.2);
          fx.effects.flash("slash", enemy, s.elev + 62, 320, 34, 0.7, 0.32, 1.05);
          fx.freeze(0.06);
          fx.sound("shing");
          fx.flash(0, 0.7);
          fx.punch(0.5);
          fx.shake(0.2);
        },
      },
      { p: 0.42, fire: (fx, s) => fx.effects.text(s.x + STRIKE_REACH, s.elev + 130, "SHING!", 1.25) },
    ],
    crashBeats: [
      {
        // knocked back by the brawler's bat
        p: 0.04,
        fire: (fx, s, x) => {
          fx.effects.dust(x, s.elev, 5, 0.9);
          fx.effects.text(x + 30, s.elev + 110, "WHAM!");
          fx.sound("bonk");
          fx.shake(0.3);
        },
      },
    ],
  },
};
