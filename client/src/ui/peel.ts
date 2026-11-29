// Inertia for DOM text leaving and arriving without a camera pan (ROADMAP §4.4): every
// `.peel` element slides off with a little anticipation and skew, bottom lines first, each
// one lagging the one below it, like a stack of paper strips being pulled away. Arrivals
// land the same way. (During a camera pan, ui/drift.ts carries the text with the map.)

const STAGGER = 55; // ms between one line and the next
const DURATION = 420; // ms each line takes (matches the CSS)

const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** Peel every `.peel` inside `root` out (or in); resolves when the last one is done. */
export function peel(root: HTMLElement, dir: "out" | "in"): Promise<void> {
  const els = [...root.querySelectorAll<HTMLElement>(".peel")];
  if (els.length === 0 || reduced()) {
    if (dir === "out") els.forEach((el) => (el.style.visibility = "hidden"));
    return Promise.resolve();
  }
  // bottom first: lower on screen leaves (and arrives) earlier
  const order = els
    .map((el) => ({ el, bottom: el.getBoundingClientRect().bottom }))
    .sort((a, b) => b.bottom - a.bottom);
  order.forEach(({ el }, i) => {
    el.classList.remove("peel-in", "peel-out");
    el.style.setProperty("--d", `${i * STAGGER}ms`);
    void el.offsetWidth;
    el.classList.add(dir === "out" ? "peel-out" : "peel-in");
  });
  return new Promise((done) => setTimeout(done, (order.length - 1) * STAGGER + DURATION));
}
