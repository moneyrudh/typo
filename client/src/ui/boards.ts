import { TARGET_WPM } from "../config";
import { BOARD_ORDER, type BoardKind, type TypingReport } from "../game/typing";
import { formatScore } from "./hud";

// The dock under each results board (ROADMAP §4.5): the billboard in the world draws the
// chart (render/billboards.ts); the dock says what it means, and moves between boards.
// One entry per BoardKind.

type BoardUi = {
  /** The lines under the board, as HTML. */
  dock(report: TypingReport): string;
};

const line = (html: string) => `<p class="how peel">${html}</p>`;
const note = (html: string) => `<p class="how small peel">${html}</p>`;

export const BOARD_UI: Record<BoardKind, BoardUi> = {
  speed: {
    dock(report) {
      const typed = report.words.filter((w) => w.wpm !== null);
      if (!typed.length) return line("No words finished this run, so no speeds yet.");
      const fastest = typed.reduce((a, b) => (b.wpm! > a.wpm! ? b : a));
      const starts = report.words.filter((w) => w.reactionMs !== null);
      const slowStart = starts.reduce((a, b) => (b.reactionMs! > a.reactionMs! ? b : a), starts[0]);
      const start = slowStart ? `<br />Slowest start: <b>${slowStart.word}</b>, ${(slowStart.reactionMs! / 1000).toFixed(2)}s to the first key.` : "";
      return [
        line(`<b>${Math.round(report.wpm)} wpm</b> this run · fastest <b>${fastest.word}</b> at ${Math.round(fastest.wpm!)}${start}`),
        note(`Each dot is a word, coloured by its rating; ✕ is a miss. The dashed line is the pace the words are timed for (${TARGET_WPM} wpm).`),
      ].join("");
    },
  },
  keys: {
    dock(report) {
      const from = `From your last ${report.runs === 1 ? "run" : `${report.runs} runs`}.`;
      if (!report.weak.length) {
        const enough = [...report.keys.values()].some((s) => s.hits + s.misses >= 3);
        return enough
          ? line(`No trouble letters: clean and even typing. ${from}`)
          : line("Not enough letters yet. Play a few runs and your trouble letters show up here.");
      }
      const letters = report.weak.map((k) => `<b class="key-chip">${k.toUpperCase()}</b>`).join(" ");
      return [
        line(`Trouble letters: ${letters}`),
        note(`The slowest or most missed keys, outlined on the board. ${from}`),
        `<button class="btn peel" id="focus-btn">PRACTISE THESE</button>`,
      ].join("");
    },
  },
  progress: {
    dock(report) {
      const { days } = report;
      if (!days.length) return line("Your dailies show up here, day by day.");
      const best = Math.max(...days.map((d) => d.score));
      const fastest = Math.max(...days.map((d) => d.wpm));
      const today = days.find((d) => d.date === report.today);
      const pb = today && days.length > 1 && today.score >= best;
      return [
        pb ? line(`<b>A personal best today!</b>`) : "",
        line(`Best score <b>${formatScore(best)}</b> · best speed <b>${Math.round(fastest)} wpm</b>`),
        note("Bars are scores (today's in pink); the dotted line is your wpm."),
      ].join("");
    },
  },
};

/**
 * Every board's lines, each in a column pinned under its billboard (main.ts keeps the
 * column's x on the billboard), so they ride the street with the camera and a wide screen
 * that shows several boards shows all their text.
 */
export function boardColumnsHtml(report: TypingReport): string {
  return BOARD_ORDER.map(
    (kind, i) => `<div class="anchor board-col" data-anchor="billboard-${i}" data-pin="x">${BOARD_UI[kind].dock(report)}</div>`,
  ).join("");
}

/** The way along the boards, at the bottom of the dock: ← back · one dot per board · next →. */
export function boardNavHtml(): string {
  const dots = BOARD_ORDER.map(() => `<i></i>`).join("");
  return `
    <div class="dock boards">
      <div class="board-nav peel">
        <button class="link" id="prev-btn">← back</button>
        <span class="dots">${dots}</span>
        <button class="link" id="next-btn">next →</button>
      </div>
    </div>`;
}
