import { RUN_SPEED } from "../../config";
import { ballistic, clamp, lerp, smoothstep } from "../../engine/math";
import { ACTIONS, OBSTACLES, PLATFORM_H, type ObstacleSpec } from "../../game/actions";
import type { Motion } from "../../game/motion";
import type { Action, Slot } from "../../game/types";
import { STRIKE_REACH } from "../enemy";
import { applyIK, lerpPose, NEUTRAL, sample, track, type IKSet, type Pose, type Track } from "./pose";

// Pose library: run cycle, one keyframed track per action and per crash, plus the
// contact targets (hands on rails and ledges, feet on walls) that IK pins in place.
// MOVE_ANIMS at the bottom ties each move to its tracks and shaping.

const TAU = Math.PI * 2;
const LAG_DECAY = 0.45; // seconds for the runner to catch back up after a stall

// ---------- run cycle ----------

// Near leg over one stride cycle: [phase, hip, knee, ankle]. Far leg is half a cycle later.
const LEG_CYCLE = track(
  (
    [
      [0.0, 0.5, -0.2, 0.15], // contact, heel ahead
      [0.12, 0.15, -0.55, 0.05], // down / compress
      [0.25, -0.35, -0.25, -0.35], // push
      [0.36, -0.65, -0.55, -0.6], // toe off
      [0.5, -0.4, -1.45, -0.2], // recovery, heel kicks up
      [0.62, 0.25, -2.05, 0.1], // passing
      [0.76, 0.95, -1.45, 0.2], // knee drive
      [0.88, 0.9, -0.55, 0.25], // reach
      [1.0, 0.5, -0.2, 0.15],
    ] as const
  ).map(([t, hip, knee, ankle]) => [t, { nHip: hip, nKnee: knee, nAnkle: ankle }]),
);

function legAt(phase: number) {
  const ph = ((phase % 1) + 1) % 1;
  const p = sample(LEG_CYCLE, ph);
  return { hip: p.nHip, knee: p.nKnee, ankle: p.nAnkle };
}

export function runPose(phase: number, ready: number): Pose {
  const n = legAt(phase);
  const f = legAt(phase + 0.5);
  const armN = 0.1 - 0.7 * Math.cos(TAU * (phase - 0.8));
  const armF = 0.1 - 0.7 * Math.cos(TAU * (phase - 0.3));
  const bob = 3.2 * Math.cos(2 * TAU * (phase - 0.36));
  return {
    ...NEUTRAL,
    x: 0,
    y: 41 + bob - 6 * ready,
    spine: 0.28 + 0.03 * Math.cos(2 * TAU * phase) + 0.3 * ready,
    chest: -0.05,
    head: -0.2 - 0.15 * ready,
    twist: 0.22 * Math.cos(TAU * (phase - 0.8)),
    nHip: n.hip,
    nKnee: n.knee - 0.4 * ready,
    nAnkle: n.ankle,
    fHip: f.hip,
    fKnee: f.knee - 0.4 * ready,
    fAnkle: f.ankle,
    nSh: lerp(armN, -0.9, ready),
    nEl: lerp(1.55 + 0.35 * Math.cos(TAU * (phase - 0.3)), 0.8, ready),
    fSh: lerp(armF, -0.8, ready),
    fEl: lerp(1.55 + 0.35 * Math.cos(TAU * (phase - 0.8)), 0.8, ready),
  };
}

// ---------- action tracks ----------

const JUMP = track([
  [0, { y: 43, spine: 0.2, nHip: -0.5, nKnee: -0.15, nAnkle: -0.6, fHip: 1.2, fKnee: -1.6, fAnkle: 0.2, nSh: 1.9, nEl: 0.8, fSh: -0.7, fEl: 1.3 }],
  [0.2, { spine: 0.35, nHip: 0.2, nKnee: -1.6, nAnkle: 0, fHip: 1.35, fKnee: -1.5, nSh: 1.4, nEl: 0.6, fSh: 0.6, fEl: 1.0 }],
  [0.45, { spine: 0.5, chest: 0.1, nHip: 1.15, nKnee: -2.2, fHip: 1.25, fKnee: -2.0, nSh: 1.2, fSh: 1.0, head: -0.3 }],
  [0.7, { spine: 0.25, chest: 0, fHip: 0.75, fKnee: -0.35, fAnkle: 0.25, nHip: 0.5, nKnee: -1.6, nSh: 0.5, nEl: 1.2, fSh: 1.4, fEl: 0.9, head: -0.2 }],
  [0.86, { spine: 0.38, fHip: 0.45, fKnee: -0.7, fAnkle: 0.1, nHip: -0.1, nKnee: -1.3, nSh: -0.3, fSh: 0.9 }],
  [1, { spine: 0.3, fHip: 0.3, fKnee: -0.5, nHip: -0.2, nKnee: -1.0, nSh: -0.2, fSh: 0.5 }],
]);

const SLIDE = track([
  [0, { y: 42, spine: 0.25 }],
  [0.12, { y: 30, spine: -0.3, chest: 0.15, head: 0.1, nHip: 0.95, nKnee: -0.5, fHip: -0.1, fKnee: -1.6, nSh: 0.9, nEl: 0.8, fSh: -0.6, fEl: 0.5 }],
  [0.25, { y: 14, spine: -0.95, chest: 0.3, head: 0.3, nHip: 1.45, nKnee: -0.08, nAnkle: 0.35, fHip: 0.6, fKnee: -2.45, fAnkle: -0.3, nSh: 1.7, nEl: 0.6, fSh: -1.3, fEl: 0.2, roll: 0.12, x: -4 }],
  [0.7, { y: 11, x: -16 }],
  [0.84, { y: 30, x: -12, spine: 0.4, chest: 0, head: -0.1, nHip: 0.6, nKnee: -1.2, nAnkle: 0, fHip: 0.2, fKnee: -1.9, fAnkle: 0, nSh: -0.3, nEl: 1.2, fSh: 0.5, fEl: 1.0, roll: 0 }],
  [1, { y: 42, x: -6, spine: 0.3, nHip: -0.1, nKnee: -0.6, fHip: 0.7, fKnee: -1.2 }],
]);

// Kong vault: dive forward, both hands on the rail, tuck the legs through, land running.
const VAULT = track([
  [0, { y: 43, spine: 0.3 }],
  [0.15, { y: 52, spine: 0.7, nHip: -0.5, nKnee: -0.2, fHip: -0.3, fKnee: -0.6, nSh: 1.6, fSh: 1.5, nEl: 0.3, fEl: 0.3, head: -0.4 }],
  [0.32, { y: 63, spine: 1.2, chest: 0.1, nHip: -0.2, nKnee: -1.4, fHip: 0, fKnee: -1.6, nSh: 0.7, fSh: 0.7, head: -0.6 }],
  [0.45, { y: 73, spine: 1.25, nHip: 1.3, nKnee: -2.0, fHip: 1.4, fKnee: -2.1, head: -0.7 }],
  [0.58, { y: 66, spine: 0.7, chest: 0, nHip: 1.1, nKnee: -0.8, fHip: 1.0, fKnee: -1.2, nSh: -0.4, fSh: -0.3, nEl: 0.6, fEl: 0.6, head: -0.4 }],
  [0.78, { y: 41, spine: 0.45, nHip: 0.5, nKnee: -0.6, fHip: -0.1, fKnee: -1.4, nSh: 0.8, fSh: -0.5, nEl: 1.3, fEl: 1.2, head: -0.2 }],
  [1, { y: 42, spine: 0.3, nHip: 0.2, nKnee: -0.8, fHip: -0.3, fKnee: -1.0, nSh: 0.2, fSh: -0.2 }],
]);

// Climb: plant a foot on the wall, catch the ledge, pull, mantle, stand. `x` is relative to
// the wall face here and converted to runner space in climbPose().
const CLIMB_WALL_SPEED = RUN_SPEED * ACTIONS.climb.duration;
const climbWallRel = (p: number) => CLIMB_WALL_SPEED * (ACTIONS.climb.contact - p);
const CLIMB = track([
  [0, { x: -climbWallRel(0), y: 42, spine: 0.3 }],
  [0.15, { x: -climbWallRel(0.15), y: 43, spine: 0.3 }],
  [0.24, { x: -22, y: 46, spine: 0.2, nHip: 1.2, nKnee: -1.5, fHip: -0.4, fKnee: -0.2, nSh: 2.4, fSh: 2.2, nEl: 0.4, fEl: 0.5, head: -0.3 }],
  [0.34, { x: -20, y: 52, spine: 0.15, nHip: 1.4, nKnee: -1.9, fHip: 0.2, fKnee: -1.0, nSh: 2.8, fSh: 2.6, head: -0.5 }],
  [0.44, { x: -17, y: 50, spine: 0.1, fHip: 1.0, fKnee: -1.6, nSh: 2.6, fSh: 2.5, head: -0.4 }],
  [0.56, { x: -10, y: 74, spine: 0.55, chest: 0.2, nHip: 1.7, nKnee: -2.3, fHip: 0.4, fKnee: -1.4, head: -0.3 }],
  [0.68, { x: 6, y: 96, spine: 1.05, chest: 0.1, nHip: 1.4, nKnee: -2.4, fHip: -0.2, fKnee: -1.2, head: -0.2 }],
  [0.82, { x: 26, y: 122, spine: 0.45, chest: 0, nHip: 0.2, nKnee: -0.6, fHip: 1.0, fKnee: -1.6, nSh: 0.6, fSh: -0.4, nEl: 1.3, fEl: 1.3, head: -0.1 }],
  [1, { x: 80, y: 126, spine: 0.3, nHip: -0.2, nKnee: -1.0, fHip: 0.6, fKnee: -1.0, nSh: -0.3, fSh: 0.4, head: -0.2 }],
]);

// Drop: step off, arms up, fall, absorb with a deep crouch and a hand down, run on.
const DROP = track([
  [0, { y: 42, spine: 0.3 }],
  [0.1, { y: 44, spine: 0.25, nHip: 0.7, nKnee: -0.3, fHip: -0.4, fKnee: -0.4 }],
  [0.2, { y: 46, spine: 0.15, nHip: 0.9, nKnee: -1.3, fHip: -0.3, fKnee: -1.2, nSh: 1.9, nEl: 0.3, fSh: 1.2, fEl: 0.5, head: 0.1 }],
  [0.38, { spine: 0.1, nHip: 0.7, nKnee: -1.0, fHip: 0.2, fKnee: -1.3, nSh: 2.3, nEl: 0.2, fSh: 1.5, fEl: 0.3, head: 0.2 }],
  [0.52, { spine: 0.3, nHip: 0.45, nKnee: -0.5, fHip: 0.25, fKnee: -0.7, nSh: 1.3, nEl: 0.5, fSh: 0.9, fEl: 0.6, head: 0 }],
  [0.62, { spine: 0.95, chest: 0.1, nHip: 1.25, nKnee: -2.3, fHip: 1.0, fKnee: -2.2, nSh: 0.8, fSh: 0.6, head: -0.5 }],
  [0.8, { spine: 0.5, chest: 0, nHip: 0.6, nKnee: -1.4, fHip: 0.1, fKnee: -0.8, nSh: -0.2, fSh: 0.5, head: -0.2 }],
  [1, { spine: 0.3, nHip: -0.1, nKnee: -0.8, fHip: 0.5, fKnee: -1.2, nSh: 0.2, fSh: -0.3 }],
]);

// Rooftop gap leap, inspired by the long jump: a lowered penultimate step, an upright
// take-off right at the near edge with the free knee driving up (p = 0.24), a "hang" with
// the arms high over the wide gap, a hitch-kick, then the lead leg reaches out, lands,
// absorbs and the runner strides straight on (no sit-down landing: they keep running).
// The flight arc itself is added in shape().
const LEAP = track([
  [0, { y: 42, spine: 0.3 }],
  [0.12, { y: 38, spine: 0.34, nHip: 0.9, nKnee: -0.6, fHip: -0.5, fKnee: -0.9, nSh: -0.6, nEl: 1.2, fSh: 1.0, fEl: 1.0 }],
  [0.24, { y: 46, spine: 0.12, chest: -0.05, head: -0.1, nHip: -0.55, nKnee: -0.05, nAnkle: -0.55, fHip: 1.65, fKnee: -1.8, fAnkle: 0.2, nSh: 2.5, nEl: 0.5, fSh: -0.9, fEl: 0.9 }],
  [0.38, { spine: -0.05, chest: -0.2, head: 0.05, nHip: -0.25, nKnee: -1.1, nAnkle: 0, fHip: 0.1, fKnee: -1.3, nSh: 2.9, nEl: 0.25, fSh: 2.7, fEl: 0.3 }],
  // hitch-kick: legs cycle through the air, arms come down
  [0.54, { spine: 0.25, chest: 0.05, head: -0.15, nHip: 1.2, nKnee: -1.6, fHip: -0.2, fKnee: -0.8, nSh: 0.8, nEl: 0.8, fSh: 2.0, fEl: 0.5 }],
  // reach the lead leg out for the landing
  [0.68, { spine: 0.45, head: -0.2, nHip: 1.3, nKnee: -0.5, nAnkle: 0.2, fHip: 0.3, fKnee: -1.4, nSh: -0.3, nEl: 1.0, fSh: 1.4, fEl: 0.8 }],
  // touch down on the lead foot and absorb, trailing leg already swinging through
  [0.78, { y: 36, spine: 0.6, head: -0.25, nHip: 0.9, nKnee: -0.9, nAnkle: 0.1, fHip: -0.1, fKnee: -1.6, nSh: -0.5, nEl: 1.1, fSh: 1.2, fEl: 0.9 }],
  [0.87, { y: 34, spine: 0.55, nHip: 0.2, nKnee: -0.8, nAnkle: -0.2, fHip: 1.0, fKnee: -1.7, fAnkle: 0.1, nSh: 0.8, nEl: 1.2, fSh: -0.4, fEl: 1.1 }],
  // and straight into the next stride
  [0.95, { y: 40, spine: 0.4, head: -0.2, nHip: -0.4, nKnee: -0.5, nAnkle: -0.3, fHip: 1.0, fKnee: -1.0, nSh: 0.9, fSh: -0.6 }],
  [1, { y: 42, spine: 0.3, chest: 0, head: -0.2, nHip: -0.5, nKnee: -0.4, nAnkle: -0.3, fHip: 0.9, fKnee: -1.2, nSh: 0.8, nEl: 1.3, fSh: -0.5, fEl: 1.3 }],
]);

// Wall run: kick off the edge towards the wall behind the gap, run along it tilted over
// (legs from the run cycle, see shape()), push off and land on the far roof.
const WALLRUN = track([
  [0, { y: 42, spine: 0.3 }],
  [0.14, { y: 40, spine: 0.4, nSh: 1.0, fSh: -0.5 }],
  [0.22, { y: 50, roll: 0.35, spine: 0.3, nHip: -0.5, nKnee: -0.2, fHip: 1.3, fKnee: -1.4, nSh: 1.8, fSh: -0.8, head: -0.3 }],
  [0.3, { y: 64, roll: 0.78, spine: 0.25, nSh: 0.9, fSh: 1.6, nEl: 0.9, fEl: 0.6, head: -0.25 }],
  [0.7, { y: 62, roll: 0.78, spine: 0.3 }],
  [0.8, { y: 58, roll: 0.3, spine: 0.4, nHip: -0.6, nKnee: -0.3, fHip: 1.4, fKnee: -1.2, nSh: 2.4, fSh: 2.0, nEl: 0.4, fEl: 0.4 }],
  [0.89, { y: 30, roll: 0, spine: 0.9, nHip: 1.3, nKnee: -2.0, fHip: 0.9, fKnee: -2.1, nSh: 0.4, fSh: 0.6, head: -0.5 }],
  [1, { y: 42, spine: 0.3, nHip: -0.1, nKnee: -0.8, fHip: 0.5, fKnee: -1.2, nSh: 0.2, fSh: -0.2, head: -0.2 }],
]);

// Front flip over a low obstacle: arms swing back on the last step, then up as the runner
// takes off, tuck (hands on shins) while the body turns a full circle over the obstacle,
// open out to spot the landing, absorb, run on. The rotation and arc are added in shape().
const FLIP = track([
  [0, { y: 42, spine: 0.3 }],
  [0.14, { y: 38, spine: 0.45, head: -0.2, nHip: 0.8, nKnee: -1.0, fHip: -0.4, fKnee: -0.8, nSh: -0.8, nEl: 0.6, fSh: -0.6, fEl: 0.6 }],
  [0.24, { y: 44, spine: 0.1, head: -0.1, nHip: -0.4, nKnee: -0.1, nAnkle: -0.5, fHip: 1.3, fKnee: -1.4, nSh: 2.6, nEl: 0.3, fSh: 2.4, fEl: 0.4 }],
  [0.36, { spine: 0.9, chest: 0.2, head: -0.6, nHip: 2.2, nKnee: -2.4, nAnkle: 0.2, fHip: 2.1, fKnee: -2.4, nSh: 1.4, nEl: 1.6, fSh: 1.3, fEl: 1.6 }],
  [0.6, { spine: 0.95, nHip: 2.3, nKnee: -2.45, fHip: 2.2, fKnee: -2.45 }],
  [0.74, { spine: 0.35, chest: 0, head: -0.25, nHip: 0.9, nKnee: -0.8, nAnkle: 0, fHip: 0.6, fKnee: -1.0, nSh: 1.6, nEl: 0.5, fSh: 1.2, fEl: 0.6 }],
  [0.84, { y: 34, spine: 0.6, head: -0.3, nHip: 1.0, nKnee: -1.6, fHip: 0.8, fKnee: -1.7, nSh: 0.8, nEl: 1.0, fSh: 0.6, fEl: 1.0 }],
  [1, { y: 42, spine: 0.3, head: -0.2, nHip: -0.2, nKnee: -0.8, fHip: 0.6, fKnee: -1.2, nSh: 0.2, nEl: 1.3, fSh: -0.3, fEl: 1.3 }],
]);
/** Turn of a flip (0 → 2π) between `a` and `b`, easing in and out like a real rotation. */
const flipTurn = (p: number, a: number, b: number) => TAU * smoothstep((p - a) / (b - a));

// Front flip off a ledge: a hop off the edge with the arms swinging up, a tucked flip on the
// way down, open out and land in a deep crouch on the level below. Height in shape().
const FLIPOFF = track([
  [0, { y: 42, spine: 0.3 }],
  [0.1, { y: 40, spine: 0.4, nHip: 0.8, nKnee: -0.9, fHip: -0.4, fKnee: -0.7, nSh: -0.7, fSh: -0.5 }],
  [0.18, { spine: 0.1, head: -0.1, nHip: -0.4, nKnee: -0.1, nAnkle: -0.5, fHip: 1.2, fKnee: -1.3, nSh: 2.6, nEl: 0.3, fSh: 2.4, fEl: 0.4 }],
  [0.3, { spine: 0.9, chest: 0.2, head: -0.6, nHip: 2.2, nKnee: -2.4, nAnkle: 0.2, fHip: 2.1, fKnee: -2.4, nSh: 1.4, nEl: 1.6, fSh: 1.3, fEl: 1.6 }],
  [0.46, { spine: 0.95, nHip: 2.3, nKnee: -2.45, fHip: 2.2, fKnee: -2.45 }],
  [0.56, { spine: 0.3, chest: 0, head: -0.2, nHip: 0.7, nKnee: -0.6, nAnkle: 0, fHip: 0.4, fKnee: -0.8, nSh: 2.0, nEl: 0.4, fSh: 1.6, fEl: 0.5 }],
  [0.66, { spine: 0.95, chest: 0.1, head: -0.5, nHip: 1.25, nKnee: -2.3, fHip: 1.0, fKnee: -2.2, nSh: 0.8, nEl: 1.0, fSh: 0.6, fEl: 1.0 }],
  [0.82, { spine: 0.5, chest: 0, head: -0.2, nHip: 0.6, nKnee: -1.4, fHip: 0.1, fKnee: -0.8, nSh: -0.2, fSh: 0.5 }],
  [1, { spine: 0.3, nHip: -0.1, nKnee: -0.8, fHip: 0.5, fKnee: -1.2, nSh: 0.2, nEl: 1.3, fSh: -0.3, fEl: 1.3 }],
]);

// Parry: the blade comes up into a high guard as the ninja's cut arrives (contact, p = 0.3),
// the clash knocks it back, then it swings down and the runner runs on. The legs keep the
// run cycle going (see shape()); x gives a little at the clash.
const PARRY = track([
  [0, { y: 42, spine: 0.3 }],
  [0.16, { spine: 0.15, head: -0.3, nSh: 1.8, nEl: 0.6, nWr: -0.5, fSh: 1.5, fEl: 1.0 }],
  [0.3, { x: -6, spine: 0.02, chest: -0.05, head: -0.35, nSh: 2.05, nEl: 0.5, nWr: -0.45, fSh: 1.9, fEl: 0.7 }],
  [0.46, { x: -12, spine: 0.15, chest: 0, head: -0.2, nSh: 2.7, nEl: 0.6, nWr: 0.2, fSh: 1.2, fEl: 1.1 }],
  [0.72, { x: -8, spine: 0.3, head: -0.2, nSh: 0.9, nEl: 1.1, nWr: -0.3, fSh: -0.3, fEl: 1.3 }],
  [1, { x: -4, spine: 0.3, nSh: 0.3, nEl: 1.4, nWr: 0, fSh: -0.4, fEl: 1.4 }],
]);

// Strike, the blink: a low launch, then the runner vanishes (p 0.13 → 0.3, see
// STRIKE_HIDDEN) and reappears past the enemy in a low finishing pose, blade out, holding
// still while the world catches up (the "already cut" beat), then rises and runs on.
const STRIKE = track([
  [0, { y: 42, spine: 0.3 }],
  [0.12, { y: 34, spine: 0.85, head: -0.4, nHip: -0.6, nKnee: -0.3, fHip: 1.2, fKnee: -1.6, nSh: -1.1, nEl: 0.5, nWr: -0.2, fSh: 0.9, fEl: 1.2 }],
  [0.3, { y: 24, spine: 0.75, chest: 0.1, head: -0.15, nHip: 1.35, nKnee: -1.7, nAnkle: 0.3, fHip: -1.0, fKnee: -0.25, fAnkle: 0.4, nSh: 1.55, nEl: 0.1, nWr: -0.9, fSh: -0.7, fEl: 0.5 }],
  [0.62, { y: 25, spine: 0.72 }],
  [0.82, { y: 38, spine: 0.45, head: -0.2, nHip: 0.6, nKnee: -1.2, fHip: -0.2, fKnee: -1.0, nSh: 0.6, nEl: 0.9, nWr: -0.3, fSh: 0, fEl: 1.2 }],
  [1, { y: 42, spine: 0.3, nHip: -0.1, nKnee: -0.8, fHip: 0.5, fKnee: -1.2, nSh: 0.2, nEl: 1.3, nWr: 0, fSh: -0.2, fEl: 1.3 }],
]);
/** Part of the strike during which the runner is gone (blinking through the enemy). */
export const STRIKE_HIDDEN: [number, number] = [0.13, 0.3];
/** Where the runner reappears, past the enemy, relative to the strike's contact point. */
export const STRIKE_LAND = STRIKE_REACH + 56;

// ---------- crash tracks ----------

const TRIP_ROLL = track([
  [0, { y: 40, pitch: 0.3, spine: 0.6, nSh: 1.6, fSh: 1.4, nEl: 0.5, fEl: 0.6 }],
  [0.15, { y: 34, pitch: 1.2, spine: 0.9, head: -0.7, nHip: 1.2, nKnee: -2.0, fHip: 1.0, fKnee: -2.1, nSh: 1.0, fSh: 0.8, nEl: 1.8, fEl: 1.8, x: -6 }],
  [0.4, { y: 25, pitch: 3.6, x: -16 }],
  [0.62, { y: 30, pitch: 6.0, nHip: 0.4, nKnee: -1.5, x: -24 }],
  [0.8, { y: 38, pitch: TAU, spine: 0.5, head: -0.2, nHip: 0.1, nKnee: -0.8, fHip: 0.6, fKnee: -1.4, nSh: 0.4, fSh: -0.4, nEl: 1.2, fEl: 1.2, x: -28 }],
  [1, { y: 42, pitch: TAU, spine: 0.3, x: -30 }],
]);

const BONK_BACK = track([
  [0, { y: 42, pitch: -0.3, spine: -0.2, head: -0.5, nSh: 2.4, fSh: 2.0, nEl: 0.4, fEl: 0.5, x: 0 }],
  [0.2, { y: 25, pitch: -1.2, nHip: 1.4, nKnee: -0.3, fHip: 1.2, fKnee: -0.4, x: -30 }],
  [0.38, { y: 10, pitch: -1.5, spine: 0, head: 0.2, nHip: 2.3, nKnee: -0.3, fHip: 2.0, fKnee: -0.5, nSh: 2.8, fSh: 2.6, x: -52 }],
  [0.55, { y: 16, pitch: -1.2, nHip: 2.6, nKnee: -2.2, fHip: 2.5, fKnee: -2.2, nSh: 3.0, fSh: 2.9, x: -58 }],
  [0.74, { y: 40, pitch: -0.15, spine: 0.3, head: -0.1, nHip: 0.3, nKnee: -0.9, fHip: -0.2, fKnee: -0.8, nSh: 2.2, fSh: 1.8, x: -60 }],
  [1, { y: 42, pitch: 0, nHip: 0, nKnee: -0.6, fHip: 0.5, fKnee: -1.2, nSh: 0.2, fSh: -0.3, nEl: 1.3, fEl: 1.3, x: -60 }],
]);

// Splat into the wall, slide down, then a dust poof hides a scramble up onto the roof.
const SPLAT_WALL_SPEED = RUN_SPEED * ACTIONS.climb.crashDur;
const SPLAT = track([
  [0, { x: -14, y: 44, spine: 0.1, head: 0.25, nSh: 2.6, fSh: 2.3, nEl: 0.2, fEl: 0.3, nHip: 0.3, nKnee: -0.2, fHip: -0.2, fKnee: -0.2 }],
  [0.12, { x: -11, y: 44 }],
  [0.35, { x: -13, y: 34, spine: 0.25, nKnee: -0.8, fKnee: -0.9, nSh: 2.4, fSh: 2.1 }],
  [0.46, { x: -14, y: 30 }],
  [0.5, { x: 30, y: PLATFORM_H + 34, spine: 0.6, head: -0.3, nHip: 1.0, nKnee: -2.0, fHip: 0.6, fKnee: -1.8, nSh: 0.5, fSh: 0.3, nEl: 1.2, fEl: 1.2 }],
  [0.72, { x: 60, y: PLATFORM_H + 42, spine: 0.35, nHip: 0.3, nKnee: -0.8, fHip: -0.2, fKnee: -1.0, nSh: -0.3, fSh: 0.4 }],
  [1, { x: 130, y: PLATFORM_H + 42, spine: 0.3, head: -0.2 }],
]);

// Missed a gap: run off the edge, flail, slam into the far wall and catch the ledge by the
// fingertips, dangle, haul up and mantle. x is relative to the far wall (see catchWallRel);
// the first segment's x is set in shape() since it depends on the gap's width.
const CATCH_AT = 0.3;
const LEDGE_CATCH = track([
  [0, { x: -100, y: 42, spine: 0.3 }],
  [0.12, { x: -60, y: 26, pitch: 0.2, spine: 0.1, head: 0.2, nHip: 0.8, nKnee: -1.6, fHip: -0.4, fKnee: -0.6, nSh: 2.6, fSh: 2.2, nEl: 0.6, fEl: 0.8 }],
  [CATCH_AT, { x: -15, y: -40, pitch: 0, spine: 0.05, head: 0.3, nHip: 0.3, nKnee: -0.5, fHip: 0.1, fKnee: -0.3, nSh: 2.9, fSh: 2.8, nEl: 0.2, fEl: 0.2 }],
  [0.4, { x: -13, y: -44, nHip: 0.6, nKnee: -0.9, fHip: -0.3, fKnee: -0.4 }],
  [0.5, { x: -14, y: -42, nHip: -0.1, nKnee: -0.4, fHip: 0.5, fKnee: -0.9 }],
  [0.62, { x: -10, y: -14, spine: 0.5, chest: 0.2, head: -0.2, nHip: 1.4, nKnee: -2.0, fHip: 0.6, fKnee: -1.2 }],
  [0.74, { x: 6, y: 12, spine: 1.0, chest: 0.1, nHip: 1.5, nKnee: -2.4, fHip: -0.2, fKnee: -1.2, head: -0.2 }],
  [0.86, { x: 28, y: 38, spine: 0.45, chest: 0, nHip: 0.2, nKnee: -0.6, fHip: 1.0, fKnee: -1.6, nSh: 0.6, fSh: -0.4, nEl: 1.3, fEl: 1.3, head: -0.1 }],
  [1, { x: 80, y: 42, spine: 0.3, nHip: -0.2, nKnee: -1.0, fHip: 0.6, fKnee: -1.0, nSh: -0.3, fSh: 0.4, head: -0.2 }],
]);
/** Far wall of a gap relative to the runner's timeline position during a gap crash. */
const catchWallRel = (slot: Slot, p: number) =>
  (OBSTACLES[slot.obstacle].span ?? 0) - RUN_SPEED * ACTIONS[slot.action].crashDur * p;

const FACEPLANT = track([
  [0, { y: 42, pitch: 0.4, spine: 0.4, nSh: 1.8, fSh: 1.6, nEl: 0.4, fEl: 0.5 }],
  [0.2, { pitch: 1.0, nSh: 2.6, fSh: 2.2, nHip: -0.3, fHip: 0.3, nKnee: -0.6, fKnee: -0.4, head: 0.3 }],
  [0.38, { pitch: 1.5, spine: 0.1, head: 0.4, nHip: 0.3, fHip: -0.2, nKnee: -0.2, fKnee: -0.2, nSh: 2.9, fSh: 2.7, nEl: 0.1, fEl: 0.1, x: -10 }],
  [0.55, { x: -14 }],
  [0.76, { pitch: 0.8, spine: 0.6, nHip: 1.4, nKnee: -2.3, fHip: 1.1, fKnee: -2.2, nSh: 0.6, fSh: 0.4, nEl: 1.0, fEl: 1.0, head: -0.4, x: -26 }],
  [1, { pitch: 0, spine: 0.3, head: -0.2, nHip: 0.1, nKnee: -0.8, fHip: 0.6, fKnee: -1.2, nSh: 0.2, fSh: -0.2, x: -40 }],
]);

// Took the hit (missed parry): recoil with a hand to the chest, stumble back, recover.
const SLASHED = track([
  [0, { y: 42, pitch: -0.25, spine: -0.1, head: 0.3, nSh: 0.9, nEl: 1.6, fSh: -0.6, fEl: 0.8 }],
  [0.15, { x: -18, pitch: -0.4, spine: -0.3, head: 0.4, nHip: 0.6, nKnee: -0.4, fHip: -0.5, fKnee: -0.3, fSh: -0.9 }],
  [0.35, { x: -32, y: 38, pitch: -0.2, spine: 0, nHip: -0.4, nKnee: -0.6, fHip: 0.8, fKnee: -1.2, fSh: -0.4 }],
  [0.55, { x: -40, y: 36, pitch: 0.3, spine: 0.6, head: -0.3, nHip: 0.9, nKnee: -1.4, fHip: -0.3, fKnee: -0.8, nSh: 0.5, nEl: 1.4 }],
  [0.75, { x: -44, y: 40, pitch: 0, spine: 0.4, nHip: 0.1, nKnee: -0.9, fHip: 0.6, fKnee: -1.3, nSh: 0.2, fSh: 0.3 }],
  [1, { x: -46, y: 42, spine: 0.3, head: -0.2, nHip: -0.2, nKnee: -0.8, fHip: 0.5, fKnee: -1.2, nSh: 0.1, nEl: 1.3, fSh: -0.2, fEl: 1.3 }],
]);

// ---------- the move registry (animation side) ----------

/** What a move's shaping functions know about the obstacle it is clearing. */
type MoveCtx = {
  slot: Slot;
  spec: ObstacleSpec;
  /** Height change over the move. */
  dElev: number;
  /** Obstacle contact point relative to the runner's timeline position. */
  rel: number;
  /** Run-cycle phase, for moves that keep running (along a wall). */
  phase: number;
};

/**
 * One entry per move: its keyframed track and crash track, plus optional shaping that
 * depends on the obstacle (trajectories, IK contacts for hands and feet). `exitX` /
 * `crashExitX` are extra runner-space offsets at the end of the move beyond the track's
 * own last x (for moves animated relative to a wall).
 */
export type MoveAnim = {
  track: Track;
  crash: Track;
  shape?(pose: Pose, p: number, c: MoveCtx, ik: IKSet): void;
  crashShape?(pose: Pose, p: number, c: MoveCtx, ik: IKSet): void;
  exitX?(slot: Slot): number;
  crashExitX?(slot: Slot): number;
  /** Part of the move (p range) during which the runner is gone, e.g. blinking through. */
  hidden?: [number, number];
  /** The camera keeps its pace instead of following the runner's own offset. */
  holdCamera?: boolean;
};

/** Window weight: rises over [a, a+ai], falls over [b, b+bo]. */
const hold = (p: number, a: number, ai: number, b: number, bo: number) =>
  smoothstep((p - a) / ai) * (1 - smoothstep((p - b) / bo));

export const MOVE_ANIMS: Record<Action, MoveAnim> = {
  jump: {
    track: JUMP,
    crash: TRIP_ROLL,
    shape(pose, p, c) {
      // a parabola that clears the obstacle's top, then settles into the landing
      const H = c.spec.height + 6;
      const q = clamp(p / 0.9, 0, 1);
      pose.y = lerp(43, 38, smoothstep((p - 0.8) / 0.15)) + H * 4 * q * (1 - q);
    },
  },
  slide: {
    track: SLIDE,
    crash: BONK_BACK,
    shape(pose, p, _c, ik) {
      ik.handF = { x: pose.x - 30, y: 1, w: hold(p, 0.18, 0.08, 0.72, 0.08) };
    },
  },
  vault: {
    track: VAULT,
    crash: TRIP_ROLL,
    shape(_pose, p, c, ik) {
      const w = hold(p, 0.28, 0.07, 0.56, 0.07);
      ik.handN = { x: c.rel + 3, y: c.spec.height + 1, w };
      ik.handF = { x: c.rel - 3, y: c.spec.height + 1, w };
    },
  },
  climb: {
    track: CLIMB,
    crash: SPLAT,
    exitX: () => climbWallRel(1),
    crashExitX: () => -SPLAT_WALL_SPEED,
    shape(pose, p, c, ik) {
      const wall = climbWallRel(p);
      pose.x += wall;
      ik.footN = { x: wall - 3, y: 26, w: hold(p, 0.28, 0.05, 0.5, 0.08) };
      const hands = hold(p, 0.38, 0.05, 0.74, 0.06);
      ik.handN = { x: wall + 5, y: c.spec.height + 1, w: hands };
      ik.handF = { x: wall + 3, y: c.spec.height + 1, w: hands };
      const footLedge = hold(p, 0.63, 0.04, 0.8, 0.05);
      if (footLedge > 0) ik.footN = { x: wall + 16, y: c.spec.height, w: footLedge };
    },
    crashShape(pose, p) {
      pose.x += -SPLAT_WALL_SPEED * p;
    },
  },
  drop: {
    track: DROP,
    crash: FACEPLANT,
    shape(pose, p, { dElev }, ik) {
      // small hop off the edge, accelerate down, absorb in a deep crouch, rise
      if (p >= 0.2 && p < 0.52) {
        const f = (p - 0.2) / 0.32;
        pose.y = lerp(46, dElev + 40, f * f);
      } else if (p >= 0.52) {
        pose.y =
          dElev + (p < 0.62 ? lerp(40, 22, smoothstep((p - 0.52) / 0.1)) : lerp(22, 42, smoothstep((p - 0.62) / 0.38)));
      }
      const hand = hold(p, 0.56, 0.05, 0.72, 0.06);
      ik.handN = { x: pose.x + 24, y: dElev + 1, w: hand };
      ik.handF = { x: pose.x + 20, y: dElev + 1, w: hand * 0.8 };
    },
    crashShape: tumbleOff,
  },
  leap: {
    track: LEAP,
    crash: LEDGE_CATCH,
    crashExitX: (slot) => catchWallRel(slot, 1),
    shape(pose, p) {
      // flight arc from take-off at the near edge to heels-down past the far one
      const q = clamp((p - 0.24) / 0.54, 0, 1);
      pose.y += 72 * 4 * q * (1 - q);
    },
    crashShape: gapCrash,
  },
  wallrun: {
    track: WALLRUN,
    crash: LEDGE_CATCH,
    crashExitX: (slot) => catchWallRel(slot, 1),
    shape(pose, p, c) {
      // up the wall and back down in an arc (momentum carries the runner up, then gravity
      // wins), with a little bob on each footfall
      const q = clamp((p - 0.22) / 0.6, 0, 1);
      pose.y += 30 * Math.sin(Math.PI * q);
      // legs and arms keep the run cycle going while on the wall
      const w = hold(p, 0.24, 0.06, 0.72, 0.06);
      if (w > 0) {
        const run = runPose(c.phase * 1.3, 0);
        pose.y += (run.y - 41) * 0.8 * w;
        for (const k of ["nHip", "nKnee", "nAnkle", "fHip", "fKnee", "fAnkle", "nSh", "nEl", "fSh", "fEl"] as const) {
          pose[k] = lerp(pose[k], run[k], w);
        }
      }
    },
    crashShape: gapCrash,
  },
  flip: {
    track: FLIP,
    crash: TRIP_ROLL,
    shape(pose, p, c) {
      // high enough that the tucked body (not just the feet) clears the obstacle
      const q = clamp((p - 0.24) / 0.58, 0, 1);
      pose.y += (c.spec.height + 24) * 4 * q * (1 - q);
      pose.pitch = flipTurn(p, 0.27, 0.76);
    },
  },
  flipoff: {
    track: FLIPOFF,
    crash: FACEPLANT,
    shape(pose, p, { dElev }) {
      // a real jump off the edge: up to an apex FLIPOFF_APEX above the take-off, then a
      // ballistic fall to the level below (the turn happens around the apex)
      if (p >= 0.18 && p < 0.62) {
        const f = (p - 0.18) / 0.44;
        pose.y = 44 + ballistic(f, dElev - 4, FLIPOFF_APEX);
      } else if (p >= 0.62) {
        pose.y = dElev + (p < 0.68 ? lerp(40, 24, smoothstep((p - 0.62) / 0.06)) : lerp(24, 42, smoothstep((p - 0.68) / 0.32)));
      }
      pose.pitch = flipTurn(p, 0.2, 0.6);
    },
    crashShape: tumbleOff,
  },
  parry: {
    track: PARRY,
    crash: SLASHED,
    shape(pose, _p, c) {
      runLegs(pose, c.phase, 1);
    },
  },
  strike: {
    track: STRIKE,
    crash: BONK_BACK,
    // blink through the enemy; the camera holds so it stays in frame for the "already cut" beat
    hidden: STRIKE_HIDDEN,
    holdCamera: true,
    shape(pose, p, c) {
      // reappear past the enemy and stay put there until the timeline catches up
      if (p >= STRIKE_HIDDEN[1]) pose.x = Math.max(pose.x, c.rel + STRIKE_LAND);
    },
  },
};

const FLIPOFF_APEX = 55;

/** Missed a drop: tumble off the edge and land flat, then get up. */
function tumbleOff(pose: Pose, p: number, { dElev }: MoveCtx) {
  const fall = clamp(p / 0.36, 0, 1);
  if (p < 0.38) pose.y = lerp(42, dElev + 8, fall * fall);
  else if (p < 0.6) pose.y = dElev + 8;
  else pose.y = dElev + lerp(8, 42, smoothstep((p - 0.6) / 0.4));
}

/** Legs (and the stride's bob) from the run cycle, blended in by `w`. */
/** Blend the legs (and bounce) towards the run cycle by `w`, for moves done on the run. */
export function runLegs(pose: Pose, phase: number, w: number) {
  const run = runPose(phase, 0);
  pose.y += (run.y - 41) * w;
  for (const k of ["nHip", "nKnee", "nAnkle", "fHip", "fKnee", "fAnkle"] as const) pose[k] = lerp(pose[k], run[k], w);
}

/** Shared miss for gap moves: fall short, catch the far ledge, haul up. */
function gapCrash(pose: Pose, p: number, c: MoveCtx, ik: IKSet) {
  const wall = catchWallRel(c.slot, p);
  const span = c.spec.span ?? 0;
  if (p < CATCH_AT) {
    // fly from the near edge (x = -span from the far wall) to the catch
    const f = p / CATCH_AT;
    pose.x = lerp(-span, -15, f);
    pose.y = lerp(42, -40, f * f);
  }
  pose.x += wall;
  const hands = hold(p, CATCH_AT - 0.02, 0.03, 0.66, 0.06);
  ik.handN = { x: wall + 3, y: 1, w: hands };
  ik.handF = { x: wall + 1, y: 1, w: hands };
}

// ---------- evaluation ----------

export type Evaluated = {
  pose: Pose;
  /** Elevation the pose's y is measured from. */
  baseElev: number;
};

/** Which animation a slot's move uses (the hero's fight style can swap some; see fightStyles.ts). */
export type AnimOf = (slot: Slot) => MoveAnim;
const defaultAnim: AnimOf = (slot) => MOVE_ANIMS[slot.action];

/** How far the runner trails its timeline position at the end of a move. */
function exitLag(slot: Slot, crashed: boolean, animOf: AnimOf): number {
  const a = animOf(slot);
  return crashed
    ? a.crash.poses.at(-1)!.x + (a.crashExitX?.(slot) ?? 0)
    : a.track.poses.at(-1)!.x + (a.exitX?.(slot) ?? 0);
}

/** Blend weight of an action over the run cycle: quick ease in, ease out at the end. */
const blendW = (p: number, inn = 0.1, out = 0.14) => smoothstep(p / inn) * (1 - smoothstep((p - (1 - out)) / out));

const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export function evaluate(m: Motion, phase: number, gameT: number, animOf: AnimOf = defaultAnim): Evaluated {
  if (m.kind === "run") {
    const pose = runPose(phase, m.ready);
    if (m.after) pose.x = exitLag(m.after, m.afterCrash, animOf) * Math.exp(-(gameT - m.since) / LAG_DECAY);
    return { pose, baseElev: m.elev };
  }

  const { slot, p } = m;
  const crashed = m.kind === "crash";
  const anim = animOf(slot);
  let pose = sample(crashed ? anim.crash : anim.track, p);
  const ctx: MoveCtx = {
    slot,
    spec: OBSTACLES[slot.obstacle],
    dElev: slot.toElev - slot.elev,
    rel: RUN_SPEED * slot.actionDur * (ACTIONS[slot.action].contact - p),
    phase,
  };
  const ik: IKSet = {};
  if (crashed) anim.crashShape?.(pose, p, ctx, ik);
  else anim.shape?.(pose, p, ctx, ik);
  pose = applyIK(pose, ik);

  // Blend with the run cycle at both ends so moves flow in and out of running.
  const run = runPose(phase, 0);
  if (p > 0.5) {
    run.y += ctx.dElev;
    run.x = exitLag(slot, crashed, animOf);
  }
  pose.pitch = wrapAngle(pose.pitch);
  const w = crashed ? blendW(p, 0.06, 0.12) : blendW(p);
  return { pose: lerpPose(run, pose, w), baseElev: slot.elev };
}
