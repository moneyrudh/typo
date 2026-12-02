import {
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  SphereGeometry,
  Shape,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type MeshToonMaterial,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { toon } from "../materials";
import type { Outfit } from "../palette";
import { DIM } from "./pose";
import type { Rig } from "./rig";
import { Scarf } from "./scarf";

// How a rig is dressed above the shoulders: what's around the neck and the whole head. The
// body (jacket, trousers, boots, gloves) is shared and coloured by the outfit; a look adds
// the parts that make a character who they are. One entry per look; a new character is a
// new entry here plus an outfit in the palette.

/** Skull radius. */
export const HEAD = 11;

/** What a look builds with: the outfit's materials and where to attach things. */
export type LookKit = {
  /** A toon mesh with an ink outline. */
  part(g: BufferGeometry, m: MeshToonMaterial, line?: number): Mesh;
  mat: Record<"jacket" | "trim" | "skin" | "hair" | "scarf", MeshToonMaterial>;
  ink: number;
  /** The chest bone (y = 0 at the bottom of the chest, DIM.CHEST at the neck). */
  chest: Object3D;
  /** The head bone, at the middle of the skull. */
  head: Object3D;
};

/**
 * Something on the body that moves on its own (scarf tails, locks of hair). It simulates in
 * world space, so its group goes in the scene (not under the rig), and it follows the rig's bones.
 */
export type Attachment = { group: Object3D; update(rig: Rig, dt: number): void };

/**
 * How the clothes fit the body. The defaults are the classic fitted jacket and trousers
 * into ankle boots; a look overrides what it needs (a tee, joggers, high-tops…).
 */
export type Fit = {
  /** Jacket details: a zip, shoulder pads, a belt. */
  zip: boolean;
  pads: boolean;
  belt: boolean;
  /** Long sleeves to the wrist, or short ones (bare forearms). */
  sleeves: "long" | "short";
  /** Trouser girth (1 = fitted) and a gathered cuff at the ankle (joggers). */
  legs: { girth: number; cuff: boolean };
  /** Shoe collar height: 0 = an ankle boot, 1 = a high-top up the shin. */
  collar: number;
};

export const FIT: Fit = {
  zip: true,
  pads: true,
  belt: true,
  sleeves: "long",
  legs: { girth: 1, cuff: false },
  collar: 0,
};

export type Look = {
  /** How the clothes fit (defaults: FIT). */
  fit?: Partial<Fit>;
  /** Material of the neck: bare skin, or covered (a hood). */
  neck: "skin" | "hair";
  /** Collar, hood, lapels: whatever sits around the neck, on the chest. */
  neckwear(k: LookKit): void;
  /** Skull, face and hair or headwear. */
  head(k: LookKit): void;
  /** Things that move on their own: scarf tails, locks of hair. */
  attach?(outfit: Outfit, ink: number): Attachment[];
};

/** A tail (a scarf, a headband, a lock of hair) leaving a point on a bone. */
function tail(scarf: Scarf, bone: "chest" | "head", at: [number, number, number]): Attachment {
  const v = new Vector3();
  return { group: scarf.group, update: (rig, dt) => scarf.update(rig.point(bone, v, ...at), dt) };
}

const GOLD = 0xf5c518;
const EYE = 0x3a3447; // dark, but not ink (see dotEyes)

/** A blocky capital T, centred on its origin. */
const T_SHAPE = (() => {
  const s = new Shape();
  const [w, h, bar, stem] = [15, 16, 5, 5.5];
  s.moveTo(-w / 2, h / 2);
  s.lineTo(w / 2, h / 2);
  s.lineTo(w / 2, h / 2 - bar);
  s.lineTo(stem / 2, h / 2 - bar);
  s.lineTo(stem / 2, -h / 2);
  s.lineTo(-stem / 2, -h / 2);
  s.lineTo(-stem / 2, h / 2 - bar);
  s.lineTo(-w / 2, h / 2 - bar);
  s.closePath();
  return s;
})();

/** Points on a look's head that other things attach to (head space). */
export const HEAD_POINTS = {
  /** The ninja's headband knot, where its tails leave the head; z is set per tail. */
  knot: { x: -HEAD - 1, y: 6.5 },
};

export const LOOKS = {
  /** The runner as first drawn: popped collar, scarf, spiky hair swept back by the wind. */
  classic: {
    neck: "skin",
    neckwear({ part, mat, chest }) {
      const collar = part(new CylinderGeometry(7.8, 6.6, 6, 16, 1, true), mat.trim, 1);
      collar.position.y = DIM.CHEST + 2;
      chest.add(collar);
      const wrap = part(new TorusGeometry(6.4, 3.2, 10, 20), mat.scarf, 1.2);
      wrap.rotation.x = Math.PI / 2;
      wrap.position.y = DIM.CHEST + 1;
      chest.add(wrap);
    },
    head(k) {
      face(k);
      hair(k);
    },
    attach: (o, ink) => [
      tail(new Scarf(10, 7, o.scarf, ink), "chest", [-6, DIM.CHEST + 1, 3]),
      tail(new Scarf(7, 6.5, o.scarf, ink, 1.7), "chest", [-6, DIM.CHEST + 1, -3]),
    ],
  },

  /** Hood and mask with an eye slit, dot eyes, a headband; crossed gi lapels. */
  ninja: {
    neck: "hair",
    neckwear({ part, mat, chest }) {
      const lapel = part(new RoundedBoxGeometry(2.2, DIM.CHEST, 2.4, 1, 1), mat.trim, 0.8);
      lapel.position.set(9.6, DIM.CHEST / 2 + 1, 0);
      lapel.rotation.set(0.5, 0, -0.12);
      chest.add(lapel);
    },
    head(k) {
      const { part, mat, head } = k;
      const skull = part(new SphereGeometry(HEAD, 24, 16), mat.hair);
      skull.scale.set(1, 1.08, 0.94);
      head.add(skull);
      const jaw = part(new SphereGeometry(6.5, 14, 10), mat.hair, 1);
      jaw.position.set(4.5, -5.5, 0);
      head.add(jaw);
      // the eye slit: a band of skin across the front of the face
      const slit = part(new CylinderGeometry(HEAD + 0.4, HEAD + 0.4, 5, 20, 1, true, -0.95, 1.9), mat.skin, 0.8);
      slit.position.y = 1.4;
      slit.rotation.y = Math.PI / 2;
      head.add(slit);
      dotEyes(k, HEAD + 0.2, 1.4);
      const headband = part(new TorusGeometry(HEAD + 0.3, 1.6, 6, 24), mat.scarf, 1);
      headband.rotation.set(Math.PI / 2, 0.25, 0);
      headband.position.y = 5;
      head.add(headband);
      const knot = part(new SphereGeometry(2.6, 10, 8), mat.scarf, 1);
      knot.position.set(-HEAD, HEAD_POINTS.knot.y, 0);
      head.add(knot);
    },
    // headband tails
    attach: (o, ink) => [
      tail(new Scarf(7, 6, o.scarf, ink), "head", [HEAD_POINTS.knot.x, HEAD_POINTS.knot.y, 1.5]),
      tail(new Scarf(6, 5.5, o.scarf, ink, 2.1), "head", [HEAD_POINTS.knot.x, HEAD_POINTS.knot.y, -1.5]),
    ],
  },

  /** A hoodie with the hood down, bunched behind the neck, and a beanie. */
  brawler: {
    neck: "skin",
    neckwear({ part, mat, chest }) {
      const hood = part(new TorusGeometry(7, 3.6, 8, 18), mat.jacket, 1.2);
      hood.rotation.set(Math.PI / 2, 0.5, 0);
      hood.position.set(-2.5, DIM.CHEST + 1, 0);
      chest.add(hood);
    },
    head(k) {
      face(k);
      const { part, mat, head } = k;
      const beanie = part(new SphereGeometry(HEAD + 1.6, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), mat.hair);
      beanie.rotation.z = 0.15;
      beanie.position.set(-0.8, 0.8, 0);
      head.add(beanie);
      const fold = part(new TorusGeometry(HEAD + 1.2, 2.2, 6, 24), mat.trim, 1);
      fold.rotation.set(Math.PI / 2, 0.15, 0);
      fold.position.set(-0.6, 1.6, 0);
      head.add(fold);
    },
  },

  /** Streetwear: a tee, joggers gathered over high-tops, and a flat-brim snapback with a gold T. */
  drip: {
    fit: { zip: false, pads: false, belt: false, sleeves: "short", legs: { girth: 1.06, cuff: true }, collar: 1 },
    neck: "skin",
    neckwear({ part, mat, chest }) {
      // the tee's ribbed crew neck
      const rib = part(new TorusGeometry(6.6, 1.3, 6, 20), mat.trim, 0.8);
      rib.rotation.x = Math.PI / 2;
      rib.position.y = DIM.CHEST + 0.5;
      chest.add(rib);
    },
    head(k) {
      face(k);
      const { part, mat, head } = k;
      // A-frame snapback, worn turned a little to the side (towards the camera), with a
      // gold T centred on the front panel and the gold size sticker left on the brim
      const cap = new Group();
      cap.rotation.y = -0.6;
      head.add(cap);
      const crown = part(new SphereGeometry(HEAD + 1.1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), mat.scarf);
      crown.scale.set(1, 1.08, 1);
      crown.position.set(-0.6, 3.6, 0);
      cap.add(crown);
      const brim = part(new RoundedBoxGeometry(10, 1.4, 18, 2, 0.6), mat.scarf, 1);
      brim.position.set(HEAD + 2.6, 4.6, 0);
      brim.rotation.z = 0.08;
      cap.add(brim);
      const button = part(new SphereGeometry(1.3, 8, 6), mat.scarf, 0.6);
      button.position.set(-0.6, HEAD + 4.8, 0);
      cap.add(button);
      const gold = toon(GOLD);
      const sticker = part(new CylinderGeometry(2.1, 2.1, 0.5, 14), gold, 0.5);
      sticker.position.set(HEAD + 3.8, 5.4, 4.2);
      cap.add(sticker);
      // the A-frame's tall, flat front panel, with the T standing straight on it
      const panel = part(new RoundedBoxGeometry(2.4, 10, 15, 2, 1.1), mat.scarf, 1);
      panel.position.set(HEAD - 0.4, 8.6, 0);
      cap.add(panel);
      const t = part(new ExtrudeGeometry(T_SHAPE, { depth: 1.2, bevelEnabled: true, bevelSize: 0.3, bevelThickness: 0.3, bevelSegments: 1 }), gold, 0.7);
      t.geometry.center();
      t.scale.setScalar(0.5);
      t.position.set(HEAD + 1.3, 8.6, 0);
      t.rotation.set(0, Math.PI / 2, 0);
      cap.add(t);
    },
  },
} satisfies Record<string, Look>;

export type RigLook = keyof typeof LOOKS;

/** A bare cartoon face: skull, jaw and dot eyes (no nose, ears or brows). */
function face(k: LookKit) {
  const { part, mat, head } = k;
  const skull = part(new SphereGeometry(HEAD, 24, 16), mat.skin);
  skull.scale.set(1, 1.08, 0.94);
  head.add(skull);
  const jaw = part(new SphereGeometry(6.5, 14, 10), mat.skin, 1);
  jaw.position.set(4.5, -5.5, 0);
  head.add(jaw);
  dotEyes(k, HEAD - 0.9, 1.2);
}

/**
 * Two dot eyes, slightly tall, at depth `x` and height `y` on the face. Just lighter than
 * the ink: the riso print ghosts anything ink-dark with a pink offset copy, which on
 * features this small reads as a see-through smudge.
 */
function dotEyes({ head }: LookKit, x: number, y: number) {
  const dot = new MeshBasicMaterial({ color: EYE });
  for (const z of [4, -4]) {
    const eye = new Mesh(new SphereGeometry(1.9, 12, 10), dot);
    eye.scale.set(0.55, 1.3, 0.9);
    eye.position.set(x, y, z);
    head.add(eye);
  }
}

/** The classic spiky hair, swept back by the wind. */
function hair({ part, mat, head }: LookKit) {
  const cap = part(new SphereGeometry(HEAD + 0.8, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.45), mat.hair);
  cap.rotation.z = 0.45;
  cap.position.set(-0.8, 0.8, 0);
  head.add(cap);
  const spikes: [number, number, number, number, number][] = [
    // x, y, z, tilt (from up, + = back), length
    [3, 10, 0, 1.0, 12],
    [-2, 11, 4, 1.35, 15],
    [-2, 11, -4, 1.35, 15],
    [-7, 8, 1, 1.65, 17],
    [-9, 3, -3, 1.9, 14],
    [-9, 2, 4, 1.9, 13],
    [7, 8, 3, 0.5, 9],
  ];
  for (const [x, y, z, tilt, len] of spikes) {
    const spike = part(new ConeGeometry(3.6, len, 8), mat.hair, 1);
    spike.position.set(x - Math.sin(tilt) * len * 0.35, y + Math.cos(tilt) * len * 0.35, z);
    spike.rotation.z = tilt;
    head.add(spike);
  }
}
