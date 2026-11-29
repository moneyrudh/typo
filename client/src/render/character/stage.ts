import { ballistic, smoothstep } from "../../engine/math";
import { lerpPose, NEUTRAL, sample, track, type Pose } from "./pose";

// Poses for the world-as-UI moments around a run: sitting on the logo or the scoreboard
// (with idle fidgets), standing up to wind up, hopping down to start, catching breath at the
// finish and hopping up onto the scoreboard. When sitting the body is turned to face the
// camera (see SEAT_YAW), so "forward" is towards the viewer and the legs dangle over the
// front of whatever the runner sits on.

/** Yaw that turns the runner (mostly) to face the camera, for sitting. */
export const SEAT_YAW = -1.2;
/** Pelvis height above the surface the runner sits on. */
export const SIT_Y = 8;

const SIT: Pose = {
  ...NEUTRAL,
  y: SIT_Y, spine: 0.05, chest: -0.02, head: -0.05,
  nHip: 1.5, nKnee: -1.45, nAnkle: 0.2, fHip: 1.42, fKnee: -1.35, fAnkle: 0.2,
  // hands planted on the top beside the hips
  nSh: -0.5, nEl: 0.25, fSh: -0.45, fEl: 0.25,
};
const STRETCH: Partial<Pose> = { spine: -0.12, head: 0.2, nSh: 3.0, nEl: 0.35, fSh: 2.9, fEl: 0.35 };
const LEAN_BACK: Partial<Pose> = { spine: -0.3, head: 0.1, nSh: -0.95, nEl: 0, fSh: -0.9, fEl: 0 };

/** Ready on the seat: crouched, arms swung back, about to jump. */
export const CROUCH: Pose = {
  ...NEUTRAL,
  y: 33, spine: 0.65, head: -0.35,
  nHip: 1.1, nKnee: -1.7, nAnkle: 0.5, fHip: 0.9, fKnee: -1.7, fAnkle: 0.5,
  nSh: -0.9, nEl: 0.5, fSh: -0.8, fEl: 0.5,
};

const HANDS_ON_KNEES: Pose = {
  ...NEUTRAL,
  y: 37, spine: 1.05, chest: 0.1, head: -0.45,
  nHip: 0.55, nKnee: -0.7, fHip: 0.35, fKnee: -0.6,
  nSh: 0.75, nEl: 0.25, fSh: 0.65, fEl: 0.3,
};

/** A window in a repeating cycle: 0 outside [at, at + len], easing in and out. */
const bump = (t: number, at: number, len: number) =>
  smoothstep((t - at) / 0.4) * (1 - smoothstep((t - (at + len - 0.4)) / 0.4));

/** Sitting, with fidgets over real time `t`: swinging legs, looking around, a stretch now and then. */
export function sitPose(t: number): Pose {
  const p = { ...SIT };
  p.nKnee += 0.28 * Math.sin(t * 2.3);
  p.fKnee += 0.28 * Math.sin(t * 2.3 + 2.4);
  p.twist = 0.3 * Math.sin(t * 0.5);
  p.head += 0.08 * Math.sin(t * 0.9);
  const stretch = bump(t % 9, 4.5, 1.6);
  const lean = bump((t + 3) % 13, 1.5, 3);
  let out = lerpPose(p, { ...p, ...STRETCH }, stretch);
  out = lerpPose(out, { ...out, ...LEAN_BACK }, lean * (1 - stretch));
  return out;
}

/** Out of breath at the finish: hands on knees, chest heaving. */
export function breathePose(t: number): Pose {
  const p = { ...HANDS_ON_KNEES };
  p.spine += 0.05 * Math.sin(t * 7);
  p.y += 0.8 * Math.sin(t * 7);
  p.head += 0.04 * Math.sin(t * 7 + 1);
  return p;
}

// Hop down off a seat (the logo, the scoreboard) into the run: arms up on take-off, legs
// reach for the ground, absorb, stride on. Heights in hopDownY().
const HOP_DOWN = track([
  [0, CROUCH],
  [0.15, { y: 44, spine: 0.2, head: -0.15, nHip: -0.2, nKnee: -0.2, nAnkle: -0.5, fHip: 0.9, fKnee: -1.2, fAnkle: 0.2, nSh: 2.4, nEl: 0.4, fSh: 2.2, fEl: 0.5 }],
  [0.45, { spine: 0.3, nHip: 0.9, nKnee: -1.1, nAnkle: 0, fHip: 0.4, fKnee: -1.4, nSh: 1.6, fSh: 1.2 }],
  [0.72, { nHip: 0.7, nKnee: -0.4, fHip: 0.2, fKnee: -0.6, nSh: 1.0, fSh: 0.6 }],
  [0.84, { y: 32, spine: 0.7, head: -0.3, nHip: 1.2, nKnee: -1.8, fHip: 1.0, fKnee: -1.9, nSh: 0.6, nEl: 1.0, fSh: 0.3, fEl: 1.0 }],
  [1, { y: 41, spine: 0.35, head: -0.2, nHip: -0.1, nKnee: -0.8, fHip: 0.6, fKnee: -1.2, nSh: 0.3, nEl: 1.3, fSh: -0.3, fEl: 1.3 }],
]);
export const hopDownPose = (f: number) => sample(HOP_DOWN, f);

/** Pelvis height over a hop down from a seat `seatY` up, at fraction f (ground = 0). */
export function hopDownY(f: number, seatY: number, pose: Pose): number {
  if (f < 0.15) return seatY + pose.y;
  if (f < 0.84) return seatY + 44 + ballistic((f - 0.15) / 0.69, 32 - (seatY + 44), 26);
  return pose.y;
}

// Hop up onto the scoreboard from standing in front of it: crouch, spring up, tuck the knees
// over the edge and land sitting. Heights in hopUpY().
const HOP_UP = track([
  [0, HANDS_ON_KNEES],
  [0.25, CROUCH],
  [0.32, { y: 44, spine: 0.2, head: -0.2, nHip: -0.2, nKnee: -0.2, nAnkle: -0.5, fHip: 0.2, fKnee: -0.3, fAnkle: -0.4, nSh: 2.6, nEl: 0.3, fSh: 2.5, fEl: 0.4 }],
  [0.6, { spine: 0.4, head: -0.1, nHip: 1.6, nKnee: -2.2, nAnkle: 0.2, fHip: 1.5, fKnee: -2.2, fAnkle: 0.2, nSh: 1.2, nEl: 0.6, fSh: 1.0, fEl: 0.7 }],
  [0.86, SIT],
  [1, SIT],
]);
export const hopUpPose = (f: number) => sample(HOP_UP, f);

/** Pelvis height over the hop up onto a seat `seatY` up, at fraction f (ground = 0). */
export function hopUpY(f: number, seatY: number, pose: Pose): number {
  if (f < 0.32) return pose.y;
  const top = seatY + SIT_Y;
  if (f < 0.86) return 44 + ballistic((f - 0.32) / 0.54, top - 44, top - 44 + 24);
  return top;
}
