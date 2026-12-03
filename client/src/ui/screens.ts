import type { HistoryStats } from "../game/history";
import type { Results } from "../game/session";
import type { DailyMap } from "../game/types";
import { formatScore } from "./hud";
import { runGridHtml } from "./runGrid";

// HTML for the screens around a run. They live in the world (ROADMAP §4.4): the 3D scene
// shows the logo, the scoreboard and the signposts, and the DOM adds
// - labels pinned to places in the world (`.anchor[data-anchor]`, positioned every frame
//   by main.ts from Scene.anchorOnScreen), and
// - a dock over the keyboard area for everything else.
// Elements marked `.peel` peel in and out (see ui/peel.ts). main.ts owns the flow.

/** A label or sign pinned to a named place in the world. */
const pinned = (anchor: string, inner: string) => `<div class="anchor" data-anchor="${anchor}">${inner}</div>`;

export function menuHtml(map: DailyMap, stats: HistoryStats): string {
  const streak = stats.streak > 0 ? `<div class="streak-pill peel">📅 ${stats.streak} ${stats.streak === 1 ? "day" : "days"} in a row · keep it going</div>` : "";
  return `
    <button class="help peel" id="help-btn" aria-label="how to play">?</button>
    ${pinned("logo", `<div class="tag peel">daily #${map.day} · ${map.biome}</div>`)}
    ${pinned("modes-sign", `<button class="sign peel" id="modes-btn">← modes</button>`)}
    <div class="dock">
      ${streak}
      <p class="how peel">20 words. Type each one before the slow-mo ends to pull off the move.
        One run a day — it counts once the first word appears.</p>
      <button class="btn peel" id="start-btn">START</button>
      <div class="hint peel">or press any letter</div>
      <button class="link peel" id="practice-btn">warm up with a practice run →</button>
    </div>`;
}

/** Over at the modes district: one door per mode (none open yet). */
export function modesHtml(): string {
  return `
    ${pinned("door-endless", `<div class="tag peel">endless · soon</div>`)}
    ${pinned("door-arena", `<div class="tag peel">arena · soon</div>`)}
    ${pinned("district-sign", `<button class="sign peel" id="daily-btn">daily →</button>`)}
    <div class="dock">
      <div class="sub peel">modes</div>
      <p class="how peel"><b>Endless</b>: one long run, as far as you can go.<br />
        <b>Arena</b>: stand and fight, wave after wave.</p>
      <p class="how small peel">Both doors open soon. Today's run is back to the right.</p>
      <button class="btn peel" id="back-btn">BACK</button>
    </div>`;
}

export function howToHtml(): string {
  return `
    <div class="dock">
      <div class="sub peel">how to play</div>
      <ol class="steps">
        <li class="peel"><b>1</b><span>An obstacle comes up, time slows down and a word appears.</span></li>
        <li class="peel"><b>2</b><span>Type the word before the timer runs out. Every word means the move,
          like <em>hop</em> for a jump or <em>duck</em> for a slide.</span></li>
        <li class="peel"><b>3</b><span>Finish it and you pull off the move. Run out of time and you crash,
          but keep running.</span></li>
        <li class="peel"><b>4</b><span>Each word is worth 1 point: clean and quick gets full marks. The last
          word is a tricky one.</span></li>
      </ol>
      <p class="how small peel">A new run every day at midnight, the same for everyone.</p>
      <button class="btn peel" id="howto-ok">GOT IT</button>
    </div>`;
}

export type ResultsView = {
  map: DailyMap;
  r: Results;
  kind: "daily" | "practice";
  complete: boolean;
  stats?: HistoryStats;
};

/** What the scoreboard in the world shows for a run. */
export function boardPaint({ map, r, kind, complete }: ResultsView) {
  return {
    title: kind === "practice" ? "practice" : `typo #${map.day}`,
    score: formatScore(r.score),
    total: `/${r.total}`,
    note: kind === "practice" ? "doesn't count" : `${r.cleared}/${r.total} cleared${complete ? "" : " · cut short"}`,
  };
}

/** The results: the score is on the scoreboard; the rest sits in the dock. */
export function resultsHtml({ map, r, kind, stats }: ResultsView): string {
  const sign =
    kind === "practice"
      ? pinned("board-sign", `<button class="sign peel" id="again-btn">again →</button>`)
      : pinned("board-sign", `<button class="sign peel" id="practice-btn">practice →</button>`);
  const actions =
    kind === "practice"
      ? `<button class="link" id="back-btn">← today's run</button>`
      : `<button class="btn" id="share-btn">SHARE</button>`;
  const daily =
    kind === "daily" && stats
      ? `<div class="next peel">next typo in <b id="countdown">--:--:--</b></div>
         <div class="history peel">
           <div><b>${stats.played}</b><span>played</span></div>
           <div><b>${stats.streak}</b><span>in a row</span></div>
           <div><b>${stats.maxStreak}</b><span>most in a row</span></div>
           <div><b>${formatScore(stats.best)}</b><span>best score</span></div>
           <div><b>${formatScore(stats.average)}</b><span>average</span></div>
         </div>`
      : "";
  return `
    ${sign}
    ${pinned("board-typing", `<button class="tag peel" id="typing-btn">how you typed →</button>`)}
    <div class="dock results">
      <div class="stats peel">
        <div class="stat"><b>${Math.round(r.wpm)}</b><span>wpm</span></div>
        <div class="stat"><b>${Math.round(r.accuracy * 100)}%</b><span>accuracy</span></div>
        <div class="stat"><b><i>🔥</i>${r.bestCombo}</b><span>best streak</span></div>
        <div class="stat"><b>${(r.reactionMs / 1000).toFixed(2)}s</b><span>avg reaction</span></div>
      </div>
      <div class="peel">${runGridHtml(map, r.outcomes)}</div>
      <div class="result-actions ${kind} peel">${actions}</div>
      ${daily}
    </div>
    <button class="more" id="more-btn" aria-label="more below">more ↓</button>`;
}

export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}
