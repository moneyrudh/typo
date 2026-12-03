import { ACTIONS } from "./actions";
import type { DayRecord } from "./history";
import type { Results } from "./session";
import type { DailyMap, SlotOutcome } from "./types";

// What a run's keystrokes say about the player's typing (ROADMAP §4.5). Every word keeps a
// log of the keys pressed in its window and when; the results boards read speed, trouble
// letters and progress from these logs. Pure functions, no DOM: the server will replay the
// same logs to check scores (Phase 4).

/** The keys pressed for one word: `keys[i]` at `ms[i]` real ms after the word appeared. */
export type KeyLog = { word: string; keys: string; ms: number[] };
/** Backspace, as it's written into a log's `keys`. */
export const BACKSPACE = "<";

/** Whether pressing `ch` after `typed` is right: everything so far is right and so is `ch`. */
export function pressOk(word: string, typed: string, ch: string): boolean {
  return word.startsWith(typed) && word[typed.length] === ch;
}

/** One press as replayed: the letter that was due (if the word was right so far) and whether it landed. */
type Press = { key: string; due: string | undefined; ok: boolean; gap: number | null; done: boolean };

/** Replay a log press by press, as the session judged it. `gap` = ms since the previous press. */
function replay(log: KeyLog): Press[] {
  let typed = "";
  return [...log.keys].map((key, i) => {
    const gap = i > 0 ? log.ms[i] - log.ms[i - 1] : null;
    if (key === BACKSPACE) {
      typed = typed.slice(0, -1);
      return { key, due: undefined, ok: false, gap, done: false };
    }
    const due = log.word.startsWith(typed) ? log.word[typed.length] : undefined;
    const ok = pressOk(log.word, typed, key);
    typed += key;
    return { key, due, ok, gap, done: typed === log.word };
  });
}

// ---------- one run, word by word ----------

export type WordSpeed = {
  word: string;
  outcome: SlotOutcome;
  /** First key to the last, as words per minute; null if missed or a timing move (a parry waits on purpose). */
  wpm: number | null;
  /** Word appearing to the first key, ms; null if no key was pressed. */
  reactionMs: number | null;
};

export function wordSpeeds(map: DailyMap, logs: KeyLog[], outcomes: SlotOutcome[]): WordSpeed[] {
  return map.slots.map((slot, i) => {
    const log = logs[i] ?? { word: slot.word, keys: "", ms: [] };
    const presses = replay(log);
    const end = presses.findIndex((p) => p.done);
    const first = log.ms[0];
    const span = end > 0 ? (log.ms[end] - first) / 60_000 : 0;
    const timed = !ACTIONS[slot.action].timing;
    return {
      word: slot.word,
      outcome: outcomes[i],
      wpm: end > 0 && span > 0 && timed && outcomes[i] !== "missed" ? slot.word.length / 5 / span : null,
      reactionMs: first ?? null,
    };
  });
}

// ---------- letters, over many runs ----------

export type KeyStat = {
  key: string;
  hits: number; // pressed when due
  misses: number; // due, but another key was pressed
  /** Average ms from the previous key to this one, when it was hit; null with too few. */
  avgMs: number | null;
};

const SLOW_GAP_CAP = 2000; // a gap longer than this is a pause, not typing speed
const MIN_SAMPLES = 3; // a letter needs this many chances before it can be called out

/** Hits, misses and speed for every letter that was due in these logs. */
export function keyStats(logs: KeyLog[]): Map<string, KeyStat> {
  const stats = new Map<string, KeyStat & { sum: number; timed: number }>();
  const stat = (key: string) => {
    let s = stats.get(key);
    if (!s) stats.set(key, (s = { key, hits: 0, misses: 0, avgMs: null, sum: 0, timed: 0 }));
    return s;
  };
  for (const log of logs) {
    for (const p of replay(log)) {
      if (!p.due) continue; // backspaces, and presses after an earlier mistake
      if (!p.ok) {
        stat(p.due).misses++;
        continue;
      }
      const s = stat(p.key);
      s.hits++;
      // the first key of a word is reaction time, not typing speed
      if (p.gap !== null && p.gap < SLOW_GAP_CAP) {
        s.sum += p.gap;
        s.timed++;
      }
    }
  }
  const out = new Map<string, KeyStat>();
  for (const { key, hits, misses, sum, timed } of stats.values()) {
    out.set(key, { key, hits, misses, avgMs: timed >= MIN_SAMPLES ? sum / timed : null });
  }
  return out;
}

/**
 * How much trouble a letter gives the player: its miss rate (weighted up, mistakes cost the
 * most) plus how much slower than their usual key it is. 0 = fine; null = too few chances.
 */
export function trouble(s: KeyStat, usualMs: number): number | null {
  const chances = s.hits + s.misses;
  if (chances < MIN_SAMPLES) return null;
  const slow = s.avgMs !== null && usualMs > 0 ? Math.max(0, s.avgMs / usualMs - 1) : 0;
  return (2 * s.misses) / chances + slow;
}

/** The player's usual gap between keys (ms), over every letter. */
export function usualMs(stats: Map<string, KeyStat>): number {
  let sum = 0;
  let n = 0;
  for (const s of stats.values()) {
    if (s.avgMs === null) continue;
    sum += s.avgMs * s.hits;
    n += s.hits;
  }
  return n ? sum / n : 0;
}

const WEAK_COUNT = 3;
const WEAK_FROM = 0.15; // trouble below this isn't worth calling out

/** The letters that give the most trouble, worst first (at most a few, maybe none). */
export function weakKeys(stats: Map<string, KeyStat>): string[] {
  const usual = usualMs(stats);
  return [...stats.values()]
    .map((s) => ({ key: s.key, t: trouble(s, usual) ?? 0 }))
    .filter((k) => k.t >= WEAK_FROM)
    .sort((a, b) => b.t - a.t)
    .slice(0, WEAK_COUNT)
    .map((k) => k.key);
}

// ---------- the report the results boards show ----------

/** The boards down the street from the scoreboard, in order (see render/billboards.ts). */
export type BoardKind = "speed" | "keys" | "progress";
export const BOARD_ORDER: BoardKind[] = ["speed", "keys", "progress"];

export type DayPoint = { date: string; day: number; score: number; wpm: number; accuracy: number };

export type TypingReport = {
  /** This run, word by word. */
  words: WordSpeed[];
  wpm: number;
  /** Letters over the recent runs (this one included). */
  keys: Map<string, KeyStat>;
  usualMs: number;
  weak: string[];
  /** How many runs the letters come from. */
  runs: number;
  /** Past dailies, oldest first, ending with today's if it's played. */
  days: DayPoint[];
  today: string;
};

const KEY_RUNS = 10; // letters are judged over this many recent runs
const PROGRESS_DAYS = 14;

/** Everything the boards need from a run (`r`) and the saved dailies (`records`, oldest first). */
export function typingReport(map: DailyMap, r: Results, records: DayRecord[], today: string): TypingReport {
  // a daily is already among the records; a practice run isn't
  const recent = records.filter((d) => d.logs.length && d.date !== map.date).slice(-(KEY_RUNS - 1));
  const logs = [...recent.flatMap((d) => d.logs), ...r.logs];
  const keys = keyStats(logs);
  return {
    words: wordSpeeds(map, r.logs, r.outcomes),
    wpm: r.wpm,
    keys,
    usualMs: usualMs(keys),
    weak: weakKeys(keys),
    runs: recent.length + 1,
    days: records.slice(-PROGRESS_DAYS).map(({ date, day, score, wpm, accuracy }) => ({ date, day, score, wpm, accuracy })),
    today,
  };
}
