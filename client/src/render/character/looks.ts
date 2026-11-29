import {
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
  type MeshToonMaterial,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { DIM } from "./pose";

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

export type Look = {
  /** Material of the neck: bare skin, or covered (a hood). */
  neck: "skin" | "hair";
  /** Collar, hood, lapels: whatever sits around the neck, on the chest. */
  neckwear(k: LookKit): void;
  /** Skull, face and hair or headwear. */
  head(k: LookKit): void;
};

/** Points on a look's head that other things attach to (head space). */
export const HEAD_POINTS = {
  /** The ninja's headband knot, where its tails leave the head; z is set per tail. */
  knot: { x: -HEAD - 1, y: 6.5 },
};

export const LOOKS = {
  /** The runner: popped collar, scarf, spiky hair swept back by the wind. */
  hero: {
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
      face(k, 0.35);
      const { part, mat, head } = k;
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
    },
  },

  /** Hood and mask with an eye slit, narrowed eyes, a headband; crossed gi lapels. */
  ninja: {
    neck: "hair",
    neckwear({ part, mat, chest }) {
      const lapel = part(new RoundedBoxGeometry(2.2, DIM.CHEST, 2.4, 1, 1), mat.trim, 0.8);
      lapel.position.set(9.6, DIM.CHEST / 2 + 1, 0);
      lapel.rotation.set(0.5, 0, -0.12);
      chest.add(lapel);
    },
    head({ part, mat, ink, head }) {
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
      const white = new MeshBasicMaterial({ color: 0xffffff });
      const dark = new MeshBasicMaterial({ color: ink });
      for (const z of [4.6, -3.4]) {
        const eye = new Mesh(new SphereGeometry(2.2, 12, 10), white);
        eye.scale.set(0.5, 0.6, 0.95);
        eye.position.set(HEAD - 0.6, 1.4, z);
        const pupil = new Mesh(new SphereGeometry(1.3, 10, 8), dark);
        pupil.position.set(1.0, -0.1, 0.1);
        eye.add(pupil);
        head.add(eye);
        // a hard frown
        const brow = new Mesh(new CapsuleGeometry(0.9, 4.6, 2, 6), dark);
        brow.position.set(HEAD - 0.2, 3.6, z);
        brow.rotation.set(Math.PI / 2, z > 0 ? 0.55 : -0.55, 0);
        head.add(brow);
      }
      const headband = part(new TorusGeometry(HEAD + 0.3, 1.6, 6, 24), mat.scarf, 1);
      headband.rotation.set(Math.PI / 2, 0.25, 0);
      headband.position.y = 5;
      head.add(headband);
      const knot = part(new SphereGeometry(2.6, 10, 8), mat.scarf, 1);
      knot.position.set(-HEAD, HEAD_POINTS.knot.y, 0);
      head.add(knot);
    },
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
      face(k, 0.45);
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
} satisfies Record<string, Look>;

export type RigLook = keyof typeof LOOKS;

/** A bare face: skull, jaw, ear, nose, eyes and brows angled down by `brow`. */
function face({ part, mat, ink, head }: LookKit, brow: number) {
  const skull = part(new SphereGeometry(HEAD, 24, 16), mat.skin);
  skull.scale.set(1, 1.08, 0.94);
  head.add(skull);
  const jaw = part(new SphereGeometry(6.5, 14, 10), mat.skin, 1);
  jaw.position.set(4.5, -5.5, 0);
  head.add(jaw);
  const ear = part(new SphereGeometry(2.8, 10, 8), mat.skin, 1);
  ear.scale.set(0.75, 1, 0.5);
  ear.position.set(-1, -0.5, HEAD - 1.2);
  head.add(ear);
  const nose = part(new SphereGeometry(2.2, 10, 8), mat.skin, 1);
  nose.position.set(HEAD - 0.3, -1.5, 1.6);
  head.add(nose);
  const white = new MeshBasicMaterial({ color: 0xffffff });
  const dark = new MeshBasicMaterial({ color: ink });
  for (const z of [4.6, -3.4]) {
    const eye = new Mesh(new SphereGeometry(2.5, 12, 10), white);
    eye.scale.set(0.55, 0.95, 0.95);
    eye.position.set(HEAD - 2.4, 1.6, z);
    const pupil = new Mesh(new SphereGeometry(1.45, 10, 8), dark);
    pupil.position.set(1.1, -0.2, 0.2);
    eye.add(pupil);
    head.add(eye);
    // brows angled down towards the nose
    const b = new Mesh(new CapsuleGeometry(0.9, 4.2, 2, 6), dark);
    b.position.set(HEAD - 1.6, 5, z);
    b.rotation.set(Math.PI / 2, z > 0 ? brow : -brow, 0);
    head.add(b);
  }
}
