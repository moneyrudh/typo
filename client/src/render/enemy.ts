import { Group, Vector3 } from "three";
import { clamp, lerp, smoothstep } from "../engine/math";
import type { Session } from "../game/session";
import type { DailyMap, Encounter, Slot } from "../game/types";
import { makeKatana } from "./character/katana";
import { lerpPose, lowestSole, NEUTRAL, type Pose } from "./character/pose";
import { Rig } from "./character/rig";
import { Scarf } from "./character/scarf";
import type { FxCtx } from "./moveFx";
import type { Palette } from "./palette";

// A rooftop ninja: one enemy per encounter, played out entirely from the clock and how the
// two words went, like the runner. It waits in a stance, winds up while the parry word is
// up, slashes as the runner arrives (t2 → contact), reels from a deflect or block (or
// follows through on a hit), backflips away and lands open for the strike. Struck, it
// freezes, drops and vanishes in ink; missed, it kicks the runner and leaves in smoke.
//
// Poses are in the ninja's own frame (forward = towards the runner, -x in the world).

/** The ninja's pelvis is this far ahead of the parry contact point while it waits. */
export const NINJA_REACH = 122;
/** …and this far ahead of the strike contact point when it lands open. */
export const OPEN_REACH = 72;
const STEP = 30; // lunge forward into the slash
const FLIP_H = 70; // backflip height

const STANCE: Partial<Pose> = {
  y: 36, spine: 0.35, chest: 0.05, head: -0.15,
  nHip: 0.75, nKnee: -0.95, nAnkle: 0.2, fHip: -0.55, fKnee: -0.45, fAnkle: 0.3,
  nSh: 0.9, nEl: 1.3, nWr: -0.8, fSh: 0.75, fEl: 1.45,
};
// blade raised overhead, pointing back; weight on the back foot
const WINDUP: Partial<Pose> = {
  y: 38, spine: -0.1, chest: -0.05, head: 0.15,
  nHip: 0.45, nKnee: -0.5, fHip: -0.4, fKnee: -0.6,
  nSh: 2.9, nEl: 0.45, nWr: 0.1, fSh: 2.7, fEl: 0.6,
};
// the cut, at the moment it meets the runner's guard
const SLASH: Partial<Pose> = {
  y: 34, spine: 0.55, chest: 0.05, head: -0.3,
  nHip: 1.0, nKnee: -0.8, fHip: -0.8, fKnee: -0.2,
  nSh: 1.95, nEl: 0.3, nWr: -0.05, fSh: 1.8, fEl: 0.45,
};
// a hit: the blade carries on down past the runner
const FOLLOW: Partial<Pose> = {
  spine: 0.75, head: -0.2, nSh: 0.5, nEl: 0.2, nWr: -0.4, fSh: 0.9, fEl: 0.6,
};
// a deflect knocks the blade up and back and the ninja off balance
const REEL: Partial<Pose> = {
  y: 38, pitch: -0.25, spine: -0.45, chest: -0.1, head: 0.35,
  nHip: 0.2, nKnee: -0.3, fHip: -0.7, fKnee: -0.9,
  nSh: 3.3, nEl: 0.3, nWr: 0.4, fSh: 1.6, fEl: 1.2,
};
const TUCK: Partial<Pose> = {
  spine: 0.8, head: -0.4, nHip: 2.2, nKnee: -2.4, fHip: 2.0, fKnee: -2.3,
  nSh: 1.5, nEl: 1.4, nWr: -0.8, fSh: 1.3, fEl: 1.5,
};
const LAND: Partial<Pose> = {
  y: 28, spine: 0.6, head: -0.2, nHip: 1.2, nKnee: -1.6, fHip: 0.4, fKnee: -1.8,
  nSh: 0.2, nEl: 0.6, nWr: -0.3, fSh: -0.6, fEl: 0.6,
};
// guard broken: blade hanging, chest open, a little dazed
const OPEN: Partial<Pose> = {
  y: 39, spine: 0.05, chest: -0.1, head: 0.25,
  nHip: 0.35, nKnee: -0.5, fHip: -0.3, fKnee: -0.4,
  nSh: -0.25, nEl: 0.3, nWr: 0.1, fSh: 0.5, fEl: 0.9,
};
// falls back, away from the runner (so it stays in frame)
const FALLEN: Partial<Pose> = {
  pitch: -1.4, spine: -0.2, head: 0.4, nHip: 0.3, nKnee: -0.4, fHip: -0.2, fKnee: -0.6,
  nSh: 2.6, nEl: 0.3, fSh: 2.4, fEl: 0.4,
};
const KICK: Partial<Pose> = {
  spine: -0.25, head: 0.1, nHip: 1.7, nKnee: -0.15, nAnkle: -0.3, fHip: -0.2, fKnee: -0.3,
  nSh: 0.6, nEl: 0.6, fSh: 1.2, fEl: 1.0,
};

const full = (p: Partial<Pose>): Pose => ({ ...NEUTRAL, ...p });
const P_STANCE = full(STANCE);
const P_WINDUP = full(WINDUP);
const P_SLASH = full(SLASH);
const P_FOLLOW = full({ ...SLASH, ...FOLLOW });
const P_REEL = full(REEL);
const P_BLOCKED = lerpPose(P_SLASH, P_REEL, 0.55);
const P_TUCK = full(TUCK);
const P_LAND = full(LAND);
const P_OPEN = full(OPEN);

const easeOut = (u: number) => 1 - (1 - u) * (1 - u);

type State = { pose: Pose; fwd: number; x?: number; lift: number; visible: boolean };

export class Enemy {
  readonly group = new Group();
  private rig: Rig;
  private tails: [Scarf, number][];
  private anchor = new Vector3();
  private fired = new Set<string>();
  private readonly P: Slot;
  private readonly S: Slot;

  constructor(pal: Palette, enc: Encounter, map: DailyMap) {
    this.P = map.slots[enc.parry];
    this.S = map.slots[enc.strike];
    this.rig = new Rig(pal, { outfit: pal.enemy, look: "ninja", facing: -1 });
    this.rig.hold(makeKatana(pal));
    this.group.add(this.rig.root);
    this.tails = [
      [new Scarf(7, 6, pal.enemy.scarf, pal.ink), 1],
      [new Scarf(6, 5.5, pal.enemy.scarf, pal.ink, 2.1), -1],
    ];
    for (const [t] of this.tails) this.group.add(t.group);
  }

  reset() {
    this.fired.clear();
    this.group.visible = true;
  }

  update(session: Session, fx: FxCtx, gameDt: number) {
    const t = session.gameT;
    const { P } = this;
    const st = this.state(session, t, fx);
    this.group.visible = st.visible;
    if (!st.visible) return;

    const x0 = P.x + NINJA_REACH;
    const x = st.x ?? x0 - st.fwd;
    // keep the feet on the roof unless it's in the air
    const feet = st.lift > 0 ? 0 : lowestSole(st.pose);
    const y = P.elev + st.pose.y - Math.min(feet, 6) + st.lift;
    this.rig.apply(st.pose, x, y);
    for (const [tail, side] of this.tails) tail.update(this.rig.knotAnchor(this.anchor, side), gameDt);
  }

  /** Once per key: fire a one-shot effect. */
  private once(key: string, fire: () => void) {
    if (this.fired.has(key)) return;
    this.fired.add(key);
    fire();
  }

  private state(session: Session, t: number, fx: FxCtx): State {
    const { P, S } = this;
    const rp = session.runs[P.index];
    const rs = session.runs[S.index];
    const x0 = P.x + NINJA_REACH;
    const x1 = S.x + OPEN_REACH;
    const bob = Math.sin(t * 5) * 1.2;

    // waiting in a stance, then the wind-up while the word is up
    if (t < P.t2) {
      const u = smoothstep((t - (P.t1 - 0.15)) / 0.4);
      const pose = lerpPose(P_STANCE, P_WINDUP, u);
      pose.y += bob * (1 - u);
      if (t >= P.t1) {
        this.once("glint", () => {
          fx.effects.flash("glint", x0 - 18, P.elev + 128, 46, 46, 0.5, 0.3);
        });
      }
      // a tremble at the top of the wind-up, waiting for the moment
      if (u >= 1) pose.nSh += Math.sin(t * 90) * 0.02;
      return { pose, fwd: 0, lift: 0, visible: true };
    }

    // the cut comes down as the runner arrives
    if (t < P.hitT) {
      const u = (t - P.t2) / (P.hitT - P.t2);
      return { pose: lerpPose(P_WINDUP, P_SLASH, smoothstep(u)), fwd: STEP * easeOut(u), lift: 0, visible: true };
    }

    // reaction, then away to where the strike happens: knocked off balance by a deflect or a
    // block, it backflips and lands open; if its cut landed (a missed parry) it isn't hurt at
    // all, it just hops back, calm, and waits on guard
    const flip0 = P.hitT + 0.26;
    const flip1 = S.t1 - 0.12;
    const hit = rp.state === "missed";
    const push = hit ? 0 : rp.parry === "deflect" ? 60 : 34;
    const reacted = hit ? P_FOLLOW : rp.parry === "deflect" ? P_REEL : P_BLOCKED;
    if (t < flip0) {
      const u = (t - P.hitT) / (flip0 - P.hitT);
      const pose = lerpPose(P_SLASH, reacted, smoothstep(u / 0.4));
      return { pose, fwd: STEP - push * easeOut(clamp(u / 0.6, 0, 1)), lift: 0, visible: true };
    }
    if (t < flip1 && hit) {
      // two quick, low hops backwards, staying upright with the blade ready
      const u = (t - flip0) / (flip1 - flip0);
      const h = (u * 2) % 1;
      const pose = lerpPose(P_FOLLOW, P_STANCE, smoothstep(u / 0.2));
      const crouch = 1 - Math.sin(Math.PI * h);
      pose.nKnee -= 0.5 * crouch;
      pose.fKnee -= 0.5 * crouch;
      const lift = 26 * 4 * h * (1 - h);
      return { pose, fwd: 0, x: lerp(x0 - STEP, x1, 1 - (1 - u) ** 2.4), lift, visible: true };
    }
    if (t < flip1) {
      const u = (t - flip0) / (flip1 - flip0);
      const from = x0 - (STEP - push);
      const pose =
        u < 0.5 ? lerpPose(reacted, P_TUCK, smoothstep(u / 0.25)) : lerpPose(P_TUCK, P_LAND, smoothstep((u - 0.6) / 0.4));
      // rotate backwards (away from the runner) through a full turn
      pose.pitch = -Math.PI * 2 * smoothstep(clamp((u - 0.08) / 0.8, 0, 1));
      const lift = FLIP_H * 4 * u * (1 - u);
      // launches fast, so it stays ahead of the runner, and floats into the landing
      return { pose, fwd: 0, x: lerp(from, x1, 1 - (1 - u) ** 2.4), lift, visible: true };
    }

    // open for the strike (or, unhurt, on guard)
    const settle = smoothstep((t - flip1) / 0.3);
    const guard = hit ? P_STANCE : P_OPEN;
    const open = hit ? { ...P_STANCE } : lerpPose(P_LAND, P_OPEN, settle);
    if (t < S.hitT || (rs.state !== "done" && rs.state !== "missed")) {
      open.spine += Math.sin(t * 4) * 0.05 * settle;
      open.head += Math.sin(t * 3 + 1) * 0.08 * settle;
      return { pose: open, fwd: 0, x: x1, lift: 0, visible: true };
    }

    if (rs.state === "done") {
      // already cut: a beat of stillness, then it drops and vanishes in ink
      const since = t - S.hitT;
      const fall = smoothstep((since - 0.14) / 0.3);
      const pose = lerpPose(guard, { ...guard, ...FALLEN }, fall);
      pose.y = lerp(guard.y, 16, fall);
      if (since > 0.72) {
        this.once("gone", () => {
          fx.effects.ink(x1 - 20, S.elev + 14, 12, 2);
          fx.effects.smoke(x1 - 20, S.elev);
        });
        return { pose, fwd: 0, x: x1, lift: 0, visible: false };
      }
      return { pose, fwd: 0, x: x1, lift: 0, visible: true };
    }

    // missed strike: the ninja kicks the runner away, then a smoke bomb
    const since = t - S.hitT;
    const kick = smoothstep((since + 0.1) / 0.12) * (1 - smoothstep((since - 0.12) / 0.15));
    if (since > 0.28) {
      this.once("smoke", () => {
        fx.effects.smoke(x1, S.elev);
        fx.effects.text(x1, S.elev + 120, "POOF!");
      });
      return { pose: guard, fwd: 0, x: x1, lift: 0, visible: false };
    }
    return { pose: lerpPose(guard, { ...guard, ...KICK }, kick), fwd: 0, x: x1 - 16 * kick, lift: 0, visible: true };
  }
}
