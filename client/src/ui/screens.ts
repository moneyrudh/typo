import type { HistoryStats } from "../game/history";
import type { Results } from "../game/session";
import type { DailyMap } from "../game/types";
import { formatScore } from "./hud";
import { runGridHtml } from "./runGrid";

// HTML for the overlay screens. main.ts owns the flow and wires up the buttons.

export function menuHtml(map: DailyMap, stats: HistoryStats): string {
  const streak = stats.streak > 0 ? `<div class="streak-pill">📅 ${stats.streak} ${stats.streak === 1 ? "day" : "days"} in a row · keep it going</div>` : "";
  return `
    <button class="help" id="help-btn" aria-label="how to play">?</button>
    <div class="logo">typo</div>
    <div class="sub">daily #${map.day} · ${map.biome}</div>
    ${streak}
    <p class="how">20 words. Type each one before the slow-mo ends to pull off the move.
      One run a day — it counts once the first word appears.</p>
    <button class="btn" id="start-btn">START</button>
    <div class="hint">or press any letter</div>
    <button class="link" id="practice-btn">warm up with a practice run →</button>`;
}

export function howToHtml(): string {
  return `
    <div class="sub">how to play</div>
    <ol class="steps">
      <li><b>1</b><span>An obstacle comes up, time slows down and a word appears.</span></li>
      <li><b>2</b><span>Type the word before the timer runs out. Every word means the move,
        like <em>hop</em> for a jump or <em>duck</em> for a slide.</span></li>
      <li><b>3</b><span>Finish it and you pull off the move. Run out of time and you crash,
        but keep running.</span></li>
      <li><b>4</b><span>Each word is worth 1 point: clean and quick gets full marks. The last
        word is a tricky one.</span></li>
    </ol>
    <p class="how small">A new run every day at midnight, the same for everyone.</p>
    <button class="btn" id="howto-ok">GOT IT</button>`;
}

export type ResultsView = {
  map: DailyMap;
  r: Results;
  kind: "daily" | "practice";
  complete: boolean;
  stats?: HistoryStats;
};

export function resultsHtml({ map, r, kind, complete, stats }: ResultsView): string {
  const head =
    kind === "practice"
      ? `practice run · doesn't count`
      : `typo #${map.day} · ${complete ? "run complete" : "run cut short"}`;
  const actions =
    kind === "practice"
      ? `<button class="link" id="back-btn">← today's run</button>
         <button class="btn" id="again-btn">AGAIN</button>`
      : `<button class="link" id="practice-btn">practice run →</button>
         <button class="btn" id="share-btn">SHARE</button>`;
  const daily =
    kind === "daily" && stats
      ? `<div class="next">next typo in <b id="countdown">--:--:--</b></div>
         <div class="history">
           <div><b>${stats.played}</b><span>played</span></div>
           <div><b>${stats.streak}</b><span>in a row</span></div>
           <div><b>${stats.maxStreak}</b><span>most in a row</span></div>
           <div><b>${formatScore(stats.best)}</b><span>best score</span></div>
           <div><b>${formatScore(stats.average)}</b><span>average</span></div>
         </div>`
      : "";
  return `
    <div class="sub">${head}</div>
    <div class="big-score">${formatScore(r.score)}<small>/${r.total}</small></div>
    <div class="sub">${r.cleared}/${r.total} words cleared</div>
    <div class="stats">
      <div class="stat"><b>${Math.round(r.wpm)}</b><span>wpm</span></div>
      <div class="stat"><b>${Math.round(r.accuracy * 100)}%</b><span>accuracy</span></div>
      <div class="stat"><b><i>🔥</i>${r.bestCombo}</b><span>best streak</span></div>
      <div class="stat"><b>${(r.reactionMs / 1000).toFixed(2)}s</b><span>avg reaction</span></div>
    </div>
    ${runGridHtml(map, r.outcomes)}
    <div class="result-actions">${actions}</div>
    ${daily}`;
}

export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}
