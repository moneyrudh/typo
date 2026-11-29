import {
  LAUNCH_DATE,
  MIN_SLOT_GAP_GAME,
  RUN_SPEED,
  RUN_TAIL_GAME,
  SLOWMO_RAMP_GAME,
  WORDS_PER_RUN,
  WINDOW_GAME_GAP,
  windowRealFor,
} from "../config";
import { createRng, type Rng } from "../engine/rng";
import { ACTIONS, MAX_LEVEL, OBSTACLES, PLATFORM_H } from "../game/actions";
import { buildTerrain, platformsFrom, type Stairs } from "../game/terrain";
import type { Action, Biome, DailyMap, ObstacleKind, Slot } from "../game/types";
import { CHUNKS, isStairs, LENGTH_BY_DIFFICULTY, wordCount, type Chunk } from "./chunks";
import { assignSkins } from "./skins";
import { poolFor, TRICKY } from "./words";

const CONTENT_VERSION = 3;
const FIRST_SLOT_GAME = 1.4; // run-up before the first word

type SlotPlan = { obstacle: ObstacleKind; action: Action; word: string; tricky: boolean; lead: number };
type Plan = SlotPlan | { stairs: 1 | -1 };

/** Game-seconds of running it takes to go up or down one flight of stairs. */
const STAIRS_GAME = 0.75;

/** The finale obstacle used for each action that has tricky words. */
const FINALE_OBSTACLE: Partial<Record<Action, ObstacleKind>> = {
  jump: "acunit",
  slide: "beam",
  vault: "railing",
  climb: "ledge",
};

export function todayString(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function dayNumber(date: string): number {
  const ms = Date.parse(`${date}T00:00:00Z`) - Date.parse(`${LAUNCH_DATE}T00:00:00Z`);
  return Math.floor(ms / 86_400_000) + 1;
}

export function generateDailyMap(date: string): DailyMap {
  const rng = createRng(`typo:${date}:v${CONTENT_VERSION}`);
  const biome: Biome = "city";

  const plans = planSlots(rng, biome);
  const { slots, stairs } = timeSlots(plans);
  const last = slots[slots.length - 1];
  const lastSpec = ACTIONS[last.action];
  const endT = Math.max(last.t2 + last.actionDur, last.hitT + lastSpec.crashDur) + RUN_TAIL_GAME;

  const terrain = buildTerrain(slots, stairs, RUN_SPEED * endT);
  const platforms = platformsFrom(terrain);
  // Own stream, so adding skins never changes which words a day gets.
  assignSkins(createRng(`typo:${date}:skins`), slots, platforms);

  return { date, day: dayNumber(date), biome, slots, terrain, platforms, endT };
}

/**
 * A run that doesn't count: a map seeded from a random day before launch, so it can't
 * spoil any daily (past or future).
 */
export function generatePracticeMap(): DailyMap {
  const launch = Date.parse(`${LAUNCH_DATE}T00:00:00Z`);
  const daysBack = 1 + Math.floor(Math.random() * 3000);
  const date = new Date(launch - daysBack * 86_400_000).toISOString().slice(0, 10);
  return { ...generateDailyMap(date), day: 0 };
}

/** Time until the next daily, in ms (dailies roll over at local midnight). */
export function msUntilNextDay(now = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime();
}

function planSlots(rng: Rng, biome: Biome): Plan[] {
  const chunks = CHUNKS.filter((c) => c.biomes.includes(biome));
  const used = new Set<string>();
  const plans: Plan[] = [];
  let words = 0;
  let prevChunk: Chunk | undefined;

  let level = 0; // 0 = street, 1 = rooftop…
  const regular = WORDS_PER_RUN - 1; // the finale is the last word
  while (words < regular) {
    const progress = words / regular;
    const want = progress < 0.25 ? 1 : progress < 0.6 ? 2 : 3;
    // Only chunks that fit exactly into the words left, so every run has the same count,
    // and that connect at the current level (pieces join like dominoes).
    const fits = chunks.filter((c) => wordCount(c) <= regular - words && levelAfter(c, level) !== null);
    let options = fits.filter((c) => c.difficulty === want && c !== prevChunk);
    if (options.length === 0) options = fits.filter((c) => c.difficulty <= want);
    if (options.length === 0) options = fits;
    const chunk = rng.pick(options);
    prevChunk = chunk;
    level = levelAfter(chunk, level)!;

    for (const cs of chunk.slots) {
      if (isStairs(cs)) {
        plans.push({ stairs: cs.stairs });
        continue;
      }
      const obstacle = rng.pick(cs.obstacles);
      const action = OBSTACLES[obstacle].action;
      const word = pickWord(rng, poolFor(action, biome), LENGTH_BY_DIFFICULTY[chunk.difficulty], used);
      plans.push({ obstacle, action, word, tricky: false, lead: (cs.lead ?? 0) + rng.next() * 0.35 });
      words++;
    }
  }

  // Finale: one tricky, longer synonym of the finale obstacle's action.
  const finales = (Object.keys(FINALE_OBSTACLE) as Action[]).filter((a) => fitsLevel(level + ACTIONS[a].rise));
  const finaleAction = rng.pick(finales);
  plans.push({
    obstacle: FINALE_OBSTACLE[finaleAction]!,
    action: finaleAction,
    word: rng.pick(TRICKY[finaleAction]!),
    tricky: true,
    lead: 0.6,
  });
  return plans;
}

const fitsLevel = (level: number) => level >= 0 && level <= MAX_LEVEL;

/**
 * The level a chunk ends on if started at `level`, or null if it doesn't connect there:
 * wrong starting level, leaving the course, or an obstacle that can't exist at that level.
 */
function levelAfter(chunk: Chunk, level: number): number | null {
  if ((chunk.at ?? 0) !== level) return null;
  for (const cs of chunk.slots) {
    if (isStairs(cs)) {
      level += cs.stairs;
    } else {
      // every obstacle choice in a slot must share the same move and level needs
      const spec = OBSTACLES[cs.obstacles[0]];
      if (level < (spec.minLevel ?? 0)) return null;
      level += ACTIONS[spec.action].rise;
    }
    if (!fitsLevel(level)) return null;
  }
  return level;
}

function pickWord(rng: Rng, pool: string[], [min, max]: [number, number], used: Set<string>): string {
  let candidates = pool.filter((w) => w.length >= min && w.length <= max && !used.has(w));
  if (candidates.length === 0) candidates = pool.filter((w) => !used.has(w));
  if (candidates.length === 0) candidates = pool;
  const word = rng.pick(candidates);
  used.add(word);
  return word;
}

/** Lay slots out on the timeline so no two windows, actions or crashes overlap. */
function timeSlots(plans: Plan[]): { slots: Slot[]; stairs: Stairs[] } {
  const slots: Slot[] = [];
  const stairs: Stairs[] = [];
  let prevEnd = FIRST_SLOT_GAME - SLOWMO_RAMP_GAME - WINDOW_GAME_GAP - MIN_SLOT_GAP_GAME;
  let elev = 0;

  for (const p of plans) {
    if ("stairs" in p) {
      // a flight of stairs right after the previous move, with no word
      const t0 = prevEnd + 0.15;
      const toElev = elev + p.stairs * PLATFORM_H;
      stairs.push({ x0: RUN_SPEED * t0, x1: RUN_SPEED * (t0 + STAIRS_GAME), y0: elev, y1: toElev });
      elev = toElev;
      prevEnd = t0 + STAIRS_GAME;
      continue;
    }
    const spec = ACTIONS[p.action];
    const windowReal = windowRealFor(p.word);
    const t2 = prevEnd + MIN_SLOT_GAP_GAME + SLOWMO_RAMP_GAME + WINDOW_GAME_GAP + p.lead;
    const hitT = t2 + spec.contact * spec.duration;
    const toElev = elev + spec.rise * PLATFORM_H;
    slots.push({
      index: slots.length,
      word: p.word,
      action: p.action,
      obstacle: p.obstacle,
      tricky: p.tricky,
      x: RUN_SPEED * hitT,
      elev,
      toElev,
      t1: t2 - WINDOW_GAME_GAP,
      t2,
      actionDur: spec.duration,
      hitT,
      windowReal,
      slowmo: WINDOW_GAME_GAP / windowReal,
      skin: 0, // set by assignSkins
    });
    elev = toElev;
    prevEnd = Math.max(t2 + spec.duration, hitT + spec.crashDur);
  }

  return { slots, stairs };
}
