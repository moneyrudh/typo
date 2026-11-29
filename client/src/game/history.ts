import type { Results } from "./session";

// The player's past daily runs, kept on this device until accounts exist on the server.
// Storage can be missing or throw (private mode, blocked site data), so every access is
// guarded and the game keeps working from memory for the session.

/** A daily run as saved: the results plus which day it was and whether it was finished. */
export type DayRecord = Results & {
  date: string;
  day: number;
  /** False if the run was cut short (page closed mid-run); unreached words count as missed. */
  complete: boolean;
};

type Store = { v: 1; days: Record<string, DayRecord>; seenHowTo: boolean; seenParry?: boolean };

const KEY = "typo:history";
let memory: Store = { v: 1, days: {}, seenHowTo: false };

function read(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as Store;
      if (s?.v === 1 && s.days) memory = s;
    }
  } catch {
    // keep the in-memory copy
  }
  return memory;
}

function write(s: Store) {
  memory = s;
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // storage unavailable: progress lasts for this session only
  }
}

export const history = {
  get: (date: string): DayRecord | undefined => read().days[date],
  put(rec: DayRecord) {
    const s = read();
    s.days[rec.date] = rec;
    write(s);
  },
  all: (): DayRecord[] => Object.values(read().days).sort((a, b) => a.date.localeCompare(b.date)),
  get seenHowTo() {
    return read().seenHowTo;
  },
  markHowTo() {
    const s = read();
    s.seenHowTo = true;
    write(s);
  },
  /** Whether the player has had a parry yet (the first one comes with a hint). */
  get seenParry() {
    return read().seenParry ?? false;
  },
  markParry() {
    const s = read();
    s.seenParry = true;
    write(s);
  },
};

export type HistoryStats = {
  played: number;
  /** Consecutive days played, ending today (or yesterday, if today isn't played yet). */
  streak: number;
  maxStreak: number;
  best: number;
  average: number;
};

export function historyStats(records: DayRecord[], today: string): HistoryStats {
  const played = new Set(records.map((r) => r.date));
  let maxStreak = 0;
  let run = 0;
  let prev: string | undefined;
  for (const r of records) {
    run = prev && addDays(prev, 1) === r.date ? run + 1 : 1;
    maxStreak = Math.max(maxStreak, run);
    prev = r.date;
  }
  let streak = 0;
  let d = played.has(today) ? today : addDays(today, -1);
  while (played.has(d)) {
    streak++;
    d = addDays(d, -1);
  }
  const scores = records.map((r) => r.score);
  return {
    played: records.length,
    streak,
    maxStreak,
    best: scores.length ? Math.max(...scores) : 0,
    average: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0,
  };
}

export function addDays(date: string, n: number): string {
  const t = Date.parse(`${date}T00:00:00Z`) + n * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}
