import {
  CapsuleGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  Object3D,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { inked, toon } from "../materials";
import type { Outfit, Palette } from "../palette";
import { FIT, HEAD, LOOKS, type Attachment, type Fit, type Look, type LookKit, type RigLook } from "./looks";
import { DIM, type Pose } from "./pose";

// The hero: athletic proportions (broad shoulders, slim waist, smaller head), spiky hair,
// a jacket with a popped collar and a scarf. Built from primitives on a joint hierarchy
// that maps the sagittal-plane pose onto 3D. Limb bones hang along -Y, so a bone's
// rotation.z equals its "from down" angle; torso bones point along +Y, so forward lean
// is -rotation.z. The scarf tails are simulated separately (see scarf.ts).
//
// The same rig dresses enemies: an outfit colours the body and a look (see looks.ts) builds
// what's around the neck and the head. `facing: -1` mirrors the body to face the runner.

export type Bone = "chest" | "head";

export type RigOptions = { outfit?: Outfit; look?: RigLook; facing?: 1 | -1 };

const LINE = 1.6; // outline thickness
export const YAW = -0.32; // turn the body a little towards the camera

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
  /** Things that move on their own (scarf tails, a cape): add their groups to the scene. */
  readonly attachments: Attachment[];

  /** Without options, it's the runner, dressed as the biome's palette says. */
  constructor(pal: Palette, { outfit, look, facing = 1 }: RigOptions = {}) {
    const { ink } = pal;
    const hero = outfit ?? pal.hero.outfit;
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
    const dress: Look = LOOKS[look ?? pal.hero.look];
    const fit: Fit = { ...FIT, ...dress.fit };
    const accent = toon(hero.scarf);

    // facing -1 mirrors the body in x; turning by -YAW keeps it angled towards the camera
    this.root.rotation.y = YAW * facing;
    this.root.scale.x = facing;
    this.root.add(this.body);

    // hips + belt
    const pelvis = part(new RoundedBoxGeometry(16, 12, 18, 3, 5), pants);
    pelvis.position.y = -1;
    this.body.add(pelvis);
    if (fit.belt) {
      const belt = part(new TorusGeometry(8.6, 1.5, 6, 20), trim, 1);
      belt.rotation.x = Math.PI / 2;
      belt.scale.set(0.95, 1.08, 1);
      belt.position.y = 4;
      this.body.add(belt);
    }

    // legs: full-length trousers (fitted or wide) into chunky shoes (ankle boots or high-tops)
    const { girth: lg, cuff: jogger } = fit.legs;
    const makeLeg = (z: number, far: boolean): LimbRig => {
      const hip = new Object3D();
      hip.position.set(0, DIM.HIP_Y, z);
      const thigh = part(new CapsuleGeometry(5.4 * lg, DIM.THIGH - 6, 4, 10), pants);
      thigh.position.y = -DIM.THIGH / 2;
      hip.add(thigh);
      const knee = new Object3D();
      knee.position.y = -DIM.THIGH;
      hip.add(knee);
      const shin = part(new CapsuleGeometry(4.4 * lg, DIM.SHIN - 6, 4, 10), pants);
      shin.position.y = -DIM.SHIN / 2 + 1;
      knee.add(shin);
      // the shoe's collar: round the ankle, or a high-top up the shin in the accent colour
      const high = fit.collar;
      const cuff = part(new CapsuleGeometry(5.2 + 0.4 * high, 5 + 7 * high, 3, 12), high ? accent : boots);
      cuff.position.y = -DIM.SHIN + 3.5 + 3.5 * high;
      knee.add(cuff);
      if (jogger) {
        // joggers gather into a cuff sitting on top of the shoe
        const band = part(new CapsuleGeometry(4.6 * lg, 2.5, 3, 12), pants, 1.2);
        band.position.y = -DIM.SHIN + 9 + 7 * high;
        knee.add(band);
      }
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
    if (fit.zip) {
      const zip = part(new RoundedBoxGeometry(2.4, DIM.CHEST + 2, 3, 1, 1), trim, 0.8);
      zip.position.set(9.4, DIM.CHEST / 2, 0);
      zip.rotation.z = -0.12;
      this.chest.add(zip);
    }
    if (fit.pads) {
      for (const z of [12.5, -12.5]) {
        const pad = part(new SphereGeometry(6.2, 12, 10), jacket);
        pad.position.set(0, DIM.CHEST - 2, z);
        this.chest.add(pad);
      }
    }
    const kit: LookKit = { part, mat: { jacket, trim, skin, hair, scarf }, ink, chest: this.chest, head: this.head };
    dress.neckwear(kit);

    // head
    this.neck.position.y = DIM.CHEST;
    this.chest.add(this.neck);
    const neckMesh = part(new CapsuleGeometry(3.6, 3, 3, 8), dress.neck === "skin" ? skin : hair);
    neckMesh.position.y = 3;
    this.neck.add(neckMesh);
    this.head.position.y = DIM.NECK + HEAD - 1;
    this.neck.add(this.head);
    dress.head(kit);
    this.attachments = dress.attach?.(hero, ink) ?? [];

    // arms: long sleeves with trim cuffs, or short baggy sleeves and bare forearms; gloves
    const short = fit.sleeves === "short";
    const makeArm = (z: number, far: boolean): LimbRig => {
      const sh = new Object3D();
      sh.position.set(0, DIM.CHEST - DIM.SHOULDER_DROP, z);
      const upper = part(new CapsuleGeometry(4.5, DIM.UPPER_ARM - 4, 4, 10), short ? skin : jacket);
      upper.position.y = -DIM.UPPER_ARM / 2;
      sh.add(upper);
      if (short) {
        // the sleeve: a rounded cap over the shoulder joint, then down the upper arm
        const top = part(new SphereGeometry(5.4, 12, 10), jacket);
        sh.add(top);
        const sleeve = part(new CylinderGeometry(5.2, 5.8, DIM.UPPER_ARM * 0.62, 12), jacket);
        sleeve.position.y = -DIM.UPPER_ARM * 0.3;
        sh.add(sleeve);
      }
      const elbow = new Object3D();
      elbow.position.y = -DIM.UPPER_ARM;
      sh.add(elbow);
      const fore = part(new CapsuleGeometry(3.9, DIM.FOREARM - 5, 4, 10), short ? skin : jacket);
      fore.position.y = -DIM.FOREARM / 2 + 1;
      elbow.add(fore);
      if (!short) {
        const cuffRing = part(new TorusGeometry(3.7, 1.3, 6, 14), trim, 0.8);
        cuffRing.rotation.x = Math.PI / 2;
        cuffRing.position.y = -DIM.FOREARM + 3;
        elbow.add(cuffRing);
      }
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

  /** Put an object (a weapon) in the near hand; it follows the wrist. */
  hold(obj: Object3D) {
    this.armN.end.add(obj);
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

  /** World position of a point on a bone (chest or head space; call after apply). */
  point(bone: Bone, out: Vector3, x: number, y: number, z: number): Vector3 {
    this.root.updateMatrixWorld(true);
    return this.bone(bone).localToWorld(out.set(x, y, z));
  }

  /** A bone, to read where it is and which way it faces (don't move it). */
  bone(bone: Bone): Object3D {
    return bone === "chest" ? this.chest : this.head;
  }

  /** Move the look's attachments (scarf tails, a cape) along with the body. */
  updateAttachments(dt: number, visible = true) {
    for (const a of this.attachments) {
      a.update(this, dt);
      a.group.visible = visible;
    }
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
