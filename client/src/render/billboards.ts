import { CanvasTexture, CylinderGeometry, Group, SRGBColorSpace } from "three";
import { TARGET_WPM } from "../config";
import { trouble, type BoardKind, type TypingReport } from "../game/typing";
import type { SlotOutcome } from "../game/types";
import { css, inked, toon } from "./materials";
import { inkBox } from "./obstacles";
import type { Palette } from "./palette";

// The results boards (ROADMAP §4.5): billboards on tall posts down the street from the
// scoreboard, set back from the road. Each one paints a part of the typing report onto a
// canvas face; what it paints is an entry in BILLBOARDS, keyed by BoardKind.

const BILLBOARD_W = 380;
const BILLBOARD_H = 236;
const BILLBOARD_BOTTOM = 70;
export const BILLBOARD_Z = -100; // in front of the sidewalk props, behind any rooftops

const CANVAS_W = 1024;
const CANVAS_H = Math.round((CANVAS_W * BILLBOARD_H) / BILLBOARD_W);
const MARGIN = 64;
const TITLE_H = 96;

type Box = { x: number; y: number; w: number; h: number };
type Ctx = CanvasRenderingContext2D;

const WPM_CAP = 200; // top of the speed chart at most; faster words sit on the top edge
const DISPLAY = "'Lilita One', 'Arial Black', sans-serif";
const UI = "'Fredoka', sans-serif";

export type Billboard = { group: Group; paint(kind: BoardKind, report: TypingReport): void; dispose(): void };

/** A billboard on two posts; `paint` draws one board of the report on its face. */
export function makeBillboard(pal: Palette): Billboard {
  const g = new Group();
  const canvas = document.createElement("canvas");
  canvas.width = CANVAS_W;
  canvas.height = CANVAS_H;
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  const edge = toon(pal.ink);
  const panel = inkBox(BILLBOARD_W, BILLBOARD_H, 10, [edge, edge, toon(pal.spotA), edge, toon(0xffffff, tex), edge], pal.ink, 2.4);
  panel.position.set(0, BILLBOARD_BOTTOM + BILLBOARD_H / 2, BILLBOARD_Z);
  g.add(panel);
  for (const x of [-BILLBOARD_W / 2 + 60, BILLBOARD_W / 2 - 60]) {
    const post = inked(new CylinderGeometry(5, 5, BILLBOARD_BOTTOM + 4, 8), toon(pal.metalDark), 1.4, pal.ink);
    post.position.set(x, (BILLBOARD_BOTTOM + 4) / 2, BILLBOARD_Z - 3);
    g.add(post);
  }

  const paint = (kind: BoardKind, report: TypingReport) => {
    const c = canvas.getContext("2d")!;
    c.fillStyle = css(pal.paper);
    c.fillRect(0, 0, CANVAS_W, CANVAS_H);
    // the same riso border as the scoreboard
    c.lineWidth = 14;
    c.strokeStyle = css(pal.spotB);
    c.strokeRect(26, 26, CANVAS_W - 44, CANVAS_H - 44);
    c.strokeStyle = css(pal.ink);
    c.strokeRect(18, 18, CANVAS_W - 44, CANVAS_H - 44);
    const board = BILLBOARDS[kind];
    c.fillStyle = css(pal.ink);
    c.font = `60px ${DISPLAY}`;
    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.fillText(board.title, MARGIN, MARGIN + 52);
    board.paint(c, { x: MARGIN, y: MARGIN + TITLE_H, w: CANVAS_W - 2 * MARGIN, h: CANVAS_H - 2 * MARGIN - TITLE_H }, report, pal);
    tex.needsUpdate = true;
  };
  return { group: g, paint, dispose: () => tex.dispose() };
}

type BillboardDef = {
  title: string;
  /** Draw the board's content inside `box` (canvas px). */
  paint(c: Ctx, box: Box, report: TypingReport, pal: Palette): void;
};

export const BILLBOARDS: Record<BoardKind, BillboardDef> = {
  speed: { title: "speed", paint: paintSpeed },
  keys: { title: "letters", paint: paintKeys },
  progress: { title: "progress", paint: paintProgress },
};

// ---------- speed: wpm word by word ----------

function paintSpeed(c: Ctx, box: Box, report: TypingReport, pal: Palette) {
  const { words } = report;
  // a very short word can clock a silly speed: cap the scale so one outlier can't flatten the rest
  const top = Math.min(WPM_CAP, Math.max(60, ...words.map((w) => (w.wpm ?? 0) * 1.15)));
  const plot = { x: box.x + 72, y: box.y + 10, w: box.w - 72, h: box.h - 62 };
  const px = (i: number) => plot.x + ((i + 0.5) / words.length) * plot.w;
  const py = (wpm: number) => plot.y + plot.h * (1 - Math.min(wpm, top) / top);

  axes(c, plot, pal, top, (v) => `${v}`);
  // the pace the windows are built around
  c.setLineDash([14, 10]);
  c.strokeStyle = css(pal.muted);
  c.lineWidth = 4;
  line(c, plot.x, py(TARGET_WPM), plot.x + plot.w, py(TARGET_WPM));
  c.setLineDash([]);
  c.fillStyle = css(pal.muted);
  c.font = `600 34px ${UI}`;
  c.textAlign = "right";
  c.fillText("pace", plot.x + plot.w, py(TARGET_WPM) - 10);

  // the line, printed twice off-register like everything else
  const pts = words.map((w, i) => (w.wpm === null ? null : ([px(i), py(w.wpm)] as const)));
  for (const [dx, dy, color] of [[5, 4, pal.spotB], [0, 0, pal.ink]] as const) {
    c.strokeStyle = css(color);
    c.lineWidth = 7;
    c.lineJoin = "round";
    c.beginPath();
    let pen = false;
    for (const p of pts) {
      if (!p) continue;
      if (pen) c.lineTo(p[0] + dx, p[1] + dy);
      else c.moveTo(p[0] + dx, p[1] + dy);
      pen = true;
    }
    c.stroke();
  }
  words.forEach((w, i) => {
    if (w.wpm !== null) {
      dot(c, px(i), py(w.wpm), 11, OUTCOME_COLORS[w.outcome], pal);
    } else if (w.outcome === "missed") {
      cross(c, px(i), plot.y + plot.h - 14, 12, pal.spotB);
    }
  });
  // word numbers along the bottom
  c.fillStyle = css(pal.ink);
  c.font = `600 32px ${UI}`;
  c.textAlign = "center";
  words.forEach((_, i) => {
    if (i === 0 || (i + 1) % 5 === 0) c.fillText(`${i + 1}`, px(i), plot.y + plot.h + 44);
  });
}

// ---------- letters: a heatmap keyboard ----------

const ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];

function paintKeys(c: Ctx, box: Box, report: TypingReport, pal: Palette) {
  const gap = 12;
  const size = Math.min((box.w - gap * 9) / 10, (box.h - 60 - gap * 2) / 3);
  const rowW = (n: number) => n * size + (n - 1) * gap;
  const scores = [...report.keys.values()].map((s) => trouble(s, report.usualMs) ?? 0);
  const worst = Math.max(0.5, ...scores);
  ROWS.forEach((row, r) => {
    const x0 = box.x + (box.w - rowW(row.length)) / 2 + r * size * 0.25;
    [...row].forEach((key, i) => {
      const x = x0 + i * (size + gap);
      const y = box.y + r * (size + gap);
      const s = report.keys.get(key);
      const t = s ? trouble(s, report.usualMs) : null;
      // unseen letters stay plain paper; the rest run from cool to hot
      const fill = t === null ? pal.paperDark : heat(t / worst, pal);
      roundRect(c, x + 4, y + 5, size, size, 14, css(pal.ink));
      roundRect(c, x, y, size, size, 14, css(fill));
      c.lineWidth = report.weak.includes(key) ? 7 : 4;
      c.strokeStyle = css(pal.ink);
      c.stroke();
      c.fillStyle = css(pal.ink);
      c.font = `${Math.round(size * 0.5)}px ${DISPLAY}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(key.toUpperCase(), x + size / 2, y + size / 2 + 3);
    });
  });
  // legend
  c.textBaseline = "alphabetic";
  const ly = box.y + box.h - 6;
  const steps = 5;
  const lw = 44;
  const lx = box.x + box.w / 2 - (steps * lw) / 2;
  c.font = `600 34px ${UI}`;
  c.fillStyle = css(pal.ink);
  c.textAlign = "right";
  c.fillText("smooth", lx - 14, ly);
  for (let i = 0; i < steps; i++) {
    c.fillStyle = css(heat(i / (steps - 1), pal));
    c.fillRect(lx + i * lw, ly - 26, lw, 28);
  }
  c.strokeStyle = css(pal.ink);
  c.lineWidth = 3;
  c.strokeRect(lx, ly - 26, steps * lw, 28);
  c.fillStyle = css(pal.ink);
  c.textAlign = "left";
  c.fillText("slow / missed", lx + steps * lw + 14, ly);
}

/** 0 = fine (paper), through the yellow spot ink, to 1 = trouble (pink). */
function heat(f: number, pal: Palette): number {
  const k = Math.max(0, Math.min(1, f));
  return k < 0.5 ? mix(pal.paper, pal.spotA, k * 2) : mix(pal.spotA, pal.spotB, (k - 0.5) * 2);
}

// ---------- progress: score and speed over the days ----------

function paintProgress(c: Ctx, box: Box, report: TypingReport, pal: Palette) {
  const { days } = report;
  const plot = { x: box.x + 72, y: box.y + 10, w: box.w - 72, h: box.h - 62 };
  const total = 20;
  axes(c, plot, pal, total, (v) => `${v}`);
  if (!days.length) {
    c.fillStyle = css(pal.muted);
    c.font = `600 34px ${UI}`;
    c.textAlign = "center";
    c.fillText("play a daily to start your chart", plot.x + plot.w / 2, plot.y + plot.h / 2);
    return;
  }
  const slots = Math.max(7, days.length);
  const slotW = plot.w / slots;
  const barW = Math.min(64, slotW * 0.62);
  const wpmTop = Math.max(60, ...days.map((d) => d.wpm * 1.15));
  const wpmY = (w: number) => plot.y + plot.h * (1 - w / wpmTop);
  days.forEach((d, i) => {
    const x = plot.x + slotW * (i + 0.5);
    const h = (plot.h * Math.min(d.score, total)) / total;
    const color = d.date === report.today ? pal.spotB : pal.spotA;
    c.fillStyle = css(pal.ink);
    c.fillRect(x - barW / 2 + 5, plot.y + plot.h - h + 4, barW, h);
    c.fillStyle = css(color);
    c.fillRect(x - barW / 2, plot.y + plot.h - h, barW, h);
    c.strokeStyle = css(pal.ink);
    c.lineWidth = 4;
    c.strokeRect(x - barW / 2, plot.y + plot.h - h, barW, h);
    c.fillStyle = css(pal.ink);
    c.font = `600 30px ${UI}`;
    c.textAlign = "center";
    c.fillText(`#${d.day}`, x, plot.y + plot.h + 44);
  });
  // wpm as a dotted line over the bars
  c.strokeStyle = css(pal.ink);
  c.lineWidth = 5;
  c.setLineDash([2, 12]);
  c.lineCap = "round";
  c.beginPath();
  days.forEach((d, i) => {
    const x = plot.x + slotW * (i + 0.5);
    if (i) c.lineTo(x, wpmY(d.wpm));
    else c.moveTo(x, wpmY(d.wpm));
  });
  c.stroke();
  c.setLineDash([]);
  days.forEach((d, i) => dot(c, plot.x + slotW * (i + 0.5), wpmY(d.wpm), 9, pal.paper, pal));
}

// ---------- drawing helpers ----------

/** The rating colours, as the run grid's tiles have them (`.sq.*` in style.css). */
const OUTCOME_COLORS: Record<SlotOutcome, number> = {
  perfect: 0x5cc46b,
  great: 0x5aa7e0,
  nice: 0xf5c518,
  phew: 0xff9a3c,
  missed: 0xff5a7d,
};

function axes(c: Ctx, plot: Box, pal: Palette, top: number, label: (v: number) => string) {
  c.strokeStyle = css(pal.ink);
  c.lineWidth = 4;
  line(c, plot.x, plot.y, plot.x, plot.y + plot.h);
  line(c, plot.x, plot.y + plot.h, plot.x + plot.w, plot.y + plot.h);
  c.fillStyle = css(pal.ink);
  c.font = `600 30px ${UI}`;
  c.textAlign = "right";
  c.textBaseline = "middle";
  const step = [5, 10, 20, 40, 50, 100].find((s) => top / s <= 5) ?? 100;
  for (let v = 0; v <= top; v += step) c.fillText(label(v), plot.x - 12, plot.y + plot.h * (1 - v / top));
  c.textBaseline = "alphabetic";
}

function line(c: Ctx, x0: number, y0: number, x1: number, y1: number) {
  c.beginPath();
  c.moveTo(x0, y0);
  c.lineTo(x1, y1);
  c.stroke();
}

function dot(c: Ctx, x: number, y: number, r: number, fill: number, pal: Palette) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = css(fill);
  c.fill();
  c.lineWidth = 4;
  c.strokeStyle = css(pal.ink);
  c.stroke();
}

function cross(c: Ctx, x: number, y: number, r: number, color: number) {
  c.strokeStyle = css(color);
  c.lineWidth = 7;
  c.lineCap = "round";
  line(c, x - r, y - r, x + r, y + r);
  line(c, x - r, y + r, x + r, y - r);
}

function roundRect(c: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fillStyle = fill;
  c.fill();
}

function mix(a: number, b: number, t: number): number {
  const ch = (n: number, s: number) => (n >> s) & 255;
  const m = (s: number) => Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * t) << s;
  return m(16) | m(8) | m(0);
}
