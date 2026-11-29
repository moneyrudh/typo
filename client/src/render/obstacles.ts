import {
  BackSide,
  BoxGeometry,
  CircleGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  type Material,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { OBSTACLES, PLATFORM_H } from "../game/actions";
import type { Ground, ObstacleKind, Platform } from "../game/types";
import { segmentsFor } from "../content/skins";
import { canvasTexture, css, inked, speckle, toon, type Textures } from "./materials";
import type { Palette } from "./palette";
import type { SkinBook } from "./skins";

// 3D obstacles, built from primitives in world units with the origin at the bottom-centre
// on the ground. Obstacles that span the path (rails, barriers, beams) run along z so they
// read as real objects crossing the runner's lane. Shapes are fixed; `skin` picks the look.

const LINE = 2;

export type ObstacleView = { group: Group; debris: number[]; spin?: Object3D };

/** A box with a slightly larger back-face shell, which outlines hard edges cleanly. */
export function inkBox(w: number, h: number, d: number, mat: Material | Material[], ink: number, t = LINE): Mesh {
  const m = new Mesh(new BoxGeometry(w, h, d), mat);
  m.castShadow = true;
  m.receiveShadow = true;
  const shell = new Mesh(new BoxGeometry(w + t * 2, h + t * 2, d + t * 2), inkShell(ink));
  shell.name = "outline";
  m.add(shell);
  return m;
}

const shells = new Map<number, MeshBasicMaterial>();
function inkShell(ink: number) {
  let m = shells.get(ink);
  if (!m) {
    m = new MeshBasicMaterial({ color: ink, side: BackSide });
    shells.set(ink, m);
  }
  return m;
}

function rod(r: number, len: number, mat: ReturnType<typeof toon>, ink: number, t = 1.4) {
  return inked(new CylinderGeometry(r, r, len, 10), mat, t, ink);
}

/** What a builder gets: a fresh group to fill, plus everything it might need. */
type BuildCtx = {
  g: Group;
  skin: number;
  pal: Palette;
  ink: number;
  tex: Textures;
  skins: SkinBook;
  /** Ground height the obstacle stands on (walls reach down to the street). */
  elev: number;
};

/**
 * One builder per obstacle that is an object of its own. Terrain (walls, edges, gaps) is
 * drawn with the platforms, and enemies by render/enemy.ts, so they have none.
 */
const BUILDERS: Partial<Record<ObstacleKind, (c: BuildCtx) => ObstacleView>> = {
  crate({ g, skin, ink, skins }) {
    const look = skins.crate(skin);
    const mat = toon(0xffffff, look.tex);
    const box = inked(new RoundedBoxGeometry(48, 48, 48, 2, 3), mat, LINE, ink);
    box.position.y = 24;
    box.rotation.y = 0.12;
    g.add(box);
    const back = inked(new RoundedBoxGeometry(40, 40, 40, 2, 3), mat, LINE, ink);
    back.position.set(-10, 20, -46);
    back.rotation.y = -0.3;
    g.add(back);
    return { group: g, debris: look.debris };
  },
  barrier({ g, skin, pal, ink, skins }) {
    const spec = OBSTACLES.barrier;
    const look = skins.barrier(skin);
    const board = inked(new RoundedBoxGeometry(8, 18, 110, 2, 2), toon(0xffffff, look.tex), LINE, ink);
    board.position.y = spec.height - 9;
    g.add(board);
    const legMat = toon(pal.paper);
    for (const z of [-44, 44]) {
      for (const dir of [-1, 1]) {
        const leg = rod(2.4, spec.height + 4, legMat, ink);
        leg.position.set(dir * 8, spec.height / 2 - 1, z);
        leg.rotation.z = dir * 0.32;
        g.add(leg);
      }
    }
    const light = inked(new RoundedBoxGeometry(6, 6, 6, 2, 2), toon(pal.spotA), 1.2, ink);
    light.position.set(0, spec.height + 4, 44);
    g.add(light);
    return { group: g, debris: [look.colors[1], look.colors[0], pal.ink] };
  },
  acunit({ g, pal, ink, tex }) {
    const body = inked(new RoundedBoxGeometry(58, 46, 48, 2, 4), toon(0xffffff, tex.grille), LINE, ink);
    body.position.y = 27;
    g.add(body);
    const fan = new Mesh(new CircleGeometry(17, 24), toon(0xffffff, tex.fan));
    fan.position.set(-6, 27, 24.4);
    g.add(fan);
    const blades = new Group();
    for (let i = 0; i < 3; i++) {
      const b = new Mesh(new BoxGeometry(3, 14, 1), toon(pal.metal));
      b.position.y = 7;
      const arm = new Object3D();
      arm.rotation.z = (i * Math.PI * 2) / 3;
      arm.add(b);
      blades.add(arm);
    }
    blades.position.set(-6, 27, 25);
    g.add(blades);
    for (const x of [-22, 22]) {
      const foot = inked(new RoundedBoxGeometry(8, 5, 44, 1, 1.5), toon(pal.metalDark), 1.2, ink);
      foot.position.set(x, 2.5, 0);
      g.add(foot);
    }
    return { group: g, debris: [pal.metal, pal.metalDark, pal.ink], spin: blades };
  },
  beam({ g, skin, pal, ink, skins }) {
    const spec = OBSTACLES.beam;
    const u = spec.underside!;
    const color = skins.beam(skin);
    const mat = toon(color);
    const len = 170;
    const top = inkBox(18, 4, len, mat, ink);
    top.position.y = u + 18;
    const web = inkBox(5, 14, len, mat, ink);
    web.position.y = u + 9;
    const bottom = inkBox(18, 4, len, mat, ink);
    bottom.position.y = u + 2;
    g.add(top, web, bottom);
    for (const z of [-60, 60]) {
      const cable = rod(1.1, 600, toon(pal.ink), ink, 0.6);
      cable.position.set(0, u + 20 + 300, z);
      g.add(cable);
    }
    return { group: g, debris: [color, pal.ink] };
  },
  sign({ g, skin, pal, ink, skins }) {
    const spec = OBSTACLES.sign;
    const u = spec.underside!;
    const look = skins.sign(skin);
    const board = inked(new RoundedBoxGeometry(84, 28, 4, 2, 1.5), toon(look.board), LINE, ink);
    board.position.y = u + 14;
    g.add(board);
    const face = new Mesh(new PlaneGeometry(80, 25), toon(0xffffff, look.tex));
    face.position.set(0, u + 14, 2.2);
    g.add(face);
    for (const x of [-30, 30]) {
      const chain = rod(1, 600, toon(pal.metalDark), ink, 0.6);
      chain.position.set(x, u + 28 + 300, 0);
      g.add(chain);
    }
    return { group: g, debris: [look.board, pal.ink] };
  },
  railing({ g, skin, pal, ink, skins }) {
    const spec = OBSTACLES.railing;
    const color = skins.railing(skin);
    const mat = toon(color);
    for (const z of [-52, 0, 52]) {
      const post = rod(2.8, spec.height, mat, ink);
      post.position.set(0, spec.height / 2, z);
      g.add(post);
    }
    const rail = rod(3.4, 118, mat, ink);
    rail.rotation.x = Math.PI / 2;
    rail.position.y = spec.height;
    g.add(rail);
    const mid = rod(2, 110, mat, ink);
    mid.rotation.x = Math.PI / 2;
    mid.position.y = spec.height * 0.5;
    g.add(mid);
    return { group: g, debris: [color, pal.ink] };
  },
  bench({ g, skin, pal, ink, skins }) {
    const look = skins.bench(skin);
    const wood = toon(look.slats);
    const metal = toon(look.frame);
    for (let i = 0; i < 3; i++) {
      const slat = inked(new RoundedBoxGeometry(8, 4, 120, 1, 1.5), wood, 1.4, ink);
      slat.position.set(6 + i * 9, 24, 0);
      g.add(slat);
    }
    for (let i = 0; i < 2; i++) {
      const back = inked(new RoundedBoxGeometry(4, 8, 120, 1, 1.5), wood, 1.4, ink);
      back.position.set(-1, 32 + i * 10, 0);
      g.add(back);
    }
    for (const z of [-50, 50]) {
      const leg = inkBox(4, 24, 4, metal, ink, 1);
      leg.position.set(22, 12, z);
      const legB = inkBox(4, 44, 4, metal, ink, 1);
      legB.position.set(-1, 22, z);
      g.add(leg, legB);
    }
    return { group: g, debris: [look.slats, look.frame, pal.ink] };
  },
  wallgap({ g, pal, ink, elev }) {
    const spec = OBSTACLES.wallgap;
    // the side wall of the next building, standing behind the gap, to run along
    const span = spec.span!;
    const top = 230;
    const base = -elev; // reaches down to the street
    const wall = inkBox(span + 40, top - base, 60, toon(0xffffff, brickTexture(pal)), ink);
    wall.position.set(span / 2, (top + base) / 2, -64);
    g.add(wall);
    for (const x of [span * 0.25, span * 0.7]) {
      const pipe = rod(3, top - base, toon(pal.metalDark), ink, 1);
      pipe.position.set(x, (top + base) / 2, -32);
      g.add(pipe);
    }
    return { group: g, debris: [] };
  },
};

/** `elev` is the ground height the obstacle stands on (walls reach down to the street). */
export function makeObstacle(
  kind: ObstacleKind,
  skin: number,
  pal: Palette,
  tex: Textures,
  skins: SkinBook,
  elev = 0,
): ObstacleView {
  const g = new Group();
  return BUILDERS[kind]?.({ g, skin, pal, ink: pal.ink, tex, skins, elev }) ?? { group: g, debris: [] };
}

/** A raised run of shipping containers, stacked one per level, to climb onto and drop off. */
export function makePlatform(pf: Platform, pal: Palette, tex: Textures, skins: SkinBook): Group {
  const g = new Group();
  const { ink } = pal;
  const depth = 120;
  const colors = [pal.container, pal.spotA, 0x7fb8b0, 0x6f8fd0, 0xe0705f];
  const segs = segmentsFor(pf);
  const each = (pf.x1 - pf.x0) / segs;
  const top = toon(pal.paperDark, tex.roof);
  const tiers = Math.max(1, Math.round(pf.h / PLATFORM_H));
  const tierH = pf.h / tiers;
  for (let i = 0; i < segs; i++) {
    for (let k = 0; k < tiers; k++) {
      // lower tiers reuse the segment's skin in a shifted colour, plain-ish below
      const skin = k === tiers - 1 ? (pf.skins[i] ?? 0) : 0;
      // colour from position + skin + tier, so neighbours rarely match
      const color = colors[(Math.round(pf.x0 / 7) + i * 2 + skin + k * 3) % colors.length];
      const plain = toon(color);
      const side = toon(0xffffff, skins.container(skin, color, Math.min(each, 600), tierH));
      const box = inkBox(each, tierH, depth, [plain, plain, top, plain, side, side], ink);
      box.position.set(pf.x0 + each * (i + 0.5), tierH * (k + 0.5), -20);
      g.add(box);
    }
    for (const x of [pf.x0 + each * i + 6, pf.x0 + each * (i + 1) - 6]) {
      const corner = inkBox(10, pf.h, 8, toon(pal.ink), ink, 0);
      corner.position.set(x, pf.h / 2, depth / 2 - 20 + 1);
      g.add(corner);
    }
  }
  return g;
}

let bricks: ReturnType<typeof canvasTexture> | undefined;
function brickTexture(pal: Palette) {
  bricks ??= canvasTexture(256, 256, (ctx, w, h) => {
    ctx.fillStyle = css(pal.brick);
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "rgba(35,31,43,0.22)";
    for (let row = 0, y = 0; y < h; row++, y += 16) {
      ctx.fillRect(0, y, w, 2);
      for (let x = row % 2 ? 0 : 16; x < w; x += 32) ctx.fillRect(x, y, 2, 16);
    }
    // a faded painted ad
    ctx.fillStyle = "rgba(243,233,214,0.35)";
    ctx.fillRect(40, 60, 176, 80);
    speckle(ctx, w, h, css(pal.ink), 0.06);
  });
  return bricks;
}

/** A flight of concrete stairs with a handrail, for each sloped stretch of ground. */
export function makeStairs(seg: Ground, pal: Palette): Group {
  const g = new Group();
  const { ink } = pal;
  const rise = seg.y1 - seg.y0;
  const steps = Math.max(3, Math.round(Math.abs(rise) / 12));
  const run = (seg.x1 - seg.x0) / steps;
  const stepH = Math.abs(rise) / steps;
  const concrete = toon(pal.paperDark);
  const depth = 110;
  for (let i = 0; i < steps; i++) {
    // each step is a block from the lower ground up to its tread
    const up = rise > 0 ? i + 1 : steps - i;
    const h = Math.min(seg.y0, seg.y1) + up * stepH;
    const step = inkBox(run, h, depth, concrete, ink, 1.2);
    step.position.set(seg.x0 + run * (i + 0.5), h / 2, -10);
    g.add(step);
  }
  // handrail along the front edge, following the slope
  const len = Math.hypot(seg.x1 - seg.x0, rise);
  const rail = rod(2.2, len, toon(pal.spotA), ink);
  rail.position.set((seg.x0 + seg.x1) / 2, (seg.y0 + seg.y1) / 2 + 40, depth / 2 - 14);
  rail.rotation.z = Math.atan2(-(seg.x1 - seg.x0), rise);
  g.add(rail);
  for (const t of [0.1, 0.5, 0.9]) {
    const y = seg.y0 + rise * t;
    const post = rod(1.8, 40, toon(pal.spotA), ink);
    post.position.set(seg.x0 + (seg.x1 - seg.x0) * t, y + 20, depth / 2 - 14);
    g.add(post);
  }
  return g;
}
