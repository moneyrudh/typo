import {
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  Path,
  PlaneGeometry,
  Shape,
  SRGBColorSpace,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { css, inked, toon } from "./materials";
import { inkBox } from "./obstacles";
import type { Palette } from "./palette";

// The places in the world that the menus live in (ROADMAP §4.4): the big "typo" logo at the
// start of each day's course, the scoreboard at its end, signposts that DOM labels sit on,
// and the modes district to the left of the logo. Built in course space (x = 0 where the
// run starts, y = 0 the street).

// ---------- the logo ----------

const BASE = 36; // letters stand on their descenders; the baseline is this high
const XH = 70; // x-height
const STROKE = 26;
const GAP = 10;
const DEPTH = 30;
const LOGO_SCALE = 0.85;
/** The logo hovers this high over the road, like a title standing in the street. */
export const LOGO_LIFT = 20;
/** How far forward the logo stands (the road runs at z = 0; the sidewalk starts at -80). */
const LOGO_Z = 25;
/** The runner sits on top of the "o", which is centred on x = 0. */
export const LOGO_SEAT = { x: 0, y: LOGO_LIFT + (BASE + XH + 3) * LOGO_SCALE, z: LOGO_Z };
/** Where the camera centres for the start menu: the logo, the runner and the modes sign. */
export const LOGO_CENTER_X = -145;

const rect = (x0: number, y0: number, x1: number, y1: number) => {
  const s = new Shape();
  s.moveTo(x0, y0);
  s.lineTo(x1, y0);
  s.lineTo(x1, y1);
  s.lineTo(x0, y1);
  s.closePath();
  return s;
};
const quad = (pts: [number, number][]) => {
  const s = new Shape();
  s.moveTo(...pts[0]);
  for (const p of pts.slice(1)) s.lineTo(...p);
  s.closePath();
  return s;
};
const ring = (cx: number, cy: number, r: number, hole: number) => {
  const s = new Shape();
  s.absarc(cx, cy, r, 0, Math.PI * 2, false);
  const h = new Path();
  h.absarc(cx, cy, hole, 0, Math.PI * 2, true);
  s.holes.push(h);
  return s;
};

/** Chunky lowercase letters as 2D shapes, each from x = 0, with its width. */
const LETTERS: Record<string, { shapes: Shape[]; w: number }> = {
  t: {
    shapes: [rect(12, BASE, 12 + STROKE, BASE + 100), rect(0, BASE + 54, 58, BASE + 76), rect(12, BASE, 58, BASE + 22)],
    w: 58,
  },
  y: {
    shapes: [
      quad([[0, BASE + XH], [STROKE, BASE + XH], [56, BASE + 14], [36, BASE]]),
      quad([[72, BASE + XH], [98, BASE + XH], [40, 0], [14, 0]]),
    ],
    w: 98,
  },
  p: { shapes: [rect(0, 0, STROKE, BASE + XH), ring(40, BASE + XH / 2, XH / 2, 13)], w: 75 },
  o: { shapes: [ring(35, BASE + XH / 2, XH / 2, 13)], w: 70 },
};

/** "typo" in thick extruded riso letters, the "o" centred on x = 0. */
export function makeLogo(pal: Palette): Group {
  const g = new Group();
  const colors = [pal.spotB, pal.spotA, pal.window, pal.spotB];
  const word = "typo";
  const total = [...word].reduce((w, ch) => w + LETTERS[ch].w, 0) + GAP * (word.length - 1);
  let x = -total + LETTERS.o.w / 2;
  [...word].forEach((ch, i) => {
    const geo = new ExtrudeGeometry(LETTERS[ch].shapes, {
      depth: DEPTH,
      bevelEnabled: true,
      bevelThickness: 3,
      bevelSize: 3,
      bevelSegments: 2,
      curveSegments: 24,
    });
    const m = inked(geo, toon(colors[i]), 2.4, pal.ink);
    m.position.set(x, 0, LOGO_SEAT.z - DEPTH / 2);
    // a slight jaunty tilt per letter
    m.rotation.z = [0.04, -0.03, 0.03, 0][i];
    g.add(m);
    x += LETTERS[ch].w + GAP;
  });
  g.scale.set(LOGO_SCALE, LOGO_SCALE, 1);
  g.position.y = LOGO_LIFT;
  return g;
}

// ---------- the scoreboard ----------

export const BOARD_W = 300;
const BOARD_BOTTOM = 22;
const BOARD_TOP = 120;
export const BOARD_Z = -46;
/** Seat on the scoreboard's top edge, relative to its centre. */
export const BOARD_SEAT = { dx: -88, y: BOARD_TOP + 2, z: BOARD_Z };

export type BoardPaint = { title: string; score: string; total: string; note: string };

/** A painted scoreboard on two posts; `paint` writes the run's score on its face. */
export function makeBoard(pal: Palette): { group: Group; paint(p: BoardPaint): void } {
  const g = new Group();
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 336;
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  const face = toon(0xffffff, tex);
  const edge = toon(pal.ink);
  const h = BOARD_TOP - BOARD_BOTTOM;
  const panel = inkBox(BOARD_W, h, 10, [edge, edge, toon(pal.spotA), edge, face, edge], pal.ink, 2.4);
  panel.position.set(0, BOARD_BOTTOM + h / 2, BOARD_Z);
  g.add(panel);
  for (const x of [-BOARD_W / 2 + 34, BOARD_W / 2 - 34]) {
    const post = inked(new CylinderGeometry(4, 4, BOARD_BOTTOM + 4, 8), toon(pal.metalDark), 1.4, pal.ink);
    post.position.set(x, (BOARD_BOTTOM + 4) / 2, BOARD_Z - 2);
    g.add(post);
  }

  const paint = ({ title, score, total, note }: BoardPaint) => {
    const c = canvas.getContext("2d")!;
    c.fillStyle = css(pal.paper);
    c.fillRect(0, 0, canvas.width, canvas.height);
    // a riso border with a misregistered shadow
    c.lineWidth = 14;
    c.strokeStyle = css(pal.spotB);
    c.strokeRect(26, 26, canvas.width - 44, canvas.height - 44);
    c.strokeStyle = css(pal.ink);
    c.strokeRect(18, 18, canvas.width - 44, canvas.height - 44);
    c.fillStyle = css(pal.ink);
    c.textBaseline = "alphabetic";
    // the left of the face is under the runner's legs, so the writing sits right of centre
    c.textAlign = "right";
    c.font = "56px 'Lilita One', 'Arial Black', sans-serif";
    c.fillText(title, canvas.width - 70, 96);
    // big score, then "/20" after it, both ending at the right margin
    const right = canvas.width - 70;
    c.font = "70px 'Lilita One', 'Arial Black', sans-serif";
    c.fillText(total, right, 246);
    const scoreRight = right - c.measureText(total).width - 6;
    c.font = "150px 'Lilita One', 'Arial Black', sans-serif";
    c.fillStyle = css(pal.spotB);
    c.fillText(score, scoreRight + 6, 252);
    c.fillStyle = css(pal.ink);
    c.fillText(score, scoreRight, 246);
    c.font = "600 40px 'Fredoka', sans-serif";
    c.fillText(note, canvas.width - 70, 300);
    tex.needsUpdate = true;
  };
  paint({ title: "", score: "", total: "", note: "" });
  return { group: g, paint };
}

// ---------- signposts and the modes district ----------

/**
 * A street sign on a post with `label` painted on its plank, so it reads from anywhere. When
 * its screen is open, a DOM button sits over the plank (see SIGN_PLANK_Y) to make it clickable.
 */
export const SIGN_PLANK_Y = 108;
const SIGN_PX = 4; // canvas px per world unit for a sign's lettering
export function makeSignpost(pal: Palette, label: string, width = 96, z = -60): Group {
  const g = new Group();
  const post = inked(new CylinderGeometry(3.2, 3.2, SIGN_PLANK_Y + 14, 8), toon(pal.metalDark), 1.4, pal.ink);
  post.position.set(0, (SIGN_PLANK_Y + 14) / 2, z);
  g.add(post);
  const plank = inked(new RoundedBoxGeometry(width, 36, 6, 2, 3), toon(pal.paper), 2, pal.ink);
  plank.position.set(0, SIGN_PLANK_Y, z + 4);
  g.add(plank);

  const canvas = document.createElement("canvas");
  canvas.width = width * SIGN_PX;
  canvas.height = 36 * SIGN_PX;
  const c = canvas.getContext("2d")!;
  c.font = `${19 * SIGN_PX}px 'Lilita One', 'Arial Black', sans-serif`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = css(pal.ink);
  c.fillText(label, canvas.width / 2, canvas.height / 2 + SIGN_PX);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.userData.owned = true; // freed with the sign (see disposeTree in scene.ts)
  const lettering = new Mesh(new PlaneGeometry(width, 36), toon(0xffffff, tex, { transparent: true }));
  lettering.position.set(0, SIGN_PLANK_Y, z + 7.2);
  g.add(lettering);
  return g;
}

/** Where the modes district is, and its doors (x in course space). */
export const DISTRICT_X = -1180;
export const DISTRICT_DOORS = [
  { id: "endless", x: DISTRICT_X - 130, label: "ENDLESS", color: "spotA" as const },
  { id: "arena", x: DISTRICT_X + 130, label: "ARENA", color: "spotB" as const },
];
const DOOR_Z = -150;
export const DOOR_LABEL_Y = 196;

/** Two shopfront doors, one per mode, each with a painted sign and a "soon" sticker. */
export function makeDistrict(pal: Palette): Group {
  const g = new Group();
  for (const d of DISTRICT_DOORS) {
    const door = new Group();
    const frameMat = toon(pal.paperDark);
    for (const dx of [-62, 62]) {
      const pillar = inkBox(16, 170, 20, frameMat, pal.ink, 2);
      pillar.position.set(dx, 85, 0);
      door.add(pillar);
    }
    const lintel = inkBox(140, 18, 24, frameMat, pal.ink, 2);
    lintel.position.set(0, 179, 0);
    door.add(lintel);
    const dark = new Mesh(new BoxGeometry(108, 160, 4), toon(pal.asphalt));
    dark.position.set(0, 80, -6);
    door.add(dark);
    const sign = inkBox(130, 38, 8, [frameMat, frameMat, frameMat, frameMat, toon(0xffffff, signTexture(pal, d.label, pal[d.color])), frameMat], pal.ink, 2);
    sign.position.set(0, 214, 4);
    door.add(sign);
    door.position.set(d.x, 0, DOOR_Z);
    g.add(door);
  }
  return g;
}

function signTexture(pal: Palette, label: string, color: number): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 150;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = css(color);
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.font = "96px 'Lilita One', 'Arial Black', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = css(pal.ink);
  ctx.fillText(label, c.width / 2, c.height / 2 + 6);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}
