import {
  CanvasTexture,
  Group,
  Mesh,
  MeshToonMaterial,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  type Object3D,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { createRng } from "../engine/rng";
import { css, outlineMaterial, toon } from "./materials";
import type { Palette } from "./palette";

type Particle = {
  obj: Object3D;
  vx: number;
  vy: number;
  vz: number;
  spin: number;
  gravity: number;
  grow: number;
  floor: number;
  life: number;
  maxLife: number;
  kind: "puff" | "debris" | "text" | "spark" | "flash";
  baseScale: number;
  /** Flash sprites: size, and how they grow over their life (pop = quick overshoot). */
  w?: number;
  h?: number;
  growTo?: number;
};

/** Painted marks for one-shot flashes (see Effects.flash). */
type Mark = "glint" | "speed" | "slash" | "streak";

const CRASH_WORDS = ["POW!", "BONK!", "OOF!", "WHAM!", "THUD!", "SPLAT!"];
const puffGeo = new SphereGeometry(1, 14, 10);

/** World-space particles: dust puffs, debris and comic lettering. Advanced in game time. */
export class Effects {
  readonly group = new Group();
  private parts: Particle[] = [];
  private rng = createRng(4242);
  private words = new Map<string, CanvasTexture>();
  private marks = new Map<Mark, CanvasTexture>();
  private sparkGeo = new RoundedBoxGeometry(9, 2.2, 2.2, 1, 0.8);

  constructor(private readonly pal: Palette) {}

  reset() {
    for (const p of this.parts) this.dispose(p);
    this.parts = [];
  }

  private dispose(p: Particle) {
    this.group.remove(p.obj);
    if (p.kind === "flash" || p.kind === "text") (p.obj as Sprite).material.dispose();
    if (p.kind === "puff") {
      const m = p.obj as Mesh;
      (m.material as MeshToonMaterial).dispose();
      ((m.children[0] as Mesh).material as ShaderMaterial).dispose();
    }
  }

  private add(obj: Object3D, p: Omit<Particle, "obj" | "life" | "baseScale">) {
    this.group.add(obj);
    this.parts.push({ obj, life: 0, baseScale: obj.scale.x, ...p });
  }

  private puff(x: number, y: number, z: number, r: number, color: number) {
    const mat = toon(color, undefined, { transparent: true });
    const m = new Mesh(puffGeo, mat);
    const shell = new Mesh(puffGeo, outlineMaterial(0.08, this.pal.ink, 0.999));
    m.add(shell);
    m.position.set(x, y, z);
    m.scale.setScalar(r);
    return m;
  }

  /** Small kicks of dust at the feet. */
  dust(x: number, y: number, count: number, spread = 1) {
    const { rng, pal } = this;
    for (let i = 0; i < count; i++) {
      const m = this.puff(x + (rng.next() - 0.5) * 16 * spread, y + 3, (rng.next() - 0.5) * 20, 4 + rng.next() * 5 * spread, rng.next() < 0.5 ? pal.paper : pal.paperDark);
      this.add(m, {
        vx: (rng.next() - 0.6) * 90 * spread,
        vy: 20 + rng.next() * 50 * spread,
        vz: (rng.next() - 0.5) * 60,
        spin: 0,
        gravity: -40,
        grow: 1.2,
        floor: -1e9,
        maxLife: 0.35 + rng.next() * 0.3,
        kind: "puff",
      });
    }
  }

  /** Scuffs where a foot strikes a wall: little puffs at the foot, kicking off the wall. */
  scuff(x: number, y: number, z: number) {
    const { rng, pal } = this;
    for (let i = 0; i < 2; i++) {
      const m = this.puff(x + (rng.next() - 0.5) * 6, y + (rng.next() - 0.5) * 6, z, 3 + rng.next() * 3, rng.next() < 0.5 ? pal.paper : pal.paperDark);
      this.add(m, {
        vx: -30 - rng.next() * 40,
        vy: -10 + rng.next() * 20,
        vz: 30 + rng.next() * 30, // out from the wall, towards the camera
        spin: 0,
        gravity: -60,
        grow: 1.1,
        floor: -1e9,
        maxLife: 0.3 + rng.next() * 0.2,
        kind: "puff",
      });
    }
  }

  /** A big cartoon cloud, e.g. to hide a scramble. */
  cloud(x: number, y: number, size = 1) {
    const { rng, pal } = this;
    for (let i = 0; i < 16; i++) {
      const color = [pal.paper, pal.paperDark, pal.spotB, pal.paper][i % 4];
      const m = this.puff(x + (rng.next() - 0.5) * 60 * size, y + rng.next() * 70 * size, 10 + (rng.next() - 0.2) * 50, (12 + rng.next() * 14) * size, color);
      this.add(m, {
        vx: (rng.next() - 0.5) * 160,
        vy: 30 + rng.next() * 120,
        vz: rng.next() * 60,
        spin: 0,
        gravity: -60,
        grow: 0.9,
        floor: -1e9,
        maxLife: 0.55 + rng.next() * 0.35,
        kind: "puff",
      });
    }
  }

  /** Blade-on-blade sparks flying out from a point; `big` for a perfect deflect. */
  sparks(x: number, y: number, count: number, big = 1) {
    const { rng, pal } = this;
    const hot = toon(pal.spotA);
    const white = toon(0xffffff);
    for (let i = 0; i < count; i++) {
      const m = new Mesh(this.sparkGeo, i % 3 === 0 ? white : hot);
      m.add(new Mesh(this.sparkGeo, outlineMaterial(0.6, pal.ink)));
      m.position.set(x, y, 20 + (rng.next() - 0.5) * 20);
      const a = rng.next() * Math.PI * 2;
      const v = (180 + rng.next() * 320) * big;
      m.scale.setScalar(0.7 + rng.next() * 0.8 * big);
      this.add(m, {
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v + 60,
        vz: (rng.next() - 0.5) * 120,
        spin: 0,
        gravity: -700,
        grow: 0,
        floor: -1e9,
        maxLife: 0.3 + rng.next() * 0.25,
        kind: "spark",
      });
    }
  }

  /** Little puffs of ink, e.g. where a weapon appears or fizzles out. */
  ink(x: number, y: number, count: number, size = 1) {
    const { rng, pal } = this;
    for (let i = 0; i < count; i++) {
      const color = i % 3 === 2 ? pal.spotB : pal.ink;
      const m = this.puff(x + (rng.next() - 0.5) * 14 * size, y + (rng.next() - 0.5) * 14 * size, 24, (2.5 + rng.next() * 3.5) * size, color);
      const a = rng.next() * Math.PI * 2;
      this.add(m, {
        vx: Math.cos(a) * 70 * size,
        vy: Math.sin(a) * 70 * size + 20,
        vz: 0,
        spin: 0,
        gravity: 0,
        grow: 0.6,
        floor: -1e9,
        maxLife: 0.25 + rng.next() * 0.2,
        kind: "puff",
      });
    }
  }

  /** A ninja's smoke bomb: a cloud of ink and paper. */
  smoke(x: number, y: number) {
    const { rng, pal } = this;
    for (let i = 0; i < 18; i++) {
      const color = [pal.muted, pal.paperDark, pal.ink, pal.muted][i % 4];
      const m = this.puff(x + (rng.next() - 0.5) * 50, y + rng.next() * 80, 10 + (rng.next() - 0.2) * 40, 10 + rng.next() * 14, color);
      this.add(m, {
        vx: (rng.next() - 0.5) * 120,
        vy: 20 + rng.next() * 90,
        vz: rng.next() * 40,
        spin: 0,
        gravity: -30,
        grow: 1.1,
        floor: -1e9,
        maxLife: 0.6 + rng.next() * 0.4,
        kind: "puff",
      });
    }
  }

  /**
   * A painted mark that pops and fades: a glint on a blade, speed lines bursting out of a
   * clash, a slash across the screen, or motion streaks. `angle` rotates it on screen.
   */
  flash(mark: Mark, x: number, y: number, w: number, h: number, life: number, angle = 0, growTo = 1.15) {
    const s = new Sprite(new SpriteMaterial({ map: this.markTexture(mark), transparent: true, depthTest: false }));
    s.renderOrder = 9;
    s.position.set(x, y, 50);
    s.material.rotation = angle;
    s.scale.set(w, h, 1);
    this.add(s, { vx: 0, vy: 0, vz: 0, spin: 0, gravity: 0, grow: 0, floor: -1e9, maxLife: life, kind: "flash", w, h, growTo });
  }

  private markTexture(mark: Mark) {
    let t = this.marks.get(mark);
    if (t) return t;
    const c = document.createElement("canvas");
    const ctx = c.getContext("2d")!;
    const ink = css(this.pal.ink);
    const hot = css(this.pal.spotA);
    const rng = createRng(mark);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (mark === "glint") {
      // a four-point star with an ink rim
      c.width = c.height = 128;
      const star = (r: number, k: number) => {
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          const rr = i % 2 === 0 ? r : r * k;
          ctx.lineTo(64 + Math.sin(a) * rr, 64 - Math.cos(a) * rr);
        }
        ctx.closePath();
      };
      star(60, 0.16);
      ctx.fillStyle = ink;
      ctx.fill();
      star(50, 0.12);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
    } else if (mark === "speed") {
      // radial ink strokes around an empty centre
      c.width = c.height = 512;
      for (let i = 0; i < 46; i++) {
        const a = rng.next() * Math.PI * 2;
        const r0 = 120 + rng.next() * 70;
        const r1 = 230 + rng.next() * 26;
        const wdt = 3 + rng.next() * 7;
        ctx.strokeStyle = i % 5 === 0 ? css(this.pal.spotB) : ink;
        ctx.lineWidth = wdt;
        ctx.beginPath();
        ctx.moveTo(256 + Math.cos(a) * r0, 256 + Math.sin(a) * r0);
        ctx.lineTo(256 + Math.cos(a) * r1, 256 + Math.sin(a) * r1);
        ctx.stroke();
      }
    } else if (mark === "slash") {
      // a long tapered cut: ink edge, white core, hot centre line
      c.width = 1024;
      c.height = 64;
      const blade = (half: number, color: string) => {
        ctx.beginPath();
        ctx.moveTo(8, 32);
        ctx.quadraticCurveTo(512, 32 - half, 1016, 32);
        ctx.quadraticCurveTo(512, 32 + half, 8, 32);
        ctx.fillStyle = color;
        ctx.fill();
      };
      blade(30, ink);
      blade(20, "#ffffff");
      blade(6, hot);
    } else {
      // horizontal motion streaks, thick in the middle
      c.width = 512;
      c.height = 128;
      for (let i = 0; i < 14; i++) {
        const y = 14 + rng.next() * 100;
        const x0 = rng.next() * 160;
        const x1 = 300 + rng.next() * 200;
        ctx.strokeStyle = i % 4 === 0 ? css(this.pal.spotB) : ink;
        ctx.lineWidth = 2 + (1 - Math.abs(y - 64) / 64) * 6;
        ctx.beginPath();
        ctx.moveTo(x0, y);
        ctx.lineTo(x1, y);
        ctx.stroke();
      }
    }
    t = new CanvasTexture(c);
    t.colorSpace = SRGBColorSpace;
    this.marks.set(mark, t);
    return t;
  }

  crash(x: number, y: number, debris: number[], floor: number) {
    const { rng, pal } = this;
    this.cloud(x, y + 10, 0.9);
    for (let i = 0; i < 10 && debris.length; i++) {
      const s = 5 + rng.next() * 9;
      const m = new Mesh(new RoundedBoxGeometry(s, s * (0.4 + rng.next() * 0.8), s * 0.8, 1, 1), toon(debris[i % debris.length]));
      m.add(new Mesh(m.geometry, outlineMaterial(0.9, pal.ink)));
      m.position.set(x + (rng.next() - 0.5) * 30, y + 20 + rng.next() * 30, (rng.next() - 0.5) * 50);
      m.castShadow = true;
      this.add(m, {
        vx: 40 + rng.next() * 240,
        vy: 160 + rng.next() * 240,
        vz: (rng.next() - 0.3) * 200,
        spin: (rng.next() - 0.5) * 16,
        gravity: -900,
        grow: 0,
        floor,
        maxLife: 1.3,
        kind: "debris",
      });
    }
    this.text(x + 16, y + 110);
  }

  text(x: number, y: number, word = this.rng.pick(CRASH_WORDS), size = 1) {
    const tex = this.wordTexture(word);
    const s = new Sprite(new SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    s.renderOrder = 10;
    s.position.set(x, y, 60);
    s.material.rotation = (this.rng.next() - 0.5) * 0.4;
    s.scale.set(130 * size, 65 * size, 1);
    this.add(s, { vx: 20, vy: 30, vz: 0, spin: 0, gravity: 0, grow: 0, floor: -1e9, maxLife: 0.85, kind: "text", w: 130 * size, h: 65 * size });
  }

  private wordTexture(word: string) {
    let t = this.words.get(word);
    if (!t) {
      const c = document.createElement("canvas");
      c.width = 512;
      c.height = 256;
      const ctx = c.getContext("2d")!;
      ctx.font = "150px 'Lilita One', 'Arial Black', sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineJoin = "round";
      ctx.lineWidth = 26;
      ctx.strokeStyle = css(this.pal.ink);
      ctx.fillStyle = css(this.pal.spotB);
      ctx.strokeText(word, 268, 140);
      ctx.fillText(word, 268, 140);
      ctx.strokeText(word, 256, 128);
      ctx.fillStyle = css(this.pal.spotA);
      ctx.fillText(word, 256, 128);
      t = new CanvasTexture(c);
      t.colorSpace = SRGBColorSpace;
      this.words.set(word, t);
    }
    return t;
  }

  update(dt: number) {
    const alive: Particle[] = [];
    for (const p of this.parts) {
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.dispose(p);
        continue;
      }
      const k = p.life / p.maxLife;
      p.vy += p.gravity * dt;
      p.obj.position.x += p.vx * dt;
      p.obj.position.y += p.vy * dt;
      p.obj.position.z += p.vz * dt;
      if (p.kind === "debris" && p.obj.position.y < p.floor + 3) {
        p.obj.position.y = p.floor + 3;
        p.vy = Math.abs(p.vy) * 0.35;
        p.vx *= 0.6;
        p.spin *= 0.5;
      }
      p.obj.rotation.z += p.spin * dt;
      p.obj.rotation.x += p.spin * 0.6 * dt;
      if (p.kind === "puff") {
        p.obj.scale.setScalar(p.baseScale * (1 + p.grow * k));
        const fade = 1 - Math.max(0, (k - 0.45) / 0.55);
        const m = p.obj as Mesh;
        (m.material as MeshToonMaterial).opacity = fade;
        ((m.children[0] as Mesh).material as ShaderMaterial).uniforms.uOpacity.value = fade;
      } else if (p.kind === "spark") {
        p.obj.rotation.z = Math.atan2(p.vy, p.vx);
        p.obj.scale.x = p.baseScale * (1 - k);
      } else if (p.kind === "flash") {
        const pop = k < 0.15 ? 0.6 + (k / 0.15) * 0.4 : 1 + (p.growTo! - 1) * ((k - 0.15) / 0.85);
        p.obj.scale.set(p.w! * pop, p.h! * pop, 1);
        (p.obj as Sprite).material.opacity = 1 - Math.max(0, (k - 0.5) / 0.5);
      } else if (p.kind === "text") {
        const pop = k < 0.18 ? 0.3 + (k / 0.18) * 1.0 : k < 0.28 ? 1.3 - ((k - 0.18) / 0.1) * 0.3 : 1;
        p.obj.scale.set(p.w! * pop, p.h! * pop, 1);
        (p.obj as Sprite).material.opacity = 1 - Math.max(0, (k - 0.6) / 0.4);
      } else if (k > 0.8) {
        p.obj.scale.setScalar(1 - (k - 0.8) / 0.2);
      }
      alive.push(p);
    }
    this.parts = alive;
  }
}
