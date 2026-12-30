import type { Group } from "three";
import type { Action, Slot } from "../game/types";
import { MOVE_ANIMS, runLegs, type MoveAnim } from "./character/anim";
import { track } from "./character/pose";
import { makeBat, makeKatana } from "./character/weapons";
import { STRIKE_REACH } from "./enemy";
import { MOVE_FX, type MoveFx } from "./moveFx";
import type { Palette } from "./palette";
import { smoothstep } from "../engine/math";

// How the runner fights depends on who they are (ROADMAP 3.8). A fight style says what the
// runner holds for each fight move, and can do a move its own way, in one or more versions;
// with several, each slot picks one (the same for everyone on a day), so the same attack
// doesn't always look the same. Moves a style doesn't list use MOVE_ANIMS / MOVE_FX.
// - blade: a katana for everything, and the strike is the blink cut (the ninja's way).
// - street: no blade. An aluminium bat to turn a blade aside; strikes are an uppercut or a
//   dropkick.

export type FightStyle = "blade" | "street";

/** One way of doing a move: how the body moves, and its effects and sounds. */
export type MoveVersion = { anim: MoveAnim; fx: MoveFx };

type FightStyleDef = {
  /** What the runner holds during each fight move (none: bare hands). */
  weapons: Partial<Record<Action, (pal: Palette) => Group>>;
  /** Moves done this style's way: a slot picks one of the versions. */
  moves: Partial<Record<Action, MoveVersion[]>>;
};

// ---------- the street strikes ----------
// The strike lands at p 0.3 (ACTIONS.strike.contact), when the runner's timeline is at the
// contact point and the brawler stands STRIKE_REACH ahead. The timeline keeps moving at run
// speed (about 45 units per 0.14 of the move), so to stay at the brawler for the hit the
// pose's x falls back by that much, then catches up. Missing reuses the bat to the face
// (the default strike's crash).
//
// Leaning back (negative pitch) swings the legs forward: legs held level in front while
// leaning back by L need hips of about π/2 − L.

/** Duck under the cocked bat, then drive up through the brawler's chin. */
const UPPERCUT = track([
  [0, { y: 42, spine: 0.3 }],
  [0.14, { x: 22, y: 31, spine: 0.95, head: -0.5, nHip: 0.95, nKnee: -1.5, fHip: -0.25, fKnee: -0.9, nSh: 0.5, nEl: 2.1, fSh: 0.9, fEl: 2.0 }],
  [0.3, { x: STRIKE_REACH - 30, y: 47, spine: -0.1, head: -0.05, nHip: -0.25, nKnee: -0.2, nAnkle: -0.5, fHip: 0.9, fKnee: -0.8, nSh: 2.7, nEl: 0.55, nWr: 0.2, fSh: -0.5, fEl: 1.7 }],
  [0.44, { x: STRIKE_REACH - 80, y: 45, spine: -0.15, nSh: 3.05, nEl: 0.3 }],
  [0.7, { x: -40, y: 42, spine: 0.35, head: -0.2, nSh: 0.6, nEl: 1.3, nWr: 0, fSh: 0.2, fEl: 1.4 }],
  [1, { x: 0, y: 42, spine: 0.3, nSh: 0.2, nEl: 1.3, fSh: -0.2, fEl: 1.3 }],
]);

/** Leap feet first into the brawler, bounce off and land running. */
const DROPKICK = track([
  [0, { y: 42, spine: 0.3 }],
  [0.12, { x: 10, y: 34, spine: 0.65, head: -0.3, nHip: 1.0, nKnee: -1.5, fHip: 0.7, fKnee: -1.6, nSh: -0.9, nEl: 0.5, fSh: -0.8, fEl: 0.5 }],
  // both legs out level at the brawler's chest, leaning back, arms flung up for balance
  [0.3, { x: STRIKE_REACH - 42, y: 58, pitch: -1.1, spine: -0.05, head: 0.35, nHip: 0.5, nKnee: -0.05, nAnkle: -0.6, fHip: 0.35, fKnee: -0.1, fAnkle: -0.5, nSh: -1.6, nEl: 0.4, fSh: 2.4, fEl: 0.5 }],
  // bounce back off the brawler, knees tucked
  [0.44, { x: STRIKE_REACH - 105, y: 56, pitch: -0.5, spine: 0.1, head: 0.1, nHip: 1.1, nKnee: -1.7, fHip: 0.9, fKnee: -1.8, nSh: 0.6, fSh: 1.2 }],
  [0.62, { x: -50, y: 33, pitch: 0, spine: 0.65, head: -0.3, nHip: 1.0, nKnee: -1.6, nAnkle: 0.2, fHip: 0.7, fKnee: -1.7, nSh: 0.8, nEl: 1.0, fSh: 0.5, fEl: 1.0 }],
  [0.8, { x: -22, y: 40, spine: 0.4, head: -0.2, nHip: 0.2, nKnee: -0.9, fHip: 0.5, fKnee: -1.1 }],
  [1, { x: 0, y: 42, spine: 0.3, nHip: -0.1, nKnee: -0.8, fHip: 0.5, fKnee: -1.2, nSh: 0.2, nEl: 1.3, fSh: -0.2, fEl: 1.3 }],
]);

const strikeMiss = { crash: MOVE_ANIMS.strike.crash, crashShape: MOVE_ANIMS.strike.crashShape, crashExitX: MOVE_ANIMS.strike.crashExitX };
const strikeMissFx = { crashBeats: MOVE_FX.strike.crashBeats };

/** The hit itself: a pop of ink at the brawler, lettering, and a short hit-stop. */
const hit = (text: string, pitch: number): MoveFx["beats"] => [
  {
    p: 0.3,
    fire: (fx, s) => {
      const at = s.x + STRIKE_REACH - 6;
      fx.effects.ink(at, s.elev + 70, 8, 1.1);
      fx.effects.flash("glint", at, s.elev + 70, 80, 80, 0.25, 0.3);
      fx.effects.text(at + 10, s.elev + 130, text, 1.2);
      fx.sound("punch", { pitch });
      fx.freeze(0.05);
      fx.flash(0, 0.5);
      fx.punch(0.4);
      fx.shake(0.22);
    },
  },
];

const street: FightStyleDef = {
  weapons: { parry: (pal) => makeBat(pal, pal.metal) },
  moves: {
    strike: [
      {
        anim: {
          track: UPPERCUT,
          ...strikeMiss,
          // legs fall back into the run once the punch is through
          shape: (pose, p, c) => runLegs(pose, c.phase, smoothstep((p - 0.5) / 0.25)),
        },
        fx: { sound: "whoosh", beats: hit("POW!", 1), ...strikeMissFx },
      },
      {
        anim: { track: DROPKICK, ...strikeMiss },
        fx: {
          sound: "whoosh",
          beats: [
            ...hit("BAM!", 0.85)!,
            {
              p: 0.62,
              fire: (fx, _s, x, y) => {
                fx.effects.dust(x, y, 6, 1);
                fx.sound("land");
              },
            },
          ],
          ...strikeMissFx,
        },
      },
    ],
  },
};

export const FIGHT_STYLES: Record<FightStyle, FightStyleDef> = {
  blade: { weapons: { parry: makeKatana, strike: makeKatana }, moves: {} },
  street,
};

/** A small stable hash of a slot, so its version is the same on every device. */
function slotHash(slot: Slot): number {
  let h = slot.index * 31;
  for (const ch of slot.word) h = (h * 33 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/** How this slot's move is done in `style`: its own version, or the move's usual one. */
export function moveVersion(style: FightStyle, slot: Slot): MoveVersion {
  const versions = FIGHT_STYLES[style].moves[slot.action];
  if (!versions?.length) return { anim: MOVE_ANIMS[slot.action], fx: MOVE_FX[slot.action] };
  return versions[slotHash(slot) % versions.length];
}
