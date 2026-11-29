import {
  AmbientLight,
  DirectionalLight,
  Fog,
  Group,
  Mesh,
  PerspectiveCamera,
  Scene as ThreeScene,
  Vector3,
  type Object3D,
} from "three";
import { FRAME_W, GAME_H, RUN_SPEED, RUNNER_SCREEN_X } from "../config";
import { smoothstep } from "../engine/math";
import { motionAt, type Motion } from "../game/motion";
import type { Session } from "../game/session";
import type { DailyMap, Slot } from "../game/types";
import { OBSTACLES } from "../game/actions";
import { evaluate, STRIKE_HIDDEN } from "./character/anim";
import { makeKatana } from "./character/katana";
import { lowestSole } from "./character/pose";
import { Rig } from "./character/rig";
import { Scarf } from "./character/scarf";
import { Effects } from "./effects";
import { Enemy } from "./enemy";
import { MOVE_FX, type FxCtx } from "./moveFx";
import { makeTextures, setOutlineFog, type Textures } from "./materials";
import { makeObstacle, makePlatform, makeStairs, type ObstacleView } from "./obstacles";
import { SkinBook } from "./skins";
import { PALETTES, type Palette } from "./palette";
import { RisoRenderer } from "./riso";
import { makeSky, World } from "./world";

const FOV = 30;
const CAM_DIST = 866; // world units per frame height at z = 0 ≈ GAME_H
const CAM_Y = 281; // camera sits above and looks slightly down so box tops read in 3D
const LOOK_Y = 159;
const RUNNER_LEAD = (FRAME_W / 2 - RUNNER_SCREEN_X) * 1.02;
const STRIDE_HZ = 1.5;

export class Scene {
  private three = new ThreeScene();
  private camera = new PerspectiveCamera(FOV, FRAME_W / GAME_H, 10, 7000);
  private sun = new DirectionalLight(0xffffff, 2.1);
  private pal!: Palette;
  private tex!: Textures;
  private skins!: SkinBook;
  private map?: DailyMap;
  private worldRoot = new Group();
  private rig!: Rig;
  private scarves: [Scarf, number][] = []; // tail + which side of the neck it leaves from
  private anchor = new Vector3();
  private effects!: Effects;
  private obstacles: (ObstacleView | null)[] = [];
  private phase = 0;
  private camOffset = 0;
  private camElev = 0;
  private shake = 0;
  private fired = new Set<string>();
  private prev?: Motion;
  private trailT = 0;
  private trailFoot = false;
  private footPos = new Vector3();
  private fx!: FxCtx;
  private session?: Session;
  private enemies: Enemy[] = [];
  private sword = new Group();
  private swordOut = false;
  private swordSlot?: Slot;
  private invert = 0; // real seconds of riso negative left
  private split = 0; // ink misregistration spike, decays
  private punchIn = 0; // camera push-in, decays

  private constructor(private readonly riso: RisoRenderer) {
    this.three.add(this.worldRoot);
    this.three.add(new AmbientLight(0xfff1e6, 1.15));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -520;
    sc.right = 620;
    sc.top = 420;
    sc.bottom = -260;
    sc.near = 10;
    sc.far = 2400;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.6;
    this.three.add(this.sun, this.sun.target);
    this.three.add(this.camera);
  }

  static async create(host: HTMLElement, pixelRatio: number): Promise<Scene> {
    const riso = new RisoRenderer(FRAME_W, GAME_H, pixelRatio, PALETTES.city.spotB);
    host.appendChild(riso.canvas);
    return new Scene(riso);
  }

  setResolution(pixelRatio: number) {
    this.riso.setPixelRatio(Math.min(2.5, pixelRatio));
  }

  load(map: DailyMap) {
    if (this.map === map) return this.reset();
    this.map = map;
    this.pal = PALETTES[map.biome];
    this.tex ??= makeTextures(this.pal);
    this.skins ??= new SkinBook(this.pal);
    disposeTree(this.worldRoot);
    this.worldRoot = new Group();
    this.three.add(this.worldRoot);

    const { pal, tex, skins } = this;
    this.three.background = null;
    this.riso.renderer.setClearColor(pal.sky);
    this.three.fog = new Fog(pal.sky, 1500, 3400);
    setOutlineFog(pal.sky, 1500, 3400);

    const xMax = RUN_SPEED * map.endT + 1200;
    this.worldRoot.add(new World(pal, tex, map.date, -900, xMax).group);
    this.camera.clear();
    this.camera.add(makeSky(pal));
    for (const pf of map.platforms) this.worldRoot.add(makePlatform(pf, pal, tex, skins));
    for (const seg of map.terrain) if (seg.y0 !== seg.y1) this.worldRoot.add(makeStairs(seg, pal));

    this.obstacles = map.slots.map((s) => {
      if (s.obstacle === "ledge" || s.obstacle === "edge" || OBSTACLES[s.obstacle].enemy) return null;
      const o = makeObstacle(s.obstacle, s.skin, pal, tex, skins, s.elev);
      o.group.position.set(s.x, s.elev, 0);
      this.worldRoot.add(o.group);
      return o;
    });

    this.rig = new Rig(pal);
    this.worldRoot.add(this.rig.root);
    // the runner's blade, which only appears for a fight (see updateSword)
    this.sword = makeKatana(pal);
    this.sword.visible = false;
    this.rig.hold(this.sword);
    this.scarves = [
      [new Scarf(10, 7, pal.hero.scarf, pal.ink), 1],
      [new Scarf(7, 6.5, pal.hero.scarf, pal.ink, 1.7), -1],
    ];
    for (const [scarf] of this.scarves) this.worldRoot.add(scarf.group);
    this.effects = new Effects(pal);
    this.fx = {
      effects: this.effects,
      shake: (n) => (this.shake = n),
      freeze: (sec) => this.session?.freeze(sec),
      flash: (invert, split) => {
        this.invert = Math.max(this.invert, invert);
        this.split = Math.max(this.split, split);
      },
      punch: (n) => (this.punchIn = Math.max(this.punchIn, n)),
      run: (slot) => this.session!.runs[slot.index],
    };
    this.worldRoot.add(this.effects.group);
    this.enemies = map.encounters.map((e) => {
      const enemy = new Enemy(pal, e, map);
      this.worldRoot.add(enemy.group);
      return enemy;
    });
    this.reset();
  }

  private reset() {
    for (const o of this.obstacles) if (o) o.group.visible = true;
    for (const e of this.enemies) e.reset();
    this.sword.visible = this.swordOut = false;
    this.invert = this.split = this.punchIn = 0;
    this.effects.reset();
    this.fired.clear();
    this.prev = undefined;
    this.camOffset = 0;
    this.camElev = 0;
    this.shake = 0;
  }

  onCrash(slot: Slot) {
    const o = this.obstacles[slot.index];
    if (o && o.debris.length) {
      o.group.visible = false;
      this.effects.crash(slot.x, slot.elev, o.debris, slot.elev);
      this.shake = 0.3;
    } else {
      MOVE_FX[slot.action].impact?.(this.fx, slot);
    }
  }

  onAction(slot: Slot) {
    this.effects.dust(RUN_SPEED * slot.t2, slot.elev, 4, 0.8);
  }

  update(session: Session, realDt: number, gameDt: number) {
    if (!this.map) return;
    this.session = session;
    const m = motionAt(session);
    this.phase += gameDt * STRIDE_HZ;
    const { pose, baseElev } = evaluate(m, this.phase, session.gameT);
    const baseX = RUN_SPEED * session.gameT;
    const px = baseX + pose.x;
    // keep feet out of the floor while running
    const sink = m.kind === "run" ? Math.min(0, lowestSole(pose)) : 0;
    const py = baseElev + pose.y - sink;
    this.rig.apply(pose, px, py);
    // the strike's blink: the runner is gone between vanishing and reappearing
    const blink = m.kind === "action" && m.slot.action === "strike" && m.p > STRIKE_HIDDEN[0] && m.p < STRIKE_HIDDEN[1];
    this.rig.root.visible = !blink;
    for (const [scarf, side] of this.scarves) {
      scarf.update(this.rig.scarfAnchor(this.anchor, side), gameDt);
      scarf.group.visible = !blink;
    }
    this.updateSword(session);
    const groundY = m.kind === "run" ? m.elev : m.slot.toElev;

    // one-shot effect beats
    if (m.kind !== "run") {
      const mfx = MOVE_FX[m.slot.action];
      for (const b of (m.kind === "action" ? mfx.beats : mfx.crashBeats) ?? []) {
        const key = `${m.kind}:${m.slot.index}:${b.p}`;
        if (m.p >= b.p && !this.fired.has(key)) {
          this.fired.add(key);
          b.fire(this.fx, m.slot, px, groundY);
        }
      }
    }
    // landing dust when a move hands back to running
    if (this.prev && this.prev.kind !== "run" && m.kind === "run") {
      this.effects.dust(px, m.elev, 5, 0.8);
    }
    const trail = m.kind === "action" ? MOVE_FX[m.slot.action].trail : undefined;
    if (m.kind === "action" && trail && m.p > trail.p0 && m.p < trail.p1) {
      this.trailT += gameDt;
      if (this.trailT > trail.every) {
        this.trailT = 0;
        this.trailFoot = !this.trailFoot;
        trail.fire(this.fx, m.slot, px, this.rig.footAnchor(this.footPos, this.trailFoot));
      }
    }
    this.prev = m;

    // camera: follow the timeline exactly, ease the runner's own offset and elevation
    const ease = 1 - Math.exp(-6 * Math.max(gameDt, realDt * 0.25));
    // the strike's blink jumps the runner ahead; the camera holds its pace so the enemy
    // stays in frame for the "already cut" beat
    const striking = m.kind === "action" && m.slot.action === "strike";
    this.camOffset += ((striking ? 0 : pose.x) - this.camOffset) * ease;
    // never let a stalled runner drift off the left edge
    this.camOffset = Math.min(this.camOffset, pose.x + 25);
    const elevTarget = Math.min(baseElev + pose.y - 42, Math.max(groundY, baseElev));
    this.camElev += (Math.max(0, elevTarget) * 0.7 - this.camElev) * ease;
    this.shake = Math.max(0, this.shake - realDt);
    const amp = this.shake * 22;
    const camX = baseX + this.camOffset + RUNNER_LEAD;
    // punch-in towards the action, easing back out
    this.punchIn = Math.max(0, this.punchIn - realDt * 2.2);
    const dist = CAM_DIST * (1 - 0.14 * smoothstep(this.punchIn));
    this.camera.position.set(camX + (Math.random() - 0.5) * amp, CAM_Y + this.camElev + (Math.random() - 0.5) * amp, dist);
    this.camera.lookAt(camX, LOOK_Y + this.camElev, 0);

    this.sun.position.set(camX - 420, 760, 620);
    this.sun.target.position.set(camX, 0, 0);

    for (const o of this.obstacles) if (o?.spin) o.spin.rotation.z -= gameDt * 14;
    for (const e of this.enemies) e.update(session, this.fx, gameDt);
    this.effects.update(gameDt);

    this.invert = Math.max(0, this.invert - realDt);
    this.split = Math.max(0, this.split - realDt * 2.5);
    this.riso.render(this.three, this.camera, session.slowness, this.invert > 0 ? 1 : 0, this.split);
  }

  /**
   * The runner's blade pops into the hand in a flash of ink when a fight word appears (t1)
   * and dissolves after the move; a missed word makes it fizzle out at t2 instead.
   */
  private updateSword(session: Session) {
    const t = session.gameT;
    let out: Slot | undefined;
    for (const e of this.map!.encounters) {
      for (const i of [e.parry, e.strike]) {
        const s = this.map!.slots[i];
        const missed = session.runs[i].state === "missed";
        if (t >= s.t1 && t < (missed ? s.t2 : s.t2 + s.actionDur * 0.9)) out = s;
      }
    }
    if (!!out !== this.swordOut) {
      this.swordOut = !!out;
      const at = this.sword.getWorldPosition(this.anchor);
      const fizzle = !out && this.swordSlot && session.runs[this.swordSlot.index].state === "missed";
      this.effects.ink(at.x, at.y, fizzle ? 10 : 6, fizzle ? 1.3 : 0.8);
      if (fizzle) this.effects.text(at.x + 10, at.y + 50, "FZZT");
    }
    this.swordSlot = out ?? this.swordSlot;
    this.sword.visible = this.swordOut && this.rig.root.visible;
  }
}

function disposeTree(root: Object3D) {
  root.parent?.remove(root);
  root.traverse((o) => {
    if (o instanceof Mesh) o.geometry.dispose();
  });
}
