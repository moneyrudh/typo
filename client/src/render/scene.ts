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
  type Texture,
} from "three";
import { GAME_H, RUN_SPEED } from "../config";
import { runnerScreenX, view } from "../layout";
import { lerp, smoothstep } from "../engine/math";
import { motionAt, type Motion } from "../game/motion";
import type { Session } from "../game/session";
import type { Action, DailyMap, Slot } from "../game/types";
import { BOARD_ORDER, type TypingReport } from "../game/typing";
import { BILLBOARD_Z, makeBillboard, type Billboard } from "./billboards";
import { ACTIONS, OBSTACLES } from "../game/actions";
import { evaluate, runPose } from "./character/anim";
import { FIGHT_STYLES, moveVersion } from "./fightStyles";
import { lerpPose, lowestSole, type Pose } from "./character/pose";
import { Rig, YAW } from "./character/rig";
import {
  breathePose,
  CROUCH,
  hopDownPose,
  hopDownY,
  hopUpPose,
  hopUpY,
  SEAT_YAW,
  sitPose,
} from "./character/stage";
import { Effects } from "./effects";
import { Enemy } from "./enemy";
import {
  BOARD_SEAT,
  BOARD_Z,
  DISTRICT_DOORS,
  DISTRICT_X,
  LOGO_CENTER_X,
  LOGO_LIFT,
  LOGO_SEAT,
  makeBoard,
  makeDistrict,
  makeLogo,
  makeSignpost,
  SIGN_PLANK_Y,
  type BoardPaint,
} from "./landmarks";
import type { FxCtx } from "./moveFx";
import { makeTextures, setOutlineFog, type Textures } from "./materials";
import { makeObstacle, makePlatform, makeStairs, type ObstacleView } from "./obstacles";
import { SkinBook } from "./skins";
import { PALETTES, type Palette } from "./palette";
import { RisoRenderer } from "./riso";
import { City, makeSky } from "./world";
import { audio } from "../audio/audio";

export type { BoardPaint } from "./landmarks";


const CAM_DIST = 866; // with the FOV from the view's height, one world unit at z = 0 is one px
const CAM_Y = 281; // camera sits above and looks slightly down so box tops read in 3D
const LOOK_Y = 159;
const STRIDE_HZ = 1.5;

const HOP_DUR = 0.6; // game-seconds hopping off the seat at the start of a run
const RISE_DUR = 0.45; // real seconds standing up on the seat before the hop
const SLOW_DUR = 0.6; // real seconds slowing to a stop after the finish
const CATCH_BREATH = 1.0; // real seconds hands on knees
const HOP_UP_DUR = 0.75; // real seconds hopping up onto the scoreboard
/** Where the run-out stops, past the timeline's end (decelerating from run speed). */
const STOP_RUN = (RUN_SPEED * SLOW_DUR) / 2;
const MODES_SIGN_X = -315;
const BOARD_SIGN_DX = 232;
const WORLD_LEFT = -2500; // the city starts here, left of the modes district (wide screens too)
const BILLBOARD_DX = 640; // the first results board, from the scoreboard's centre
const BILLBOARD_GAP = 480; // between results boards
/** The city runs on this far past a course's scoreboard: past the last results board, wide screens too. */
const WORLD_TAIL = BILLBOARD_DX + (BOARD_ORDER.length - 1) * BILLBOARD_GAP + 1300;

const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/**
 * What the runner and camera are doing around the run (ROADMAP §4.4). The run itself is
 * driven by the session; everything else by the scene's own real-time clock.
 */
type Stage =
  | { kind: "logo" } // sitting on the logo: the start menu
  | { kind: "modes" } // camera over at the modes district, runner still on the logo
  | { kind: "rise"; since: number } // standing up on the seat, about to jump off
  | { kind: "run" }
  | { kind: "finish"; since: number } // slow down, catch breath, hop up onto the scoreboard
  | { kind: "board"; billboard?: number }; // sitting on the scoreboard: the results (camera on a results board)

type Seat = { x: number; y: number; z: number };

/**
 * One map placed in the world: its obstacles, enemies and landmarks under `root`, which sits
 * at `origin` so the map's own x = 0 is where its run starts. A course starts either at the
 * logo, or (practice after a run) at the previous course's scoreboard.
 */
class Course {
  readonly root = new Group();
  obstacles: (ObstacleView | null)[] = [];
  enemies: Enemy[] = [];
  board: ReturnType<typeof makeBoard>;
  /** The results boards down the street, made when first painted. */
  billboards: Billboard[] = [];
  /** Scoreboard centre, and where the run-out stops in front of it (course space). */
  readonly boardX: number;
  readonly stopX: number;

  constructor(
    readonly map: DailyMap,
    readonly origin: number,
    /** Where the runner sits before the run (the logo, or the last course's scoreboard). */
    readonly start: Seat,
    pal: Palette,
    tex: Textures,
    skins: SkinBook,
  ) {
    this.root.position.x = origin;
    for (const pf of map.platforms) this.root.add(makePlatform(pf, pal, tex, skins));
    for (const seg of map.terrain) if (seg.y0 !== seg.y1) this.root.add(makeStairs(seg, pal));
    this.obstacles = map.slots.map((s) => {
      // walls and edges are part of the platforms; enemies are drawn below
      if (OBSTACLES[s.obstacle].draw) return null;
      const o = makeObstacle(s.obstacle, s.skin, pal, tex, skins, s.elev);
      o.group.position.set(s.x, s.elev, 0);
      this.root.add(o.group);
      return o;
    });
    this.enemies = map.slots
      .filter((s) => OBSTACLES[s.obstacle].draw === "enemy")
      .map((s) => {
        const enemy = new Enemy(pal, s);
        this.root.add(enemy.group);
        return enemy;
      });
    // the finish: a scoreboard (runs always end on the street) with a signpost beside it
    this.stopX = RUN_SPEED * map.endT + STOP_RUN;
    this.boardX = this.stopX + 15 - BOARD_SEAT.dx;
    this.board = makeBoard(pal);
    this.board.group.position.x = this.boardX;
    this.root.add(this.board.group);
    // wide enough for "practice →"
    // practice runs start from here; after a practice run it's another one
    const sign = makeSignpost(pal, map.day === 0 ? "again →" : "practice →", 138);
    sign.position.x = this.boardX + BOARD_SIGN_DX;
    this.root.add(sign);
  }

  get end() {
    return this.origin + this.boardX + WORLD_TAIL;
  }

  /** Centre of the i-th results board (course space). */
  billboardX(i: number) {
    return this.boardX + BILLBOARD_DX + i * BILLBOARD_GAP;
  }

  get boardSeat(): Seat {
    return { x: this.boardX + BOARD_SEAT.dx, y: BOARD_SEAT.y, z: BOARD_SEAT.z };
  }

  reset() {
    for (const o of this.obstacles) if (o) o.group.visible = true;
    for (const e of this.enemies) e.reset();
  }

  dispose() {
    disposeTree(this.root);
    for (const b of this.billboards) b.dispose();
  }
}

export class Scene {
  private three = new ThreeScene();
  private camera = new PerspectiveCamera(30, 1, 10, 7000);
  private sun = new DirectionalLight(0xffffff, 2.1);
  private pal!: Palette;
  private tex!: Textures;
  private skins!: SkinBook;
  private courses: Course[] = [];
  private city?: City;
  private rig!: Rig;
  private anchor = new Vector3();
  private effects!: Effects;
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
  /** What the runner holds for each fight move (from the hero's fight style), shown in its window. */
  private weapons = new Map<Action, Object3D>();
  private weapon?: Object3D; // the one out right now
  private weaponSlot?: Slot;
  private invert = 0; // real seconds of riso negative left
  private split = 0; // ink misregistration spike, decays
  private punchIn = 0; // camera push-in, decays
  private stage: Stage = { kind: "logo" };
  private clock = 0; // real seconds, for everything outside the run
  private snapCamera = true;
  private lastAnchor = 0; // world x the camera was following last frame
  private rebase = false; // the course changed under the camera: keep it where it is
  private anchors = new Map<string, Vector3>();
  private camX = 0;
  private projected = new Vector3();

  private constructor(private readonly riso: RisoRenderer) {
    this.three.add(new AmbientLight(0xfff1e6, 1.15));
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.top = 420;
    sc.bottom = -260;
    sc.near = 10;
    sc.far = 2400;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.6;
    this.three.add(this.sun, this.sun.target);
    this.three.add(this.camera);
    this.frameView();
  }

  /** Fit the camera and the shadows to the view's size (see layout.ts). */
  private frameView() {
    this.camera.aspect = view.w / view.gameH;
    this.camera.fov = (2 * Math.atan(view.gameH / 2 / CAM_DIST) * 180) / Math.PI;
    this.camera.updateProjectionMatrix();
    // the sun's shadows cover the view plus the far rows the perspective reveals
    const sc = this.sun.shadow.camera;
    sc.left = -(view.w / 2 + 295);
    sc.right = view.w / 2 + 395;
    sc.updateProjectionMatrix();
  }

  /** How far the camera centre sits ahead of the runner. */
  private get lead() {
    return (view.w / 2 - runnerScreenX()) * 1.02;
  }

  static async create(host: HTMLElement, pixelRatio: number): Promise<Scene> {
    const riso = new RisoRenderer(view.w, view.gameH, pixelRatio, PALETTES.city.spotB);
    host.appendChild(riso.canvas);
    return new Scene(riso);
  }

  /** The screen changed size (or density): refit the camera and the render targets. */
  resize(pixelRatio: number) {
    this.riso.setSize(view.w, view.gameH, Math.min(2.5, pixelRatio));
    this.frameView();
  }

  private get course(): Course {
    return this.courses[this.courses.length - 1];
  }

  /**
   * A fresh start: the city, today's logo and a course, with the runner sitting on the logo.
   * `worldSeed` picks the buildings, so a practice course can keep today's street.
   */
  load(map: DailyMap, worldSeed = map.date) {
    this.effects?.group.removeFromParent();
    for (const c of this.courses) c.dispose();
    this.courses = [];
    this.pal = PALETTES[map.biome];
    this.tex ??= makeTextures(this.pal);
    this.skins ??= new SkinBook(this.pal);
    const { pal, tex, skins } = this;
    this.three.background = null;
    this.riso.renderer.setClearColor(pal.sky);
    this.three.fog = new Fog(pal.sky, 1500, 3400);
    setOutlineFog(pal.sky, 1500, 3400);
    this.camera.clear();
    this.camera.add(makeSky(pal));
    this.makeRunner();

    const course = new Course(map, 0, LOGO_SEAT, pal, tex, skins);
    // the street stays as it is when only the course changes (practice from the menu)
    if (this.city?.seed !== worldSeed || !this.city.whole) {
      this.city?.dispose();
      this.city = new City(pal, tex, worldSeed, WORLD_LEFT);
      this.three.add(this.city.group);
    }
    this.city.extendTo(course.end);
    course.root.add(makeLogo(pal), makeDistrict(pal));
    const modes = makeSignpost(pal, "← modes");
    modes.position.x = MODES_SIGN_X;
    const back = makeSignpost(pal, "daily →");
    back.position.x = DISTRICT_X + 330;
    course.root.add(modes, back);
    this.addCourse(course);
    this.stage = { kind: "logo" };
    this.snapCamera = true;
  }

  /** Practice after a run: a new course that starts at the current scoreboard. */
  append(map: DailyMap) {
    const from = this.course;
    const seat = from.boardSeat;
    const course = new Course(map, from.origin + seat.x, { x: 0, y: seat.y, z: seat.z }, this.pal, this.tex, this.skins);
    this.city!.extendTo(course.end);
    // keep the course we're leaving (it's still on screen); drop any older ones
    while (this.courses.length > 1) this.courses.shift()!.dispose();
    this.addCourse(course);
    this.rebase = true;
  }

  private addCourse(course: Course) {
    this.three.add(course.root);
    this.courses.push(course);
    course.root.add(this.effects.group);
    this.effects.reset();
    this.fired.clear();
    this.prev = undefined;
    this.hideWeapon();
    this.invert = this.split = this.punchIn = this.shake = 0;
    this.camElev = 0;
    // places DOM labels pin themselves to (see anchorOnScreen)
    this.anchors.clear();
    const o = (x: number, y: number, z: number) => new Vector3(course.origin + x, y, z);
    if (course.start === LOGO_SEAT) {
      this.anchors.set("logo", o(LOGO_CENTER_X, LOGO_LIFT - 14, LOGO_SEAT.z + 73));
      this.anchors.set("modes-sign", o(MODES_SIGN_X, SIGN_PLANK_Y, -50));
      this.anchors.set("district-sign", o(DISTRICT_X + 330, SIGN_PLANK_Y, -50));
      for (const d of DISTRICT_DOORS) this.anchors.set(`door-${d.id}`, o(d.x, 16, -110));
    }
    this.anchors.set("board-sign", o(course.boardX + BOARD_SIGN_DX, SIGN_PLANK_Y, -50));
    this.anchors.set("board-typing", o(course.boardX + 40, 4, BOARD_Z + 30));
    // the results boards' text sits under each one (only its x is used)
    BOARD_ORDER.forEach((_, i) => this.anchors.set(`billboard-${i}`, o(course.billboardX(i), 0, BILLBOARD_Z)));
  }

  private makeRunner() {
    if (this.rig) return;
    const { pal } = this;
    this.rig = new Rig(pal);
    this.three.add(this.rig.root);
    // what the runner fights with, each only out during its move (see updateWeapon)
    for (const [action, make] of Object.entries(FIGHT_STYLES[pal.hero.fight].weapons)) {
      const w = make(pal);
      w.visible = false;
      this.rig.hold(w);
      this.weapons.set(action as Action, w);
    }
    // the look's scarf tails or cape simulate in world space
    for (const a of this.rig.attachments) this.three.add(a.group);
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
      sound: (id, opts) => audio.play(id, opts),
    };
  }

  // ---------- stages (driven by main.ts) ----------

  /** Sit on the logo (the start menu). */
  toLogo() {
    this.stage = { kind: "logo" };
  }

  /** Pan over to the modes district (or back to the logo). */
  toModes(on: boolean) {
    this.stage = { kind: on ? "modes" : "logo" };
  }

  /** Stand up on the seat, ready to jump off when the run starts. */
  rise() {
    this.stage = { kind: "rise", since: this.clock };
  }

  run() {
    this.course.reset();
    this.stage = { kind: "run" };
  }

  /** The run is over: slow down, catch breath, hop up onto the scoreboard showing `paint`. */
  finish(paint: BoardPaint) {
    this.course.board.paint(paint);
    this.stage = { kind: "finish", since: this.clock };
  }

  /** Straight to sitting on the scoreboard (coming back after today's run). */
  toBoard(paint: BoardPaint) {
    this.course.board.paint(paint);
    this.stage = { kind: "board" };
    this.snapCamera = true;
  }

  /** Paint the results boards down the street from the scoreboard with this run's report. */
  paintBillboards(report: TypingReport) {
    const course = this.course;
    if (!course.billboards.length) {
      course.billboards = BOARD_ORDER.map((_, i) => {
        const b = makeBillboard(this.pal);
        b.group.position.x = course.billboardX(i);
        course.root.add(b.group);
        return b;
      });
    }
    BOARD_ORDER.forEach((kind, i) => course.billboards[i].paint(kind, report));
  }

  /** Pan to the i-th results board, or back to the scoreboard (null). The runner stays seated. */
  toBillboard(i: number | null) {
    this.stage = { kind: "board", billboard: i ?? undefined };
  }

  /** Where the camera is looking (world x), without shake. */
  get cameraX() {
    return this.camX;
  }

  /** Where the camera is heading for the current stage (world x); runs follow the runner. */
  get cameraGoalX() {
    return this.course.origin + this.stageCenter(this.stage, this.course);
  }

  /** What the camera centres on around the run: the logo, the modes district, the scoreboard. */
  private stageCenter(stage: Stage, course: Course): number {
    if (stage.kind === "modes") return DISTRICT_X;
    if (stage.kind === "board" && stage.billboard !== undefined) return course.billboardX(stage.billboard);
    if (stage.kind === "finish" || stage.kind === "board") return course.boardX + 40;
    return LOGO_CENTER_X;
  }

  /**
   * Where a named place in the world is on screen (game-view pixels), or null if it's more
   * than `margin` px off it.
   */
  anchorOnScreen(name: string, margin = 40): { x: number; y: number } | null {
    const at = this.anchors.get(name);
    if (!at) return null;
    const v = this.projected.copy(at).project(this.camera);
    const x = ((v.x + 1) / 2) * view.w;
    const y = ((1 - v.y) / 2) * view.gameH;
    if (v.z > 1 || x < -margin || x > view.w + margin || y < -margin || y > view.gameH + margin) return null;
    return { x, y };
  }

  /**
   * Free what's well out of sight behind the camera: the city's old chunks, and the course
   * we came from.
   */
  private dropPassed(camX: number) {
    this.city?.dropBefore(camX);
    if (this.courses.length < 2) return;
    const prev = this.courses[0];
    if (camX > prev.end + 1200) this.courses.shift()!.dispose();
  }

  // ---------- events from the session ----------

  onCrash(slot: Slot) {
    const o = this.course.obstacles[slot.index];
    if (o && o.debris.length) {
      o.group.visible = false;
      audio.play("crash");
      this.effects.crash(slot.x, slot.elev, o.debris, slot.elev);
      this.shake = 0.3;
    } else {
      this.move(slot).fx.impact?.(this.fx, slot);
    }
  }

  onAction(slot: Slot) {
    this.effects.dust(RUN_SPEED * slot.t2, slot.elev, 4, 0.8);
    const sound = this.move(slot).fx.sound;
    if (sound) audio.play(sound);
  }

  // ---------- the frame ----------

  update(session: Session, realDt: number, gameDt: number) {
    const course = this.course;
    if (!course) return;
    this.session = session;
    this.clock += realDt;
    const { stage } = this;
    const running = stage.kind === "run";
    const baseX = RUN_SPEED * session.gameT;

    // the runner: pose and place (course space), turned to the camera when sitting
    let pose: Pose;
    let x: number;
    let y: number;
    let z = 0;
    let yaw = YAW;
    let ground = 0;
    let m: Motion | undefined;
    if (running) {
      m = motionAt(session);
      const before = this.phase;
      this.phase += gameDt * STRIDE_HZ;
      // a footstep every half stride while running; one thud landing off the seat
      if (m.kind === "run" && session.gameT > HOP_DUR && Math.floor(this.phase * 2) !== Math.floor(before * 2)) {
        audio.play("step", { gain: 0.45, pitch: 0.9 + Math.random() * 0.2 });
      }
      const landAt = HOP_DUR * 0.84;
      if (session.gameT >= landAt && session.gameT - gameDt < landAt) audio.play("land", { gain: 0.7 });
      const ev = evaluate(m, this.phase, session.gameT, (slot) => this.move(slot).anim);
      pose = ev.pose;
      x = baseX + pose.x;
      // keep feet out of the floor while running
      const sink = m.kind === "run" ? Math.min(0, lowestSole(pose)) : 0;
      y = ev.baseElev + pose.y - sink;
      ground = m.kind === "run" ? m.elev : m.slot.toElev;
      if (session.gameT < HOP_DUR) {
        // hop off the seat into the run
        const f = session.gameT / HOP_DUR;
        const hop = hopDownPose(f);
        const w = smoothstep((f - 0.86) / 0.14);
        pose = lerpPose(hop, pose, w);
        y = lerp(hopDownY(f, course.start.y, hop), y, w);
        z = lerp(course.start.z, 0, smoothstep(f / 0.8));
      }
    } else if (stage.kind === "rise") {
      const f = smoothstep((this.clock - stage.since) / RISE_DUR);
      const seat = course.start;
      pose = lerpPose(sitPose(this.clock), CROUCH, f);
      [x, y, z] = [seat.x, seat.y + pose.y, seat.z];
      yaw = lerp(SEAT_YAW, YAW, f);
    } else if (stage.kind === "finish") {
      ({ pose, x, y, z, yaw } = this.finishing(course, this.clock - stage.since, realDt));
    } else {
      const seat = stage.kind === "board" ? course.boardSeat : course.start;
      pose = sitPose(this.clock);
      [x, y, z] = [seat.x, seat.y + pose.y, seat.z];
      yaw = SEAT_YAW;
    }
    const px = course.origin + x;
    this.rig.setYaw(yaw);
    this.rig.apply(pose, px, y, z);

    // a move can take the runner out of sight for a moment (the strike's blink)
    const hidden = m?.kind === "action" ? this.move(m.slot).anim.hidden : undefined;
    const blink = !!hidden && m!.kind === "action" && m!.p > hidden[0] && m!.p < hidden[1];
    this.rig.root.visible = !blink;
    const dt = running ? gameDt : realDt;
    this.rig.updateAttachments(dt, !blink);
    if (running) {
      this.updateWeapon(session);
      this.moveEffects(m!, x, ground, gameDt);
    } else {
      this.hideWeapon();
    }

    this.updateCamera(stage, course, baseX, pose, y, ground, m, realDt, gameDt);

    for (const o of course.obstacles) if (o?.spin) o.spin.rotation.z -= gameDt * 14;
    // enemies stand where they wait even before the run (off to the right of the logo)
    for (const e of course.enemies) e.update(session, this.fx, gameDt);
    this.effects.update(dt);

    this.invert = Math.max(0, this.invert - realDt);
    this.split = Math.max(0, this.split - realDt * 2.5);
    this.riso.render(this.three, this.camera, running ? session.slowness : 0, this.invert > 0 ? 1 : 0, this.split);
  }

  /** The run-out: slow to a stop, hands on knees, then hop up and sit on the scoreboard. */
  private finishing(course: Course, t: number, realDt: number) {
    const xEnd = RUN_SPEED * course.map.endT;
    const hopAt = SLOW_DUR + CATCH_BREATH;
    if (t < SLOW_DUR) {
      // decelerate evenly; the stride slows with the speed
      const k = 1 - t / SLOW_DUR;
      this.phase += realDt * STRIDE_HZ * k;
      const x = xEnd + RUN_SPEED * (t - (t * t) / (2 * SLOW_DUR));
      const pose = lerpPose(runPose(this.phase, 0), breathePose(this.clock), smoothstep((t - SLOW_DUR + 0.2) / 0.2));
      return { pose, x, y: pose.y, z: 0, yaw: YAW };
    }
    if (t < hopAt) {
      const pose = breathePose(this.clock);
      return { pose, x: course.stopX, y: pose.y, z: 0, yaw: YAW };
    }
    const f = Math.min(1, (t - hopAt) / HOP_UP_DUR);
    if (f >= 1) {
      // seated on the scoreboard: the score's little fanfare
      this.stage = { kind: "board" };
      audio.play("fanfare");
    }
    const seat = course.boardSeat;
    const pose = lerpPose(hopUpPose(f), sitPose(this.clock), smoothstep((f - 0.86) / 0.14));
    const move = smoothstep((f - 0.3) / 0.55);
    return {
      pose,
      x: lerp(course.stopX, seat.x, move),
      y: hopUpY(f, seat.y, pose),
      z: lerp(0, seat.z, move),
      yaw: lerp(YAW, SEAT_YAW, smoothstep((f - 0.4) / 0.5)),
    };
  }

  /** One-shot beats, landing dust and trails for the move underway (course space). */
  private moveEffects(m: Motion, x: number, ground: number, gameDt: number) {
    if (m.kind !== "run") {
      const mfx = this.move(m.slot).fx;
      for (const b of (m.kind === "action" ? mfx.beats : mfx.crashBeats) ?? []) {
        const key = `${m.kind}:${m.slot.index}:${b.p}`;
        if (m.p >= b.p && !this.fired.has(key)) {
          this.fired.add(key);
          b.fire(this.fx, m.slot, x, ground);
        }
      }
    }
    // landing dust when a move hands back to running
    if (this.prev && this.prev.kind !== "run" && m.kind === "run") this.effects.dust(x, m.elev, 5, 0.8);
    const trail = m.kind === "action" ? this.move(m.slot).fx.trail : undefined;
    if (m.kind === "action" && trail && m.p > trail.p0 && m.p < trail.p1) {
      this.trailT += gameDt;
      if (this.trailT > trail.every) {
        this.trailT = 0;
        this.trailFoot = !this.trailFoot;
        const foot = this.rig.footAnchor(this.footPos, this.trailFoot);
        foot.x -= this.course.origin;
        trail.fire(this.fx, m.slot, x, foot);
      }
    }
    this.prev = m;
  }

  /**
   * During a run the camera follows the timeline exactly and eases the runner's own offset
   * and height. Around the run it eases over to whatever the stage is about (the logo, the
   * modes district, the scoreboard).
   */
  private updateCamera(
    stage: Stage,
    course: Course,
    baseX: number,
    pose: Pose,
    y: number,
    ground: number,
    m: Motion | undefined,
    realDt: number,
    gameDt: number,
  ) {
    const anchorX = course.origin + baseX;
    if (this.rebase) {
      // a new course took over: keep the camera exactly where it was
      this.camOffset += this.lastAnchor - anchorX;
      this.rebase = false;
    }
    this.lastAnchor = anchorX;

    let target: number;
    let elevTarget = 0;
    let ease: number;
    if (stage.kind === "run") {
      ease = 1 - Math.exp(-6 * Math.max(gameDt, realDt * 0.25));
      // some moves jump the runner ahead (the strike's blink): the camera holds its pace
      const hold = m?.kind === "action" && this.move(m.slot).anim.holdCamera;
      target = hold ? 0 : pose.x;
      // after the hop off the seat, ease from wherever the menu had the camera
      if (this.session!.gameT < HOP_DUR) ease = Math.min(ease, 1 - Math.exp(-3 * realDt));
      elevTarget = Math.max(0, Math.min(y - 42, Math.max(ground, y - pose.y)));
    } else {
      target = this.stageCenter(stage, course) - baseX - this.lead;
      ease = 1 - Math.exp(-3 * realDt);
    }
    if (this.snapCamera || reduceMotion()) {
      ease = 1;
      this.snapCamera = false;
    }
    this.camOffset += (target - this.camOffset) * ease;
    // never let a stalled runner drift off the left edge
    if (stage.kind === "run") this.camOffset = Math.min(this.camOffset, pose.x + 25);
    this.camElev += (elevTarget * 0.7 - this.camElev) * ease;

    this.shake = Math.max(0, this.shake - realDt);
    const amp = this.shake * 22;
    const camX = anchorX + this.camOffset + this.lead;
    this.camX = camX;
    this.dropPassed(camX);
    // punch-in towards the action, easing back out
    this.punchIn = Math.max(0, this.punchIn - realDt * 2.2);
    const dist = CAM_DIST * (1 - 0.14 * smoothstep(this.punchIn));
    // a taller view keeps the street where it was and shows more sky above
    const lift = (view.gameH - GAME_H) / 2 + this.camElev;
    this.camera.position.set(camX + (Math.random() - 0.5) * amp, CAM_Y + lift + (Math.random() - 0.5) * amp, dist);
    this.camera.lookAt(camX, LOOK_Y + lift, 0);
    this.camera.updateMatrixWorld();
    this.sun.position.set(camX - 420, 760, 620);
    this.sun.target.position.set(camX, 0, 0);
  }

  /**
   * The runner's weapon for a fight move (if the fight style gives one) pops into the hand
   * in a flash of ink when the word appears (t1) and dissolves after the move; a missed word
   * makes it fizzle out at t2 instead.
   */
  private updateWeapon(session: Session) {
    const t = session.gameT;
    const { map, origin } = this.course;
    let out: Slot | undefined;
    for (const s of map.slots) {
      if (!ACTIONS[s.action].fight) continue;
      const missed = session.runs[s.index].state === "missed";
      if (t >= s.t1 && t < (missed ? s.t2 : s.t2 + s.actionDur * 0.9)) out = s;
    }
    const next = out && this.weapons.get(out.action);
    if (next !== this.weapon) {
      const shown = this.weapon ?? next!;
      const at = shown.getWorldPosition(this.anchor);
      const fizzle = !next && this.weaponSlot && session.runs[this.weaponSlot.index].state === "missed";
      this.effects.ink(at.x - origin, at.y, fizzle ? 10 : 6, fizzle ? 1.3 : 0.8);
      if (fizzle) this.effects.text(at.x - origin + 10, at.y + 50, "FZZT");
      if (this.weapon) this.weapon.visible = false;
      this.weapon = next;
    }
    this.weaponSlot = out ?? this.weaponSlot;
    if (this.weapon) this.weapon.visible = this.rig.root.visible;
  }

  private hideWeapon() {
    if (this.weapon) this.weapon.visible = false;
    this.weapon = undefined;
  }

  /** How a slot's move is done by this hero (see fightStyles.ts). */
  private move(slot: Slot) {
    return moveVersion(this.pal.hero.fight, slot);
  }
}

/**
 * Remove a tree and free what it owns on the GPU: geometry, and materials made for it.
 * Textures are left alone; most are shared (skins, palettes) and freed with their owner.
 */
function disposeTree(root: Object3D) {
  root.parent?.remove(root);
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    o.geometry.dispose();
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      // textures made for one object (a sign's lettering) go with it; shared ones stay
      const map = (m as { map?: Texture | null }).map;
      if (map?.userData.owned) map.dispose();
      m.dispose();
    }
  });
}
