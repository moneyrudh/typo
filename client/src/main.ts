import "./style.css";
import { FRAME_H, FRAME_W } from "./config";
import { generateDailyMap, generatePracticeMap, msUntilNextDay, todayString } from "./content/generator";
import { CONTAINER_SKINS, SKIN_COUNT } from "./content/skins";
import { history, historyStats } from "./game/history";
import { Session } from "./game/session";
import type { DailyMap, Slot } from "./game/types";
import { Keyboard } from "./input/keyboard";
import { applyPaletteToCss, HERO_STYLES, PALETTES } from "./render/palette";
import { Scene } from "./render/scene";
import { startGrain } from "./ui/grain";
import { Hud } from "./ui/hud";
import { MOVE_UI } from "./ui/moveUi";
import { outcomeLabel } from "./ui/ratings";
import { bindRunGrid } from "./ui/runGrid";
import { Drift } from "./ui/drift";
import { peel } from "./ui/peel";
import { boardPaint, formatCountdown, howToHtml, menuHtml, modesHtml, resultsHtml, type ResultsView } from "./ui/screens";
import { shareText } from "./ui/share";

type Mode = "menu" | "modes" | "howto" | "starting" | "playing" | "finishing" | "results";
type RunKind = "daily" | "practice";

const frame = document.getElementById("frame")!;
const overlay = document.getElementById("overlay")!;
const status = document.getElementById("panel-status")!;

const safeProbe = document.createElement("div");
safeProbe.style.cssText =
  "position:fixed;visibility:hidden;pointer-events:none;padding:var(--safe-top) var(--safe-right) var(--safe-bottom) var(--safe-left)";
document.body.appendChild(safeProbe);

/** Scale the fixed frame to fit the screen, clear of notches and home indicators. */
function fitScale(): number {
  // read the resolved env(safe-area-inset-*) values off a probe element's padding
  const css = getComputedStyle(safeProbe);
  const inset = (side: string) => parseFloat(css.getPropertyValue(`padding-${side}`)) || 0;
  const vw = (window.visualViewport?.width ?? window.innerWidth) - inset("left") - inset("right");
  const vh = (window.visualViewport?.height ?? window.innerHeight) - inset("top") - inset("bottom");
  return Math.min(vw / FRAME_W, vh / FRAME_H);
}

function renderResolution(scale: number) {
  return Math.min(2.5, Math.max(1, (window.devicePixelRatio || 1) * scale));
}

async function loadFonts() {
  const timeout = new Promise((r) => setTimeout(r, 1500));
  await Promise.race([
    Promise.all([document.fonts.load('44px "Lilita One"'), document.fonts.load('700 44px "Fredoka"')]),
    timeout,
  ]).catch(() => {});
}

async function main() {
  const loadedOn = todayString();
  const map: DailyMap = generateDailyMap(devDate() ?? loadedOn);
  if (import.meta.env.DEV) devOverrides(map);
  if (import.meta.env.DEV) devHero(map);
  applyPaletteToCss(PALETTES[map.biome]);

  let scale = fitScale();
  frame.style.setProperty("--scale", String(scale));

  await loadFonts();
  const scene = await Scene.create(document.getElementById("game")!, renderResolution(scale));
  const hud = new Hud();
  startGrain(document.getElementById("grain")!);

  window.addEventListener("resize", () => {
    scale = fitScale();
    frame.style.setProperty("--scale", String(scale));
    scene.setResolution(renderResolution(scale));
  });

  let mode: Mode = "menu";
  let kind: RunKind = "daily";
  let runMap = map;
  let session = createSession();
  let countdownTimer = 0;
  let busy = false; // a transition is under way; ignore clicks and keys
  const drift = new Drift(); // dock text riding a camera pan
  let panFrom = 0; // camera x when the pan began

  /** The daily result so far: saved as soon as the run counts, updated after every word. */
  function saveDaily(complete: boolean) {
    if (kind !== "daily") return;
    history.put({ ...session.results(), date: map.date, day: map.day, complete });
  }

  function createSession() {
    let done = 0;
    const s = new Session(runMap, {
      wordStart: (slot) => {
        hud.showWord(slot);
        status.textContent = statusFor(slot);
        // the daily attempt is used up once the first word shows
        if (slot.index === 0) saveDaily(false);
      },
      typed: (slot, run) => hud.updateTyped(slot, run),
      wordComplete: (slot, run) => {
        hud.wordComplete(slot, run);
        hud.setScore(s.score);
        hud.setStreak(s.combo);
        hud.setProgress(++done, runMap.slots.length);
        status.textContent = outcomeLabel(slot.action, run.rating ?? "phew").toLowerCase();
        history.markSeen(slot.action);
        saveDaily(false);
      },
      wordMissed: (slot) => {
        hud.wordMissed(slot);
        hud.setStreak(0);
        hud.setProgress(++done, runMap.slots.length);
        status.textContent = MOVE_UI[slot.action]?.missed ?? "too slow!";
        history.markSeen(slot.action);
        saveDaily(false);
      },
      action: (slot) => scene.onAction(slot),
      crash: (slot) => scene.onCrash(slot),
      finish: (r) => {
        saveDaily(true);
        finish({ map: runMap, r, kind, complete: true, stats: dailyStats() });
      },
    });
    return s;
  }

  function statusFor(slot: Slot): string {
    if (slot.tricky) return "tricky one — take your time!";
    const hint = MOVE_UI[slot.action]?.hint;
    if (!hint) return "type it!";
    // a move that works differently spells it out the first time
    return hint.first && !history.hasSeen(slot.action) ? hint.first : hint.usual;
  }

  const dailyStats = () => historyStats(history.all(), map.date);

  /**
   * Start a run. The runner is sitting somewhere (the logo, or the scoreboard for practice
   * after a run): the menu peels away while they stand up, then they jump off and run.
   */
  async function play(k: RunKind) {
    if (busy) return;
    // a tab left open past midnight: load the new day instead of replaying yesterday
    if (k === "daily" && todayString() !== loadedOn) return location.reload();
    if (k === "daily" && history.get(map.date)) return home();
    busy = true;
    const fromBoard = mode === "results";
    kind = k;
    runMap = k === "daily" ? map : generatePracticeMap();
    session = createSession();
    // practice from the start keeps today's street and logo; after a run it carries on
    // from the scoreboard
    if (fromBoard) scene.append(runMap);
    else if (k === "practice") scene.load(runMap, map.date);
    hud.reset(runMap.slots.length);
    mode = "starting";
    window.clearInterval(countdownTimer);
    scene.rise();
    await Promise.all([peel(overlay, "out"), wait(450)]);
    overlay.className = "";
    overlay.replaceChildren();
    frame.classList.remove("ui-open");
    status.textContent = k === "practice" ? "practice — doesn't count" : "get ready…";
    scene.run();
    mode = "playing";
    busy = false;
  }

  /** The run is over: the runner slows down and hops onto the scoreboard, then the results. */
  async function finish(view: ResultsView) {
    mode = "finishing";
    scene.finish(boardPaint(view));
    await wait(1300);
    showResults(view);
  }

  /** Back to today's map, sitting on the logo (or the scoreboard if today is done). */
  function idle() {
    kind = "daily";
    runMap = map;
    session = createSession();
    scene.load(map);
    hud.reset(map.slots.length);
  }

  /** Today's result if the daily is done, otherwise the start menu. */
  function home() {
    const rec = history.get(map.date);
    if (!rec) return showMenu();
    const view: ResultsView = { map, r: rec, kind: "daily", complete: rec.complete, stats: dailyStats() };
    scene.toBoard(boardPaint(view));
    showResults(view);
  }

  /**
   * Swap the overlay's contents and peel the new ones in. After a camera pan (`pan` = the
   * way the camera moved) the pinned labels just ride in with the world, and the dock's
   * lines arrive from the side the camera is heading to.
   */
  function open(html: string, m: Mode, pan?: -1 | 1) {
    mode = m;
    window.clearInterval(countdownTimer);
    overlay.innerHTML = html;
    overlay.className = "open";
    frame.classList.add("ui-open");
    status.textContent = "";
    placeAnchors();
    if (pan) drift.carry(dockLines(overlay), true);
    else void peel(overlay, "in");
  }

  /**
   * Leave the current screen: peel it out first. With a camera pan (`pan`: -1 = left,
   * +1 = right) the camera starts moving straight away; the pinned labels stay pinned and
   * scroll off with the world, and the dock's lines lag behind like inertia (camera left,
   * lines right).
   */
  async function leave(next: () => void, pan?: -1 | 1, startPan?: () => void) {
    if (busy) return;
    if (pan) {
      // the new screen comes straight in; the old one rides the pan off on its own layer
      const from = scene.cameraX;
      startPan?.();
      drift.clear();
      drift.begin(from - scene.cameraGoalX);
      panFrom = from;
      drift.carry(dockLines(retire()), false);
      next();
      return;
    }
    busy = true;
    await peel(overlay, "out");
    busy = false;
    next();
  }

  /**
   * Move the current screen onto the layer of things that are leaving: its pinned labels
   * keep riding the world as the camera pans away, its dock lines peel off. Cleared once
   * everything is out of sight.
   */
  function retire(): HTMLElement {
    const ghosts = document.getElementById("ghosts")!;
    const layer = document.createElement("div");
    layer.className = "retired";
    for (const el of [...overlay.children] as HTMLElement[]) {
      el.querySelectorAll("button").forEach((b) => (b.disabled = true));
      // moving an element restarts its CSS animations: drop the entrance so it stays put
      for (const p of [el, ...el.querySelectorAll<HTMLElement>(".peel")]) p.classList.remove("peel-in", "peel-out");
      layer.appendChild(el);
    }
    ghosts.appendChild(layer);
    setTimeout(() => layer.remove(), 2200);
    return layer;
  }

  function showMenu(pan?: -1 | 1) {
    scene.toLogo();
    open(menuHtml(map, dailyStats()), "menu", pan);
    overlay.querySelector("#start-btn")!.addEventListener("click", (e) => {
      (e.currentTarget as HTMLElement).classList.add("pressed");
      play("daily");
    });
    overlay.querySelector("#practice-btn")!.addEventListener("click", () => play("practice"));
    overlay.querySelector("#help-btn")!.addEventListener("click", () => leave(showHowTo));
    // the camera pans left to the district
    overlay.querySelector("#modes-btn")!.addEventListener("click", () => leave(showModes, -1, () => scene.toModes(true)));
  }

  function showModes() {
    scene.toModes(true);
    open(modesHtml(), "modes", -1);
    const back = () => leave(() => showMenu(1), 1, () => scene.toModes(false));
    overlay.querySelector("#daily-btn")!.addEventListener("click", back);
    overlay.querySelector("#back-btn")!.addEventListener("click", back);
  }

  function showHowTo() {
    open(howToHtml(), "howto");
    overlay.querySelector("#howto-ok")!.addEventListener("click", () =>
      leave(() => {
        history.markHowTo();
        home();
      }),
    );
  }

  function showResults(view: ResultsView) {
    open(resultsHtml(view), "results");
    bindRunGrid(overlay.querySelector(".run-grid")!, view.map, view.r.outcomes);
    moreCue();

    if (view.kind === "practice") {
      overlay.querySelector("#back-btn")!.addEventListener("click", () => wipe(() => (idle(), home())));
      overlay.querySelector("#again-btn")!.addEventListener("click", () => play("practice"));
      return;
    }
    const text = shareText(view.map, view.r);
    const shareBtn = overlay.querySelector<HTMLButtonElement>("#share-btn")!;
    shareBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(text);
        shareBtn.textContent = "COPIED!";
      } catch {
        shareBtn.textContent = "COPY FAILED";
      }
    });
    overlay.querySelector("#practice-btn")!.addEventListener("click", () => play("practice"));

    const countdown = overlay.querySelector<HTMLElement>("#countdown")!;
    const tick = () => {
      const ms = msUntilNextDay();
      countdown.textContent = formatCountdown(ms);
      if (ms <= 1000 || todayString() !== loadedOn) {
        window.clearInterval(countdownTimer);
        const next = overlay.querySelector<HTMLElement>(".next")!;
        next.innerHTML = `<button class="btn small" id="next-btn">TODAY'S TYPO IS READY →</button>`;
        next.querySelector("#next-btn")!.addEventListener("click", () => location.reload());
      }
    };
    tick();
    countdownTimer = window.setInterval(tick, 1000);
  }

  /** A "more ↓" cue while the results dock has more below the fold; tap it to scroll down. */
  function moreCue() {
    const dock = overlay.querySelector<HTMLElement>(".dock")!;
    const cue = overlay.querySelector<HTMLButtonElement>("#more-btn")!;
    const update = () => cue.classList.toggle("show", dock.scrollHeight - dock.scrollTop - dock.clientHeight > 8);
    dock.addEventListener("scroll", update, { passive: true });
    cue.addEventListener("click", () => dock.scrollBy({ top: dock.clientHeight * 0.8, behavior: "smooth" }));
    update();
  }

  /** An ink wipe across the frame, for jumps too far to pan (practice → today's run). */
  function wipe(mid: () => void) {
    if (busy) return;
    busy = true;
    const el = document.getElementById("wipe")!;
    el.classList.remove("go");
    void el.offsetWidth;
    el.classList.add("go");
    setTimeout(() => {
      mid();
      busy = false;
    }, 330);
    setTimeout(() => el.classList.remove("go"), 750);
  }

  /** The lines of a screen that aren't pinned to the world (the dock, the ? button). */
  function dockLines(root: HTMLElement): HTMLElement[] {
    return [...root.querySelectorAll<HTMLElement>(".peel")].filter((el) => !el.closest(".anchor"));
  }

  /** Move every pinned label (and any still leaving) to where its place is on screen. */
  function placeAnchors() {
    for (const el of frame.querySelectorAll<HTMLElement>("#overlay .anchor, #ghosts .anchor")) {
      const at = scene.anchorOnScreen(el.dataset.anchor!);
      el.style.visibility = at ? "" : "hidden";
      if (at) {
        el.style.left = `${at.x.toFixed(1)}px`;
        el.style.top = `${at.y.toFixed(1)}px`;
      }
    }
  }

  new Keyboard(document.getElementById("keyboard")!, (key) => {
    if (mode === "menu") {
      if (key !== "backspace") play("daily");
      return;
    }
    if (mode !== "playing") return;
    if (key === "backspace") session.backspace();
    else session.type(key);
  });

  document.addEventListener("visibilitychange", () => {
    session.paused = document.hidden;
  });

  let last = performance.now();
  const frameLoop = (now: number) => {
    const realDt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const gameDt = mode === "playing" ? session.update(realDt) : 0;
    scene.update(session, realDt, gameDt);
    placeAnchors();
    drift.update(panFrom - scene.cameraX, realDt);
    hud.frame(session.windowLeft, session.slowness, realDt);
    requestAnimationFrame(frameLoop);
  };
  requestAnimationFrame(frameLoop);

  scene.load(map);
  if (history.seenHowTo) home();
  else showHowTo();

  if (import.meta.env.DEV) {
    // Debug handle for poking at runs from the console / automated screenshots.
    const start = () => play("daily");
    Object.assign(window, { __typo: { get session() { return session; }, map, start, play, history, scene } });
  }
}

/** Dev only: `?date=YYYY-MM-DD` plays another day (to test streaks and history). */
function devDate(): string | null {
  return import.meta.env.DEV ? new URLSearchParams(location.search).get("date") : null;
}

/** Dev only: `?hero=classic|drip` dresses the runner in another style. */
function devHero(map: DailyMap) {
  const name = new URLSearchParams(location.search).get("hero");
  if (name && name in HERO_STYLES) PALETTES[map.biome].hero = HERO_STYLES[name as keyof typeof HERO_STYLES];
}

/** Dev only: `?skin=N` dresses every obstacle and container in skin N, to review the looks. */
function devOverrides(map: DailyMap) {
  const skin = new URLSearchParams(location.search).get("skin");
  if (skin === null) return;
  const n = Number(skin);
  for (const s of map.slots) s.skin = n % SKIN_COUNT[s.obstacle];
  for (const pf of map.platforms) pf.skins = pf.skins.map(() => n % CONTAINER_SKINS.length);
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

main();
