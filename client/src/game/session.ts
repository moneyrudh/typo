import {
  BLOCK_POINTS,
  CLEAR_POINTS,
  MIN_CLEAR_POINTS,
  PARRY_ZONE_REAL,
  SLOWMO_EXIT_REAL,
  SLOWMO_RAMP_GAME,
  SPEED_POINTS,
  TYPO_PENALTY,
} from "../config";
import { lerp, smoothstep } from "../engine/math";
import { ACTIONS } from "./actions";
import { BACKSPACE, pressOk, type KeyLog } from "./typing";
import type { DailyMap, Rating, Slot, SlotOutcome } from "./types";

export type SlotState = "pending" | "active" | "typed" | "done" | "missed";

export type SlotRun = {
  state: SlotState;
  typed: string;
  keys: number; // letter keystrokes
  wrongKeys: number;
  activatedReal: number;
  firstKeyReal: number | null;
  completedReal: number;
  score: number; // 0..1
  rating: Rating | null;
  crashed: boolean;
  /** Parry slots: how the last letter landed (null until the word is typed). */
  parry: ParryResult | null;
  /** Every key pressed in the window, and when (see game/typing.ts). */
  log: KeyLog;
};

/** A deflect is the last letter pressed just before the blade lands; earlier is a block. */
export type ParryResult = "deflect" | "block";

const RATINGS: Rating[] = ["perfect", "great", "nice", "phew"];
const PERFECT_BAND = 0.4; // fraction of the window

/** Tier by the fraction of the window used to type the word; a typo costs one tier. */
export function rateWord(usedFraction: number, wrongKeys: number): Rating {
  const tier = usedFraction < PERFECT_BAND ? 0 : usedFraction < 0.6 ? 1 : usedFraction < 0.8 ? 2 : 3;
  return RATINGS[Math.min(3, tier + (wrongKeys > 0 ? 1 : 0))];
}

/** Points for one cleared word, 0..1: mostly for clearing it, a little for speed, minus typos. */
export function wordPoints(usedFraction: number, wrongKeys: number): number {
  const speed = Math.min(1, Math.max(0, (1 - usedFraction) / (1 - PERFECT_BAND)));
  const pts = CLEAR_POINTS + SPEED_POINTS * speed - TYPO_PENALTY * wrongKeys;
  return Math.max(MIN_CLEAR_POINTS, pts);
}

/** Deflect rates like a perfect word and a block like a nice one; a typo costs one tier. */
function parryRating(p: ParryResult, wrongKeys: number): Rating {
  return RATINGS[(p === "deflect" ? 0 : 2) + (wrongKeys > 0 ? 1 : 0)];
}

export type Results = {
  score: number; // out of `total`
  cleared: number;
  total: number;
  accuracy: number; // 0..1 over all letter keystrokes inside windows
  wpm: number; // typing speed over cleared words, first keystroke → completion (excludes reaction)
  reactionMs: number; // average time from word appearing to first key
  bestCombo: number;
  outcomes: SlotOutcome[];
  trickyCleared: boolean;
  /** One keystroke log per word, in order. */
  logs: KeyLog[];
};

export type SessionEvents = {
  wordStart?(slot: Slot): void;
  typed?(slot: Slot, run: SlotRun): void;
  wordComplete?(slot: Slot, run: SlotRun): void;
  wordMissed?(slot: Slot): void;
  action?(slot: Slot): void;
  crash?(slot: Slot): void;
  finish?(results: Results): void;
};

/**
 * Owns the game clock and the rules. Rendering reads from it; it never reads from rendering.
 *
 * Time model: `gameT` drives all motion. Before a slot's t1 the time scale eases down to the
 * slot's slow-mo factor; during the window game time is a direct function of real time so
 * the window always lasts exactly `windowReal`; after early completion it eases back to 1x.
 * The action (or crash run-up) always starts at t2.
 */
export class Session {
  readonly runs: SlotRun[];
  realT = 0;
  gameT = 0;
  timeScale = 1;
  score = 0;
  combo = 0;
  bestCombo = 0;
  finished = false;
  paused = false;
  private frozen = 0; // real seconds of hit-stop left
  private cursor = 0; // first slot not yet resolved at t2

  constructor(
    readonly map: DailyMap,
    private readonly events: SessionEvents = {},
  ) {
    this.runs = map.slots.map((slot) => ({
      state: "pending",
      typed: "",
      keys: 0,
      wrongKeys: 0,
      activatedReal: 0,
      firstKeyReal: null,
      completedReal: 0,
      score: 0,
      rating: null,
      crashed: false,
      parry: null,
      log: { word: slot.word, keys: "", ms: [] },
    }));
  }

  get current(): Slot | undefined {
    return this.map.slots[this.cursor];
  }

  /** 0 at normal speed, 1 at the deepest slow-mo of the current slot. */
  get slowness(): number {
    const s = this.current;
    if (!s || s.slowmo >= 1) return 0;
    return smoothstep((1 - this.timeScale) / (1 - s.slowmo));
  }

  /** Fraction of the current window left, or null outside a window. */
  get windowLeft(): number | null {
    const s = this.current;
    if (!s) return null;
    const r = this.runs[s.index];
    if (r.state !== "active") return null;
    return Math.max(0, 1 - (this.realT - r.activatedReal) / s.windowReal);
  }

  /**
   * Hit-stop: hold the whole game still for a moment (a perfect deflect). Only called
   * between windows, and the clock stops with it, so no window loses time.
   */
  freeze(realSec: number) {
    this.frozen = Math.max(this.frozen, realSec);
  }

  update(realDt: number): number {
    if (this.finished || this.paused) return 0;
    if (this.frozen > 0) {
      this.frozen -= realDt;
      return 0;
    }
    this.realT += realDt;
    const before = this.gameT;
    const s = this.current;
    const r = s && this.runs[s.index];

    if (s && r && r.state === "active") {
      this.timeScale = s.slowmo;
      this.gameT = Math.min(s.t2, s.t1 + (this.realT - r.activatedReal) * s.slowmo);
    } else {
      this.timeScale = 1;
      if (s && r && r.state === "pending") {
        const rampStart = s.t1 - SLOWMO_RAMP_GAME;
        if (this.gameT > rampStart) {
          this.timeScale = lerp(1, s.slowmo, smoothstep((this.gameT - rampStart) / SLOWMO_RAMP_GAME));
        }
      } else if (s && r && r.state === "typed") {
        this.timeScale = lerp(s.slowmo, 1, smoothstep((this.realT - r.completedReal) / SLOWMO_EXIT_REAL));
      }
      this.gameT += realDt * this.timeScale;
    }

    if (s && r) this.advanceSlot(s, r);
    this.checkCrashes();

    if (!this.finished && this.gameT >= this.map.endT) {
      this.finished = true;
      this.events.finish?.(this.results());
    }
    return this.gameT - before;
  }

  private advanceSlot(s: Slot, r: SlotRun) {
    if (r.state === "pending" && this.gameT >= s.t1) {
      r.state = "active";
      // Account for any overshoot past t1 so the window length stays exact.
      r.activatedReal = this.realT - (this.gameT - s.t1) / s.slowmo;
      this.events.wordStart?.(s);
    }
    if (r.state === "active" && this.realT - r.activatedReal >= s.windowReal) {
      this.gameT = s.t2;
      r.state = "missed";
      this.combo = 0;
      this.cursor++;
      this.events.wordMissed?.(s);
    } else if (r.state === "typed" && this.gameT >= s.t2) {
      r.state = "done";
      this.cursor++;
      this.events.action?.(s);
    }
  }

  private checkCrashes() {
    for (let i = Math.max(0, this.cursor - 2); i < this.cursor; i++) {
      const s = this.map.slots[i];
      const r = this.runs[i];
      if (r.state === "missed" && !r.crashed && this.gameT >= s.hitT) {
        r.crashed = true;
        this.events.crash?.(s);
      }
    }
  }

  type(ch: string) {
    const s = this.current;
    if (!s || this.paused) return;
    const r = this.runs[s.index];
    if (r.state !== "active" || r.typed.length >= s.word.length) return;

    const ok = pressOk(s.word, r.typed, ch);
    this.logKey(r, ch);
    r.keys++;
    r.firstKeyReal ??= this.realT;
    if (!ok) r.wrongKeys++;
    r.typed += ch;
    this.events.typed?.(s, r);

    if (r.typed === s.word) this.complete(s, r);
  }

  backspace() {
    const s = this.current;
    if (!s || this.paused) return;
    const r = this.runs[s.index];
    if (r.state !== "active" || r.typed.length === 0) return;
    r.typed = r.typed.slice(0, -1);
    this.logKey(r, BACKSPACE);
    this.events.typed?.(s, r);
  }

  private logKey(r: SlotRun, key: string) {
    r.log.keys += key;
    r.log.ms.push(Math.round((this.realT - r.activatedReal) * 1000));
  }

  private complete(s: Slot, r: SlotRun) {
    r.state = "typed";
    r.completedReal = this.realT;
    const used = this.realT - r.activatedReal;
    if (ACTIONS[s.action].timing) {
      // timing, not speed: only when the last letter lands counts
      r.parry = s.windowReal - used <= PARRY_ZONE_REAL ? "deflect" : "block";
      r.rating = parryRating(r.parry, r.wrongKeys);
      r.score = Math.max(MIN_CLEAR_POINTS, (r.parry === "deflect" ? 1 : BLOCK_POINTS) - TYPO_PENALTY * r.wrongKeys);
    } else {
      r.rating = rateWord(used / s.windowReal, r.wrongKeys);
      r.score = wordPoints(used / s.windowReal, r.wrongKeys);
    }
    this.score += r.score;

    if (r.wrongKeys === 0) {
      this.combo++;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
    } else {
      this.combo = 0;
    }
    this.events.wordComplete?.(s, r);
  }

  outcome(i: number): SlotOutcome | null {
    const r = this.runs[i];
    if (r.state === "missed") return "missed";
    if (r.state === "typed" || r.state === "done") return r.rating;
    return null;
  }

  results(): Results {
    let keys = 0;
    let wrong = 0;
    let letters = 0;
    let typingSec = 0;
    let reactionSum = 0;
    let reactions = 0;
    this.runs.forEach((r, i) => {
      keys += r.keys;
      wrong += r.wrongKeys;
      if (r.firstKeyReal !== null) {
        reactionSum += r.firstKeyReal - r.activatedReal;
        reactions++;
      }
      // timing moves (a parry) wait on purpose for the last letter: not counted in wpm
      const timed = !ACTIONS[this.map.slots[i].action].timing;
      if ((r.state === "typed" || r.state === "done") && r.firstKeyReal !== null && timed) {
        // from the first key, so a slow start shows up in reaction time, not in wpm
        letters += this.map.slots[i].word.length;
        typingSec += r.completedReal - r.firstKeyReal;
      }
    });
    const outcomes = this.map.slots.map((_, i) => this.outcome(i) ?? "missed");
    const trickyIdx = this.map.slots.findIndex((s) => s.tricky);
    return {
      score: this.score,
      cleared: outcomes.filter((o) => o !== "missed").length,
      total: outcomes.length,
      accuracy: keys === 0 ? 0 : (keys - wrong) / keys,
      wpm: typingSec === 0 ? 0 : letters / 5 / (typingSec / 60),
      reactionMs: reactions === 0 ? 0 : (reactionSum / reactions) * 1000,
      bestCombo: this.bestCombo,
      outcomes,
      trickyCleared: trickyIdx >= 0 && outcomes[trickyIdx] !== "missed",
      logs: this.runs.map((r) => r.log),
    };
  }
}
