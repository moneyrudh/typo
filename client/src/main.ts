import "./style.css";
import { audio } from "./audio/audio";
import { SOUNDS, type SoundId } from "./audio/sounds";
import { BACKSPACE } from "./game/typing";
import { generateDailyMap, generatePracticeMap, msUntilNextDay, todayString } from "./content/generator";
import { CONTAINER_SKINS, SKIN_COUNT } from "./content/skins";
import { history, historyStats } from "./game/history";
import { BOARD_ORDER, typingReport, type TypingReport } from "./game/typing";
import { Session } from "./game/session";
import type { DailyMap, Slot } from "./game/types";
import { Keyboard } from "./input/keyboard";
import { fit, view } from "./layout";
import { applyPaletteToCss, HERO_STYLES, PALETTES } from "./render/palette";
import { Scene } from "./render/scene";
import { startGrain } from "./ui/grain";
import { Hud } from "./ui/hud";
import { MOVE_UI } from "./ui/moveUi";
import { outcomeLabel } from "./ui/ratings";
import { boardColumnsHtml, boardNavHtml } from "./ui/boards";
import { bindRunGrid } from "./ui/runGrid";
import { Drift } from "./ui/drift";
import { peel } from "./ui/peel";
import { boardPaint, formatCountdown, howToHtml, menuHtml, modesHtml, resultsHtml, type ResultsView } from "./ui/screens";
import { shareText } from "./ui/share";

type Mode = "menu" | "modes" | "howto" | "starting" | "playing" | "finishing" | "results" | "boards";
type RunKind = "daily" | "practice";

const frame = document.getElementById("frame")!;
const overlay = document.getElementById("overlay")!;
const status = document.getElementById("panel-status")!;
const boardsLayer = document.getElementById("boards")!;

/** Fit the frame to the screen and hand its size to the CSS. */
function layout() {
  fit();
  frame.style.setProperty("--scale", String(view.scale));
  frame.style.setProperty("--frame-w", `${view.w}px`);
  frame.style.setProperty("--frame-h", `${view.h}px`);
  frame.style.setProperty("--game-h", `${view.gameH}px`);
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
  if (import.meta.env.DEV) devSoundboard();
  applyPaletteToCss(PALETTES[map.biome]);

  layout();

  await loadFonts();
  const scene = await Scene.create(document.getElementById("game")!, renderResolution(view.scale));
  const hud = new Hud();
  startGrain(document.getElementById("grain")!);

  window.addEventListener("resize", () => {
    layout();
    scene.resize(renderResolution(view.scale));
  });

  let mode: Mode = "menu";
  let kind: RunKind = "daily";
  let runMap = map;
  let session = createSession();
  let countdownTimer = 0;
  let busy = false; // a transition is under way; ignore clicks and keys
  const drift = new Drift(); // dock text riding a camera pan
  let panFrom = 0; // camera x when the pan began
  let shown: { view: ResultsView; report: TypingReport } | undefined; // the results on screen
  let boardIndex = 0; // which results board the camera is at, in "boards" mode

  /** The daily result so far: saved as soon as the run counts, updated after every word. */
  function saveDaily(complete: boolean) {
    if (kind !== "daily") return;
    history.put({ ...session.results(), date: map.date, day: map.day, complete });
  }

  function createSession() {
    let done = 0;
    let wrongSoFar = 0; // wrong keys in the current word, to tell a new mistake apart
    const s = new Session(runMap, {
      wordStart: (slot) => {
        hud.showWord(slot);
        status.textContent = statusFor(slot);
        // the daily attempt is used up once the first word shows
        if (slot.index === 0) saveDaily(false);
      },
      typed: (slot, run) => {
        hud.updateTyped(slot, run);
        // the key that was just pressed: a tap if right, a thunk if wrong
        const last = run.log.keys[run.log.keys.length - 1];
        if (last === BACKSPACE) audio.play("backspace");
        else audio.play(run.wrongKeys > wrongSoFar ? "keyWrong" : "key", { pitch: 0.95 + Math.random() * 0.1 });
        wrongSoFar = run.wrongKeys;
      },
      wordComplete: (slot, run) => {
        hud.wordComplete(slot, run);
        wrongSoFar = 0;
        audio.play("stamp");
        // the ratings each have a sting of the same name (audio/sounds.ts)
        audio.play(run.rating ?? "phew", { gain: 0.9 });
        hud.setScore(s.score);
        hud.setStreak(s.combo);
        hud.setProgress(++done, runMap.slots.length);
        status.textContent = outcomeLabel(slot.action, run.rating ?? "phew").toLowerCase();
        history.markSeen(slot.action);
        saveDaily(false);
      },
      wordMissed: (slot) => {
        hud.wordMissed(slot);
        wrongSoFar = 0;
        audio.play("miss");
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
  /** Today's saved daily, if it's been played (dev `?fresh` pretends it hasn't). */
  const playedToday = () => (devFresh() ? undefined : history.get(map.date));

  /**
   * Start a run. The runner is sitting somewhere (the logo, or the scoreboard for practice
   * after a run): the menu peels away while they stand up, then they jump off and run.
   */
  async function play(k: RunKind, focus = "") {
    if (busy) return;
    // a tab left open past midnight: load the new day instead of replaying yesterday
    if (k === "daily" && todayString() !== loadedOn) return location.reload();
    if (k === "daily" && playedToday()) return home();
    busy = true;
    const fromBoard = mode === "results" || mode === "boards";
    kind = k;
    runMap = k === "daily" ? map : generatePracticeMap(focus);
    session = createSession();
    // practice from the start keeps today's street and logo; after a run it carries on
    // from the scoreboard
    if (fromBoard) scene.append(runMap);
    else if (k === "practice") scene.load(runMap, map.date);
    hud.reset(runMap.slots.length);
    mode = "starting";
    window.clearInterval(countdownTimer);
    scene.rise();
    await Promise.all([peel(overlay, "out"), peel(boardsLayer, "out"), wait(450)]);
    overlay.className = "";
    overlay.replaceChildren();
    frame.classList.remove("ui-open", "boards-on");
    status.textContent = focus
      ? `practice — lots of ${[...focus].join(" · ").toUpperCase()}`
      : k === "practice"
        ? "practice — doesn't count"
        : "get ready…";
    scene.run();
    mode = "playing";
    busy = false;
  }

  /** The run is over: the runner slows down and hops onto the scoreboard, then the results. */
  async function finish(view: ResultsView) {
    mode = "finishing";
    scene.finish(boardPaint(view));
    paintBoards(view);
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
    const rec = playedToday();
    if (!rec) return showMenu();
    const view: ResultsView = { map, r: rec, kind: "daily", complete: rec.complete, stats: dailyStats() };
    scene.toBoard(boardPaint(view));
    paintBoards(view);
    showResults(view);
  }

  /** Work out the typing report for a run and paint it on the results boards. */
  function paintBoards(view: ResultsView) {
    const report = typingReport(view.map, view.r, history.all(), map.date);
    shown = { view, report };
    scene.paintBillboards(report);
    boardsLayer.innerHTML = boardColumnsHtml(report);
    boardsLayer.querySelector("#focus-btn")?.addEventListener("click", () => play("practice", report.weak.join("")));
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
    // the results boards' text shows while you're at the scoreboard or along the boards
    frame.classList.toggle("boards-on", m === "results" || m === "boards");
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
      audio.play("swish");
      const from = scene.cameraX;
      startPan?.();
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
    // the "more ↓" cue belongs to the screen, not the world: it just goes
    layer.querySelectorAll(".more").forEach((el) => el.remove());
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

  function showResults(view: ResultsView, pan?: -1 | 1) {
    open(resultsHtml(view), "results", pan);
    bindRunGrid(overlay.querySelector(".run-grid")!, view.map, view.r.outcomes);
    moreCue();
    overlay.querySelector("#typing-btn")!.addEventListener("click", () => toBoard(0));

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

  /**
   * Pan along the street to the i-th results board (-1 = back to the scoreboard). The
   * boards' text is pinned under them, so between boards only the camera moves.
   */
  function toBoard(i: number) {
    if (!shown || i < -1 || i >= BOARD_ORDER.length) return;
    const from = mode === "boards" ? boardIndex : -1;
    if (i === from) return;
    if (from >= 0 && i >= 0) {
      audio.play("swish");
      boardIndex = i;
      scene.toBillboard(i);
      boardNav();
      return;
    }
    const pan = i > from ? 1 : -1;
    const { view } = shown;
    leave(
      () => (i < 0 ? showResults(view, pan) : showBoard(i, pan)),
      pan,
      () => scene.toBillboard(i < 0 ? null : i),
    );
  }

  function showBoard(i: number, pan: -1 | 1) {
    boardIndex = i;
    scene.toBillboard(i);
    open(boardNavHtml(), "boards", pan);
    overlay.querySelector("#prev-btn")!.addEventListener("click", () => toBoard(boardIndex - 1));
    overlay.querySelector("#next-btn")!.addEventListener("click", () => toBoard(boardIndex + 1));
    boardNav();
  }

  /** Light the current board's dot; no "next" past the last board. */
  function boardNav() {
    overlay.querySelectorAll(".dots i").forEach((d, j) => d.classList.toggle("on", j === boardIndex));
    overlay.querySelector<HTMLElement>("#next-btn")!.style.visibility = boardIndex < BOARD_ORDER.length - 1 ? "" : "hidden";
  }

  // ← / → walk along the boards
  window.addEventListener("keydown", (e) => {
    if (mode !== "results" && mode !== "boards") return;
    const at = mode === "boards" ? boardIndex : -1;
    if (e.key === "ArrowRight") toBoard(at + 1);
    else if (e.key === "ArrowLeft" && at >= 0) toBoard(at - 1);
  });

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
    for (const el of frame.querySelectorAll<HTMLElement>("#overlay .anchor, #ghosts .anchor, #boards .anchor")) {
      // pinned in x only (a column in the dock under its billboard): keep it until well off screen
      const xOnly = el.dataset.pin === "x";
      const at = scene.anchorOnScreen(el.dataset.anchor!, xOnly ? 400 : 40);
      el.style.visibility = at ? "" : "hidden";
      if (at) {
        el.style.left = `${at.x.toFixed(1)}px`;
        if (!xOnly) el.style.top = `${at.y.toFixed(1)}px`;
      }
    }
  }

  // every button on the screens taps (the keyboard has its own sounds, via the session)
  frame.addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest("#overlay button, #boards button, #sound-btn")) audio.play("tap");
  });
  const soundBtn = document.getElementById("sound-btn")!;
  const showSound = () => {
    soundBtn.textContent = audio.muted ? "🔇" : "🔊";
    soundBtn.setAttribute("aria-label", audio.muted ? "sound off" : "sound on");
  };
  showSound();
  soundBtn.addEventListener("click", () => {
    audio.setMuted(!audio.muted);
    showSound();
  });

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
    audio.setSlowness(mode === "playing" ? session.slowness : 0);
    requestAnimationFrame(frameLoop);
  };
  requestAnimationFrame(frameLoop);

  scene.load(map);
  if (history.seenHowTo) home();
  else showHowTo();

  if (import.meta.env.DEV) {
    // Debug handle for poking at runs from the console / automated screenshots.
    const start = () => play("daily");
    Object.assign(window, { __typo: { get session() { return session; }, map, start, play, history, scene, audio } });
  }
}

/** Dev only: `?date=YYYY-MM-DD` plays another day (to test streaks and history). */
function devDate(): string | null {
  return import.meta.env.DEV ? new URLSearchParams(location.search).get("date") : null;
}

/**
 * Dev only: `?fresh` opens on the start screen even if today's run is done, and lets you play
 * it again (the new run replaces the saved one). Without it, a played day opens on the results.
 */
function devFresh(): boolean {
  return import.meta.env.DEV && new URLSearchParams(location.search).has("fresh");
}

/**
 * Dev only: `?sounds` adds a soundboard over the game, one button per sound, to audition
 * them while tuning audio/sounds.ts (vite reloads it on save).
 */
function devSoundboard() {
  if (!new URLSearchParams(location.search).has("sounds")) return;
  const board = document.createElement("div");
  board.style.cssText =
    "position:fixed;right:8px;top:8px;z-index:99;display:grid;grid-template-columns:repeat(3,auto);gap:4px;padding:8px;background:#fffd;border:2px solid #222;border-radius:8px;font:600 12px system-ui";
  for (const id of Object.keys(SOUNDS) as SoundId[]) {
    const b = document.createElement("button");
    b.textContent = id;
    b.onclick = () => audio.play(id);
    board.appendChild(b);
  }
  document.body.appendChild(board);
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
