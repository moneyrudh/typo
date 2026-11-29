import { Group, Vector3, type Object3D } from "three";
import { clamp, lerp, smoothstep } from "../engine/math";
import type { Session, SlotRun } from "../game/session";
import type { EnemyKind, Slot } from "../game/types";
import { HEAD_POINTS, type RigLook } from "./character/looks";
import { lerpPose, lowestSole, NEUTRAL, type Pose } from "./character/pose";
import { Rig } from "./character/rig";
import { Scarf } from "./character/scarf";
import { makeBat, makeKatana } from "./character/weapons";
import type { FxCtx } from "./moveFx";
import type { Palette } from "./palette";

// Enemies: one per fight word, placed by the generator like any obstacle, each played out
// from the clock and how its word went, like the runner.
// - The ninja (parry) waits just off the running line, winds up while the word is up and
//   steps in to cut as the runner arrives. A deflect knocks it down; a block makes it reel
//   a step; if the cut lands (a missed parry) it is unhurt and settles back on guard. The
//   runner runs on past it either way.
// - The brawler (strike) squares up with a bat. Struck, it freezes, drops and vanishes in
//   ink; missed, it swings and knocks the runner back, and is still standing.
// Enemies stand off the running line (ENEMY_Z) so the runner passes in front of them.
//
// Poses are in the enemy's own frame (forward = towards the runner, -x in the world).

/** The ninja's pelvis is this far ahead of the parry contact point while it waits. */
export const NINJA_REACH = 122;
/** The brawler stands this far ahead of the strike contact point. */
export const STRIKE_REACH = 72;
const ENEMY_Z = -38; // off the running line
const LUNGE_Z = -16; // stepping in to attack
const STEP = 30; // lunge forward into the cut

const full = (p: Partial<Pose>): Pose => ({ ...NEUTRAL, ...p });
const easeOut = (u: number) => 1 - (1 - u) * (1 - u);

// ---------- ninja poses ----------

const N_STANCE = full({
  y: 36, spine: 0.35, chest: 0.05, head: -0.15, nHip: 0.75, nKnee: -0.95, nAnkle: 0.2,
  fHip: -0.55, fKnee: -0.45, fAnkle: 0.3, nSh: 0.9, nEl: 1.3, nWr: -0.8, fSh: 0.75, fEl: 1.45,
});
// blade raised overhead, pointing back; weight on the back foot
const N_WINDUP = full({
  y: 38, spine: -0.1, chest: -0.05, head: 0.15, nHip: 0.45, nKnee: -0.5, fHip: -0.4,
  fKnee: -0.6, nSh: 2.9, nEl: 0.45, nWr: 0.1, fSh: 2.7, fEl: 0.6,
});
// the cut, at the moment it meets the runner's guard
const N_SLASH = full({
  y: 34, spine: 0.55, chest: 0.05, head: -0.3, nHip: 1.0, nKnee: -0.8, fHip: -0.8, fKnee: -0.2,
  nSh: 1.95, nEl: 0.3, nWr: -0.05, fSh: 1.8, fEl: 0.45,
});
// the cut landed: the blade carries on down past the runner
const N_FOLLOW = full({
  ...N_SLASH, spine: 0.75, head: -0.2, nSh: 0.5, nEl: 0.2, nWr: -0.4, fSh: 0.9, fEl: 0.6,
});
// a deflect knocks the blade up and back and the ninja off balance
const N_REEL = full({
  y: 38, pitch: -0.25, spine: -0.45, chest: -0.1, head: 0.35, nHip: 0.2, nKnee: -0.3,
  fHip: -0.7, fKnee: -0.9, nSh: 3.3, nEl: 0.3, nWr: 0.4, fSh: 1.6, fEl: 1.2,
});
const N_BLOCKED = lerpPose(N_SLASH, N_REEL, 0.55);
// knocked flat on its back
const N_DOWN = full({
  y: 12, pitch: -1.45, spine: -0.1, head: 0.3, nHip: 0.5, nKnee: -0.9, fHip: 0.2, fKnee: -0.4,
  nSh: 2.4, nEl: 0.6, nWr: 0.3, fSh: 2.0, fEl: 0.8,
});

// ---------- brawler poses ----------

// bat resting on the shoulder, fist up, bouncing on its toes
const B_IDLE = full({
  y: 39, spine: 0.15, head: -0.05, nHip: 0.4, nKnee: -0.6, fHip: -0.3, fKnee: -0.45, nSh: 2.4,
  nEl: 1.2, nWr: -0.3, fSh: 0.6, fEl: 1.7,
});
// bat cocked high and back, both hands
const B_WINDUP = full({
  y: 38, spine: -0.05, head: 0.05, twist: -0.4, nHip: 0.55, nKnee: -0.7, fHip: -0.45,
  fKnee: -0.5, nSh: 2.9, nEl: 0.35, nWr: -0.2, fSh: 2.5, fEl: 0.9,
});
// the swing, level, at the runner
const B_SWING = full({
  y: 36, spine: 0.4, head: -0.2, twist: 0.5, nHip: 0.9, nKnee: -0.8, fHip: -0.7, fKnee: -0.3,
  nSh: 1.35, nEl: 0.1, nWr: -0.2, fSh: 1.1, fEl: 0.5,
});
const B_THROUGH = full({
  ...B_SWING, twist: 0.8, spine: 0.55, nSh: 0.6, nEl: 0.3, fSh: 0.4,
});
const B_FALLEN = { pitch: -1.4, spine: -0.2, head: 0.4, nHip: 0.3, nKnee: -0.4, fHip: -0.2, fKnee: -0.6, nSh: 2.6, nEl: 0.3, fSh: 2.4, fEl: 0.4 };

/** Where an enemy is and how it stands at a moment (world space, besides the pose). */
type State = {
  pose: Pose;
  x: number;
  z: number;
  lift?: number;
  visible: boolean;
  grounded?: boolean;
};

/** What a behaviour can do besides return a state: fire effects, once per key. */
type BehaveCtx = { fx: FxCtx; once(key: string, fire: () => void): void };
/** An enemy's choreography: where it is and how it stands, from the clock and its word. */
type Behaviour = (t: number, slot: Slot, run: SlotRun, ctx: BehaveCtx) => State;

/** Something attached to an enemy that moves on its own, e.g. a headband's tails. */
type Trail = { scarf: Scarf; at: [number, number, number] };

type EnemyDef = {
  look: RigLook;
  weapon(pal: Palette): Object3D;
  trails?(pal: Palette): Trail[];
  behave: Behaviour;
};

const ninja: Behaviour = (t, P, run, { fx, once }) => {
  const x0 = P.x + NINJA_REACH;
  const bob = Math.sin(t * 5) * 1.2;

  // waiting in a stance off the running line, then the wind-up while the word is up
  if (t < P.t2) {
    const u = smoothstep((t - (P.t1 - 0.15)) / 0.4);
    const pose = lerpPose(N_STANCE, N_WINDUP, u);
    pose.y += bob * (1 - u);
    if (t >= P.t1)
      once("glint", () =>
        fx.effects.flash("glint", x0 - 18, P.elev + 128, 46, 46, 0.5, 0.3),
      );
    // a tremble at the top of the wind-up, waiting for the moment
    if (u >= 1) pose.nSh += Math.sin(t * 90) * 0.02;
    return { pose, x: x0, z: ENEMY_Z, visible: true };
  }

  // stepping in with the cut as the runner arrives
  if (t < P.hitT) {
    const u = (t - P.t2) / (P.hitT - P.t2);
    return {
      pose: lerpPose(N_WINDUP, N_SLASH, smoothstep(u)),
      x: x0 - STEP * easeOut(u),
      z: lerp(ENEMY_Z, LUNGE_Z, smoothstep(u)),
      visible: true,
    };
  }

  const since = t - P.hitT;
  const back = lerp(LUNGE_Z, ENEMY_Z, smoothstep(since / 0.5));
  if (run.state === "missed") {
    // the cut landed: it follows through, then settles back on guard where it stands
    const pose =
      since < 0.25
        ? lerpPose(N_SLASH, N_FOLLOW, smoothstep(since / 0.12))
        : lerpPose(N_FOLLOW, N_STANCE, smoothstep((since - 0.25) / 0.45));
    return { pose, x: x0 - STEP, z: back, visible: true };
  }
  if (run.parry === "deflect") {
    // knocked off its feet: reels, then goes down flat on its back and stays there
    const pushed = x0 - STEP + 46 * easeOut(clamp(since / 0.35, 0, 1));
    if (since < 0.3)
      return {
        pose: lerpPose(N_SLASH, N_REEL, smoothstep(since / 0.12)),
        x: pushed,
        z: back,
        visible: true,
      };
    const fall = smoothstep((since - 0.3) / 0.3);
    const pose = lerpPose(N_REEL, N_DOWN, fall);
    if (fall >= 1)
      once("down", () => fx.effects.dust(pushed - 30, P.elev, 6, 1));
    return {
      pose,
      x: pushed + 14 * fall,
      z: back,
      visible: true,
      grounded: false,
    };
  }
  // blocked: it reels a step, shakes it off and comes back to guard
  const pose =
    since < 0.35
      ? lerpPose(N_SLASH, N_BLOCKED, smoothstep(since / 0.12))
      : lerpPose(N_BLOCKED, N_STANCE, smoothstep((since - 0.35) / 0.5));
  if (since > 0.35 && since < 1.1)
    pose.head +=
      0.2 * Math.sin((since - 0.35) * 16) * (1 - (since - 0.35) / 0.75);
  return {
    pose,
    x: x0 - STEP + 26 * easeOut(clamp(since / 0.3, 0, 1)),
    z: back,
    visible: true,
  };
};

const brawler: Behaviour = (t, S, run, { fx, once }) => {
  const x1 = S.x + STRIKE_REACH;
  const bounce = Math.abs(Math.sin(t * 6)) * 2.5;

  // bouncing on its toes, then cocking the bat while the word is up
  if (t < S.hitT - 0.1 || (run.state !== "done" && run.state !== "missed")) {
    const u = smoothstep((t - (S.t1 - 0.1)) / 0.4);
    const pose = lerpPose(B_IDLE, B_WINDUP, u);
    pose.y += bounce * (1 - u);
    return { pose, x: x1, z: ENEMY_Z + 8, visible: true };
  }

  const since = t - S.hitT;
  if (run.state === "done") {
    // already cut: a beat of stillness, then it drops and vanishes in ink
    const fall = smoothstep((since - 0.14) / 0.3);
    const pose = lerpPose(B_WINDUP, { ...B_WINDUP, ...B_FALLEN }, fall);
    pose.y = lerp(B_WINDUP.y, 16, fall);
    if (since > 0.72) {
      once("gone", () => {
        fx.effects.ink(x1 - 20, S.elev + 14, 12, 2);
        fx.effects.smoke(x1 - 20, S.elev);
      });
      return { pose, x: x1, z: ENEMY_Z + 8, visible: false };
    }
    return { pose, x: x1, z: ENEMY_Z + 8, visible: true, grounded: false };
  }

  // missed: it steps in and swings, the runner gets knocked back, it's still standing
  const swing = smoothstep((since + 0.1) / 0.12);
  const through = smoothstep((since - 0.04) / 0.16);
  const settle = smoothstep((since - 0.45) / 0.5);
  let pose = lerpPose(lerpPose(B_WINDUP, B_SWING, swing), B_THROUGH, through);
  pose = lerpPose(pose, B_IDLE, settle);
  pose.y += bounce * settle;
  const lunge = swing * (1 - settle);
  return {
    pose,
    x: x1 - 18 * lunge,
    z: lerp(ENEMY_Z + 8, LUNGE_Z, lunge),
    visible: true,
  };
};

/** One entry per enemy: how it's dressed and armed, and how it fights. */
export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  ninja: {
    look: "ninja",
    weapon: makeKatana,
    // headband tails
    trails: (pal) => [
      { scarf: new Scarf(7, 6, pal.enemies.ninja.scarf, pal.ink), at: [HEAD_POINTS.knot.x, HEAD_POINTS.knot.y, 1.5] },
      { scarf: new Scarf(6, 5.5, pal.enemies.ninja.scarf, pal.ink, 2.1), at: [HEAD_POINTS.knot.x, HEAD_POINTS.knot.y, -1.5] },
    ],
    behave: ninja,
  },
  brawler: { look: "brawler", weapon: makeBat, behave: brawler },
};

export class Enemy {
  readonly group = new Group();
  private rig: Rig;
  private def: EnemyDef;
  private trails: Trail[];
  private anchor = new Vector3();
  private fired = new Set<string>();
  private ctx: BehaveCtx;

  constructor(
    pal: Palette,
    private readonly slot: Slot,
  ) {
    const kind = slot.obstacle as EnemyKind;
    this.def = ENEMIES[kind];
    this.rig = new Rig(pal, { outfit: pal.enemies[kind], look: this.def.look, facing: -1 });
    this.rig.hold(this.def.weapon(pal));
    this.group.add(this.rig.root);
    this.trails = this.def.trails?.(pal) ?? [];
    for (const t of this.trails) this.group.add(t.scarf.group);
    this.ctx = { fx: undefined!, once: (key, fire) => this.once(key, fire) };
  }

  reset() {
    this.fired.clear();
    this.group.visible = true;
  }

  update(session: Session, fx: FxCtx, gameDt: number) {
    this.ctx.fx = fx;
    const st = this.def.behave(session.gameT, this.slot, session.runs[this.slot.index], this.ctx);
    this.group.visible = st.visible;
    if (!st.visible) return;
    // keep the feet on the ground unless it's in the air or lying down
    const feet = st.lift || st.grounded === false ? 0 : lowestSole(st.pose);
    const y = this.slot.elev + st.pose.y - Math.min(feet, 6) + (st.lift ?? 0);
    this.rig.apply(st.pose, st.x, y, st.z);
    for (const { scarf, at } of this.trails) scarf.update(this.rig.headPoint(this.anchor, ...at), gameDt);
  }

  /** Once per key: fire a one-shot effect. */
  private once(key: string, fire: () => void) {
    if (this.fired.has(key)) return;
    this.fired.add(key);
    fire();
  }
}
