import {
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { inked, toon } from "../materials";
import type { Outfit, Palette } from "../palette";
import { DIM, type Pose } from "./pose";

// The hero: athletic proportions (broad shoulders, slim waist, smaller head), spiky hair,
// a jacket with a popped collar and a scarf. Built from primitives on a joint hierarchy
// that maps the sagittal-plane pose onto 3D. Limb bones hang along -Y, so a bone's
// rotation.z equals its "from down" angle; torso bones point along +Y, so forward lean
// is -rotation.z. The scarf tails are simulated separately (see scarf.ts).
//
// The same rig dresses enemies: `look: "ninja"` swaps the hair and collar for a hood, a
// mask with an eye slit and a headband; `look: "brawler"` wears a beanie and a hoodie with
// the hood down. `facing: -1` mirrors the body to face the runner.

export type RigLook = "hero" | "ninja" | "brawler";
export type RigOptions = { outfit?: Outfit; look?: RigLook; facing?: 1 | -1 };

const LINE = 1.6; // outline thickness
export const YAW = -0.32; // turn the body a little towards the camera
const HEAD = 11; // skull radius

type LimbRig = { root: Object3D; mid: Object3D; end: Object3D };

export class Rig {
  readonly root = new Group();
  private body = new Group();
  private spine = new Object3D();
  private chest = new Object3D();
  private neck = new Object3D();
  private legN: LimbRig;
  private legF: LimbRig;
  private armN: LimbRig;
  private armF: LimbRig;
  private head = new Group();

  constructor(pal: Palette, { outfit, look = "hero", facing = 1 }: RigOptions = {}) {
    const { ink } = pal;
    const hero = outfit ?? pal.hero;
    const ninja = look === "ninja";
    const brawler = look === "brawler";
    const jacket = toon(hero.jacket);
    const trim = toon(hero.trim);
    const skin = toon(pal.skin);
    const pants = toon(hero.pants);
    const boots = toon(hero.boots);
    const soles = toon(hero.soles);
    const hair = toon(hero.hair);
    const gloves = toon(hero.gloves);
    const scarf = toon(hero.scarf);
    const part = (g: BufferGeometry, m: ReturnType<typeof toon>, t = LINE) => inked(g, m, t, ink);

    // facing -1 mirrors the body in x; turning by -YAW keeps it angled towards the camera
    this.root.rotation.y = YAW * facing;
    this.root.scale.x = facing;
    this.root.add(this.body);

    // hips + belt
    const pelvis = part(new RoundedBoxGeometry(16, 12, 18, 3, 5), pants);
    pelvis.position.y = -1;
    this.body.add(pelvis);
    const belt = part(new TorusGeometry(8.6, 1.5, 6, 20), trim, 1);
    belt.rotation.x = Math.PI / 2;
    belt.scale.set(0.95, 1.08, 1);
    belt.position.y = 4;
    this.body.add(belt);

    // legs: full-length trousers into chunky boots
    const makeLeg = (z: number, far: boolean): LimbRig => {
      const hip = new Object3D();
      hip.position.set(0, DIM.HIP_Y, z);
      const thigh = part(new CapsuleGeometry(5.4, DIM.THIGH - 6, 4, 10), pants);
      thigh.position.y = -DIM.THIGH / 2;
      hip.add(thigh);
      const knee = new Object3D();
      knee.position.y = -DIM.THIGH;
      hip.add(knee);
      const shin = part(new CapsuleGeometry(4.4, DIM.SHIN - 6, 4, 10), pants);
      shin.position.y = -DIM.SHIN / 2 + 1;
      knee.add(shin);
      const cuff = part(new CapsuleGeometry(5.2, 5, 3, 12), boots);
      cuff.position.y = -DIM.SHIN + 3.5;
      knee.add(cuff);
      const ankle = new Object3D();
      ankle.position.y = -DIM.SHIN;
      knee.add(ankle);
      const foot = part(new RoundedBoxGeometry(17, 8, 10, 3, 3.2), boots);
      foot.position.set(4.5, -DIM.ANKLE + 4, 0);
      ankle.add(foot);
      const sole = part(new RoundedBoxGeometry(17.5, 3, 10.4, 2, 1.2), soles, 1);
      sole.position.set(4.5, -DIM.ANKLE + 0.8, 0);
      ankle.add(sole);
      if (far) dim(hip);
      this.body.add(hip);
      return { root: hip, mid: knee, end: ankle };
    };
    this.legF = makeLeg(-5, true);
    this.legN = makeLeg(5, false);

    // torso: slim waist widening to broad shoulders (V-taper)
    this.body.add(this.spine);
    const waist = part(new CapsuleGeometry(8, 7, 4, 12), jacket);
    waist.position.y = DIM.SPINE / 2;
    this.spine.add(waist);
    this.chest.position.y = DIM.SPINE;
    this.spine.add(this.chest);
    const torso = part(new CylinderGeometry(13, 9, DIM.CHEST + 4, 16), jacket);
    torso.scale.set(0.78, 1, 1.08);
    torso.position.y = DIM.CHEST / 2;
    this.chest.add(torso);
    const zip = part(new RoundedBoxGeometry(2.4, DIM.CHEST + 2, 3, 1, 1), trim, 0.8);
    zip.position.set(9.4, DIM.CHEST / 2, 0);
    zip.rotation.z = -0.12;
    this.chest.add(zip);
    for (const z of [12.5, -12.5]) {
      const pad = part(new SphereGeometry(6.2, 12, 10), jacket);
      pad.position.set(0, DIM.CHEST - 2, z);
      this.chest.add(pad);
    }
    if (brawler) {
      // a hoodie: the hood bunched up behind the neck
      const hood = part(new TorusGeometry(7, 3.6, 8, 18), jacket, 1.2);
      hood.rotation.set(Math.PI / 2, 0.5, 0);
      hood.position.set(-2.5, DIM.CHEST + 1, 0);
      this.chest.add(hood);
    } else if (!ninja) {
      // popped collar + scarf wrap
      const collar = part(new CylinderGeometry(7.8, 6.6, 6, 16, 1, true), trim, 1);
      collar.position.y = DIM.CHEST + 2;
      this.chest.add(collar);
      const wrap = part(new TorusGeometry(6.4, 3.2, 10, 20), scarf, 1.2);
      wrap.rotation.x = Math.PI / 2;
      wrap.position.y = DIM.CHEST + 1;
      this.chest.add(wrap);
    } else {
      // crossed gi lapels
      const lapel = part(new RoundedBoxGeometry(2.2, DIM.CHEST, 2.4, 1, 1), trim, 0.8);
      lapel.position.set(9.6, DIM.CHEST / 2 + 1, 0);
      lapel.rotation.set(0.5, 0, -0.12);
      this.chest.add(lapel);
    }

    // head
    this.neck.position.y = DIM.CHEST;
    this.chest.add(this.neck);
    const neckMesh = part(new CapsuleGeometry(3.6, 3, 3, 8), ninja ? hair : skin);
    neckMesh.position.y = 3;
    this.neck.add(neckMesh);
    const head = this.head;
    head.position.y = DIM.NECK + HEAD - 1;
    this.neck.add(head);
    if (ninja) {
      this.buildNinjaHead(head, part, hair, skin, scarf, ink);
    } else {
      const skull = part(new SphereGeometry(HEAD, 24, 16), skin);
      skull.scale.set(1, 1.08, 0.94);
      head.add(skull);
      const jaw = part(new SphereGeometry(6.5, 14, 10), skin, 1);
      jaw.position.set(4.5, -5.5, 0);
      head.add(jaw);
      // hair: a cap plus spikes swept back by the wind (a brawler wears a beanie instead)
      const cap = part(new SphereGeometry(HEAD + (brawler ? 1.6 : 0.8), 24, 12, 0, Math.PI * 2, 0, Math.PI * (brawler ? 0.5 : 0.45)), hair);
      cap.rotation.z = brawler ? 0.15 : 0.45;
      cap.position.set(-0.8, 0.8, 0);
      head.add(cap);
      if (brawler) {
        const fold = part(new TorusGeometry(HEAD + 1.2, 2.2, 6, 24), trim, 1);
        fold.rotation.set(Math.PI / 2, 0.15, 0);
        fold.position.set(-0.6, 1.6, 0);
        head.add(fold);
      }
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
      if (!brawler)
        for (const [x, y, z, tilt, len] of spikes) {
          const spike = part(new ConeGeometry(3.6, len, 8), hair, 1);
          spike.position.set(x - Math.sin(tilt) * len * 0.35, y + Math.cos(tilt) * len * 0.35, z);
          spike.rotation.z = tilt;
          head.add(spike);
        }
      const ear = part(new SphereGeometry(2.8, 10, 8), skin, 1);
      ear.scale.set(0.75, 1, 0.5);
      ear.position.set(-1, -0.5, HEAD - 1.2);
      head.add(ear);
      const nose = part(new SphereGeometry(2.2, 10, 8), skin, 1);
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
        // determined brow, angled down towards the nose
        const brow = new Mesh(new CapsuleGeometry(0.9, 4.2, 2, 6), dark);
        brow.position.set(HEAD - 1.6, 5, z);
        brow.rotation.set(Math.PI / 2, z > 0 ? 0.35 : -0.35, 0);
        head.add(brow);
      }
    }

    // arms: jacket sleeves, trim cuffs, gloves
    const makeArm = (z: number, far: boolean): LimbRig => {
      const sh = new Object3D();
      sh.position.set(0, DIM.CHEST - DIM.SHOULDER_DROP, z);
      const upper = part(new CapsuleGeometry(4.5, DIM.UPPER_ARM - 4, 4, 10), jacket);
      upper.position.y = -DIM.UPPER_ARM / 2;
      sh.add(upper);
      const elbow = new Object3D();
      elbow.position.y = -DIM.UPPER_ARM;
      sh.add(elbow);
      const fore = part(new CapsuleGeometry(3.9, DIM.FOREARM - 5, 4, 10), jacket);
      fore.position.y = -DIM.FOREARM / 2 + 1;
      elbow.add(fore);
      const cuffRing = part(new TorusGeometry(3.7, 1.3, 6, 14), trim, 0.8);
      cuffRing.rotation.x = Math.PI / 2;
      cuffRing.position.y = -DIM.FOREARM + 3;
      elbow.add(cuffRing);
      const wrist = new Object3D();
      wrist.position.y = -DIM.FOREARM;
      elbow.add(wrist);
      const hand = part(new SphereGeometry(4.3, 12, 10), gloves);
      hand.scale.set(1, 1.12, 0.85);
      hand.position.y = -2;
      wrist.add(hand);
      if (far) dim(sh);
      this.chest.add(sh);
      return { root: sh, mid: elbow, end: wrist };
    };
    this.armF = makeArm(-13.5, true);
    this.armN = makeArm(13.5, false);
  }

  /** Hood, a mask with a skin-coloured eye slit, narrowed eyes and a headband. */
  private buildNinjaHead(
    head: Group,
    part: (g: BufferGeometry, m: ReturnType<typeof toon>, t?: number) => Mesh,
    hood: ReturnType<typeof toon>,
    skin: ReturnType<typeof toon>,
    band: ReturnType<typeof toon>,
    ink: number,
  ) {
    const skull = part(new SphereGeometry(HEAD, 24, 16), hood);
    skull.scale.set(1, 1.08, 0.94);
    head.add(skull);
    const jaw = part(new SphereGeometry(6.5, 14, 10), hood, 1);
    jaw.position.set(4.5, -5.5, 0);
    head.add(jaw);
    // the eye slit: a band of skin across the front of the face
    const slit = part(new CylinderGeometry(HEAD + 0.4, HEAD + 0.4, 5, 20, 1, true, -0.95, 1.9), skin, 0.8);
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
    const headband = part(new TorusGeometry(HEAD + 0.3, 1.6, 6, 24), band, 1);
    headband.rotation.set(Math.PI / 2, 0.25, 0);
    headband.position.y = 5;
    head.add(headband);
    const knot = part(new SphereGeometry(2.6, 10, 8), band, 1);
    knot.position.set(-HEAD, 6.5, 0);
    head.add(knot);
  }

  /** Put an object (a weapon) in the near hand; it follows the wrist. */
  hold(obj: Object3D) {
    this.armN.end.add(obj);
  }

  /** World position of the headband knot, where its tails leave the head (call after apply). */
  knotAnchor(out: Vector3, side: number): Vector3 {
    this.root.updateMatrixWorld(true);
    return this.head.localToWorld(out.set(-HEAD - 1, 6.5, side * 1.5));
  }

  /** Turn the whole body (radians about y). The default is a slight turn to the camera. */
  setYaw(yaw = YAW) {
    this.root.rotation.y = yaw * this.root.scale.x;
  }

  /** Pose the rig. `x`, `y`, `z` are the pelvis position in world units. */
  apply(p: Pose, worldX: number, worldY: number, worldZ = 0) {
    this.root.position.set(worldX, worldY, worldZ);
    this.body.rotation.set(p.roll, 0, -p.pitch);
    this.spine.rotation.set(0, p.twist * 0.35, -p.spine);
    this.chest.rotation.set(0, p.twist * 0.65, -p.chest);
    this.neck.rotation.set(0, -p.twist, -p.head);

    const armBase = p.spine + p.chest;
    setLimb(this.legN, p.nHip, p.nKnee, p.nAnkle);
    setLimb(this.legF, p.fHip, p.fKnee, p.fAnkle);
    setLimb(this.armN, p.nSh + armBase, p.nEl, p.nWr);
    setLimb(this.armF, p.fSh + armBase, p.fEl, p.fWr);
    // keep arms slightly away from the body so they don't clip through the torso
    this.armN.root.rotation.x = -0.14;
    this.armF.root.rotation.x = 0.14;
  }

  /** World position of a foot's sole (call after apply). */
  footAnchor(out: Vector3, near: boolean): Vector3 {
    this.root.updateMatrixWorld(true);
    return (near ? this.legN : this.legF).end.localToWorld(out.set(4.5, -DIM.ANKLE, 0));
  }

  /** World position where a scarf tail leaves the neck (call after apply). */
  scarfAnchor(out: Vector3, side: number): Vector3 {
    this.root.updateMatrixWorld(true);
    return this.chest.localToWorld(out.set(-6, DIM.CHEST + 1, side * 3));
  }
}

function setLimb(l: LimbRig, a: number, b: number, c: number) {
  l.root.rotation.z = a;
  l.mid.rotation.z = b;
  l.end.rotation.z = c;
}

/** Far-side limbs read a touch darker, like a second ink pass. */
function dim(obj: Object3D) {
  obj.traverse((o) => {
    if (o instanceof Mesh && o.name !== "outline" && "color" in o.material) {
      const m = (o.material as ReturnType<typeof toon>).clone();
      m.color.multiplyScalar(0.8);
      o.material = m;
    }
  });
}
