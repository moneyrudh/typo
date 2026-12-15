// Text that rides a camera pan with inertia. While the camera pans, the lines below the
// game are carried along by the map: each one is pulled towards where the scenery has
// scrolled to by a spring, so it moves at the map's speed but lags behind it, overshoots
// and settles, and leans (skews) with its speed. Bottom lines are on stiffer springs and
// lead; the ones above lag further behind, like a stack of paper strips being dragged.
//
// `shift` is how far the map has scrolled on screen since the pan began (px; the game view
// shows about one world unit per pixel). Lines leaving follow `shift`; lines arriving start
// one whole pan away and follow `shift - total`, so they land in place as the pan ends.
// On a wide screen a pan can be shorter than the screen, so lines also fade over the far
// half of their trip: leaving ones are gone by the end, arriving ones fade in as they come.
//
// A new pan can start before the last one is over (arrow keys pressed quickly): every line
// still moving keeps its place and speed and, from then on, simply rides the map away.

type Line = {
  el: HTMLElement;
  x: number;
  v: number;
  k: number;
  c: number;
  /** Where the line is headed, relative to `shift`. */
  base: number;
  arriving: boolean;
  /** Leaving lines: where they set off from, and how opaque they were then. */
  x0: number;
  o0: number;
};

const STIFF = 320; // spring stiffness of the bottom line
const FALLOFF = 0.72; // each line up is this much softer
const DAMPING = 0.62; // damping ratio: < 1 overshoots a little

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

export class Drift {
  private lines: Line[] = [];
  private total = 0;
  private shift = 0;

  /** Start a pan of `total` px (positive = the scenery scrolls right on screen). */
  begin(total: number) {
    // lines still under way from the last pan ride the map from where they are now
    for (const l of this.lines) {
      l.o0 = this.opacity(l);
      l.base += this.shift;
      l.x0 = l.x;
      l.arriving = false;
    }
    this.total = total;
    this.shift = 0;
  }

  /** Ride these lines along: leaving (they follow the map off screen) or arriving. */
  carry(els: HTMLElement[], arriving: boolean) {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      // no motion: the old lines go, the new ones are simply there
      if (!arriving) els.forEach((el) => (el.style.visibility = "hidden"));
      return;
    }
    const order = els
      .filter((el) => !this.lines.some((l) => l.el === el))
      .map((el) => ({ el, bottom: el.getBoundingClientRect().bottom }))
      .sort((a, b) => b.bottom - a.bottom);
    order.forEach(({ el }, i) => {
      const k = STIFF * FALLOFF ** i;
      const base = arriving ? -this.total : 0;
      this.lines.push({ el, x: base, v: 0, k, c: 2 * DAMPING * Math.sqrt(k), base, arriving, x0: base, o0: 1 });
      el.style.transform = `translateX(${base}px)`;
      if (arriving) el.style.opacity = "0";
    });
  }

  get active() {
    return this.lines.length > 0;
  }

  /** Fading over the far half of the trip: arriving lines towards home, leaving ones away from where they set off. */
  private opacity(l: Line): number {
    const span = Math.max(1, Math.abs(this.total));
    const away = l.arriving ? Math.abs(l.x) / span : Math.abs(l.x - l.x0) / span;
    return l.o0 * clamp01(2 - 2 * away);
  }

  update(shift: number, dt: number) {
    // the camera can carry on past this pan (between the results boards, where only pinned
    // text moves): the dock's lines stop where the pan ends
    const t = this.total;
    shift = t < 0 ? Math.max(t, Math.min(0, shift)) : Math.max(0, Math.min(t, shift));
    this.shift = shift;
    if (!this.lines.length || dt <= 0) return;
    const keep: Line[] = [];
    for (const l of this.lines) {
      // a few small steps keep the stiff springs stable on slow frames
      const steps = Math.ceil(dt / 0.008);
      const h = dt / steps;
      for (let i = 0; i < steps; i++) {
        const a = l.k * (shift + l.base - l.x) - l.c * l.v;
        l.v += a * h;
        l.x += l.v * h;
      }
      const skew = Math.max(-14, Math.min(14, -l.v * 0.006));
      l.el.style.transform = `translateX(${l.x.toFixed(1)}px) skewX(${skew.toFixed(2)}deg)`;
      const o = this.opacity(l);
      l.el.style.opacity = String(o);
      const settled = Math.abs(shift + l.base - l.x) < 0.5 && Math.abs(l.v) < 2;
      const panDone = Math.abs(shift - this.total) < 0.5;
      if (settled && panDone) {
        // arrived lines are home; gone ones stay gone until their layer is cleared
        if (l.arriving) l.el.style.transform = l.el.style.opacity = "";
        continue;
      }
      // a leaving line that has faded out has nothing left to show
      if (!l.arriving && o <= 0) continue;
      keep.push(l);
    }
    this.lines = keep;
  }

  /** Drop everything (e.g. another screen took over). */
  clear() {
    for (const l of this.lines) l.el.style.transform = l.el.style.opacity = "";
    this.lines = [];
  }
}
