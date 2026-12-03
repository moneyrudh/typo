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
import { ACTIONS, OBSTACLES, PLATFORM_H } from "../game/actions";
import { buildTerrain, platformsFrom, type Stairs } from "../game/terrain";
import type { Action, Biome, DailyMap, ObstacleKind, Slot } from "../game/types";
import { BIOMES } from "./biomes";
import { CHUNKS, isStairs, LENGTH_BY_DIFFICULTY, wordCount, type Chunk, type ChunkSlot } from "./chunks";
import { assignSkins } from "./skins";
import { poolFor, TRICKY } from "./words";

const CONTENT_VERSION = 6;
const FIRST_SLOT_GAME = 1.9; // run-up before the first word (incl. hopping off the logo)

type SlotPlan = { obstacle: ObstacleKind; action: Action; word: string; tricky: boolean; lead: number };
type Plan = SlotPlan | { stairs: 1 | -1 };

/** Game-seconds of running it takes to go up or down one flight of stairs. */
const STAIRS_GAME = 0.75;

/** Obstacles the finale can use, for each action that has tricky words. */
const FINALE_OBSTACLES: Partial<Record<Action, ChunkSlot>> = {
  jump: { obstacles: ["acunit", "crate", "barrier"] },
  slide: { obstacles: ["beam", "sign"] },
  vault: { obstacles: ["railing", "bench"] },
  climb: { obstacles: ["ledge"] },
  leap: { obstacles: ["gap"] },
  flip: { obstacles: ["acunit", "crate", "barrier"] },
  parry: { obstacles: ["ninja"] },
  strike: { obstacles: ["brawler"] },
};

/**
 * How many times one kind of object may appear in a run: unused objects first, then a
 * second appearance, raised further only if nothing else fits so runs always fill.
 * Structural pieces (walls to climb, edges to drop off) get one more than objects.
 */
const REPEAT_CAPS = [1, 2, 3, Infinity];
/** Chance per level above the street of steering the next chunk back down. */
const GRAVITY = 0.15;
/**
 * Enemies are placed like obstacles, one word each: how many a run gets (picked from this
 * list), and the first word (0-based) one can turn up on — the opening words are a warm-up.
 * After that, anywhere (the finale too), but never two fights in a row.
 */
const ENEMY_COUNTS = [1, 2, 2, 3];
const ENEMY_FROM = 3;
const MAX_ENEMIES = 3;
const ENEMIES: ChunkSlot = { obstacles: (Object.keys(OBSTACLES) as ObstacleKind[]).filter((k) => OBSTACLES[k].draw === "enemy") };

type Uses = Map<ObstacleKind, number>;
type Levels = [number, number];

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

/** `focus`: letters to favour when picking words (practice); dailies never pass it. */
export function generateDailyMap(date: string, focus = ""): DailyMap {
  const rng = createRng(`typo:${date}:v${CONTENT_VERSION}`);
  const biome: Biome = "city";

  const plans = planSlots(rng, biome, focus);
  const { slots, stairs, end } = timeSlots(plans);
  const endT = end + RUN_TAIL_GAME;

  const terrain = buildTerrain(slots, stairs, RUN_SPEED * endT);
  const platforms = platformsFrom(terrain);
  // Own stream, so adding skins never changes which words a day gets.
  assignSkins(createRng(`typo:${date}:skins`), slots, platforms);

  return { date, day: dayNumber(date), biome, slots, terrain, platforms, endT };
}

/**
 * A run that doesn't count: a map seeded from a random day before launch, so it can't
 * spoil any daily (past or future). `focus` letters (the player's weak ones) are favoured.
 */
export function generatePracticeMap(focus = ""): DailyMap {
  const launch = Date.parse(`${LAUNCH_DATE}T00:00:00Z`);
  const daysBack = 1 + Math.floor(Math.random() * 3000);
  const date = new Date(launch - daysBack * 86_400_000).toISOString().slice(0, 10);
  return { ...generateDailyMap(date, focus), day: 0 };
}

/** Time until the next daily, in ms (dailies roll over at local midnight). */
export function msUntilNextDay(now = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return next.getTime() - now.getTime();
}

function planSlots(rng: Rng, biome: Biome, focus: string): Plan[] {
  const chunks = CHUNKS.filter((c) => c.biomes.includes(biome));
  const range = BIOMES[biome].levels;
  const used = new Set<string>();
  const uses: Uses = new Map();
  const plans: Plan[] = [];
  let words = 0;
  let prevChunk: Chunk | undefined;

  let level = 0; // 0 = street, 1 = rooftop…
  const regular = WORDS_PER_RUN - 1; // the finale is the last word
  const fights = fightWords(rng, rng.pick(ENEMY_COUNTS), regular);
  let enemies = 0; // planned fights reached
  let placed = 0; // enemies actually placed
  let lastFight = -2; // word index of the last enemy
  while (words < regular) {
    // an enemy due here (unless the last word was one)
    if (enemies < fights.length && words >= fights[enemies] && words - lastFight > 1) {
      // a kind it hasn't used yet first (then any that fits here)
      let options = slotOptions(ENEMIES, level, range, uses, 1);
      if (!options.length) options = slotOptions(ENEMIES, level, range, uses, Infinity);
      enemies++;
      if (options.length) {
        placed++;
        const obstacle = rng.pick(options);
        uses.set(obstacle, (uses.get(obstacle) ?? 0) + 1);
        const action = OBSTACLES[obstacle].actions[0];
        const word = pickWord(rng, poolFor(action, biome), LENGTH_BY_DIFFICULTY[2], used, focus);
        plans.push({ obstacle, action, word, tricky: false, lead: 0.3 + rng.next() * 0.2 });
        lastFight = words++;
        prevChunk = undefined;
        continue;
      }
    }
    const progress = words / regular;
    const want = progress < 0.25 ? 1 : progress < 0.6 ? 2 : 3;
    // Chunks that fit exactly into the words left (so every run has the same count) and
    // connect at the current level, under the tightest repeat cap that leaves any option.
    let fits: Chunk[] = [];
    let cap = Infinity;
    for (cap of REPEAT_CAPS) {
      fits = chunks.filter((c) => wordCount(c) <= regular - words && walk(c, level, range, new Map(uses), cap) !== null);
      if (fits.length) break;
    }
    let options = fits.filter((c) => c.difficulty === want && c !== prevChunk);
    if (options.length === 0) options = fits.filter((c) => c.difficulty <= want);
    if (options.length === 0) options = fits;
    // the higher up, the likelier we head back towards the street
    if (level > 0 && rng.next() < GRAVITY * level) {
      const down = options.filter((c) => walk(c, level, range, new Map(uses), cap)! < level);
      if (down.length) options = down;
    }
    const chunk = rng.pick(options);
    prevChunk = chunk;

    for (const cs of chunk.slots) {
      if (isStairs(cs)) {
        plans.push({ stairs: cs.stairs });
        level += cs.stairs;
        continue;
      }
      let choices = slotOptions(cs, level, range, uses, cap);
      if (choices.length === 0) choices = slotOptions(cs, level, range, uses, Infinity);
      const obstacle = rng.pick(choices);
      uses.set(obstacle, (uses.get(obstacle) ?? 0) + 1);
      // any move that clears it, so the same obstacles ask for different words
      const action = rng.pick(OBSTACLES[obstacle].actions);
      level += ACTIONS[action].rise;
      const word = pickWord(rng, poolFor(action, biome), LENGTH_BY_DIFFICULTY[chunk.difficulty], used, focus);
      plans.push({ obstacle, action, word, tricky: false, lead: (cs.lead ?? 0) + rng.next() * 0.35 });
      words++;
    }
  }

  // Finale: one tricky, longer synonym of the finale obstacle's action.
  // the finale can be a fight too (not straight after one); it must be if none fit earlier
  const fightFinale = lastFight < words - 1 && placed < MAX_ENEMIES;
  const fits = (a: Action, cap: number) => slotOptions(FINALE_OBSTACLES[a]!, level, range, uses, cap).length > 0;
  const finaleOptions = (cap: number) =>
    (Object.keys(FINALE_OBSTACLES) as Action[]).filter(
      (a) => (placed === 0 ? isFight(a) : fightFinale || !isFight(a)) && fits(a, cap),
    );
  const cap = REPEAT_CAPS.slice(1).find((c) => finaleOptions(c).length)!;
  const finaleAction = rng.pick(finaleOptions(cap));
  const choices = slotOptions(FINALE_OBSTACLES[finaleAction]!, level, range, uses, cap);
  const finale = rng.pick(choices);
  level += riseOf(finale);
  plans.push({
    obstacle: finale,
    action: finaleAction,
    word: rng.pick(TRICKY[finaleAction]!),
    tricky: true,
    lead: 0.6,
  });
  // and back down to the street, where the scoreboard stands
  for (; level > 0; level--) plans.push({ stairs: -1 });
  return plans;
}

/**
 * Obstacles a chunk slot can use here: the obstacle stands at this level, its move keeps
 * the course inside the level range, and it hasn't hit the repeat cap.
 */
function slotOptions(cs: ChunkSlot, level: number, range: Levels, uses: Uses, cap: number): ObstacleKind[] {
  return cs.obstacles.filter((kind) => {
    const spec = OBSTACLES[kind];
    const [lo, hi] = spec.levels ?? [-Infinity, Infinity];
    const to = level + riseOf(kind);
    const fresh = (uses.get(kind) ?? 0) < (spec.structural ? cap + 1 : cap);
    return level >= lo && level <= hi && to >= range[0] && to <= range[1] && fresh;
  });
}

/**
 * Dry-run a chunk from `level`: the level it ends on, or null if some step has nothing
 * that fits (counts tentative uses into `uses`, taking the least-used option each time).
 */
function walk(chunk: Chunk, level: number, range: Levels, uses: Uses, cap: number): number | null {
  for (const cs of chunk.slots) {
    if (isStairs(cs)) {
      level += cs.stairs;
      if (level < range[0] || level > range[1]) return null;
      continue;
    }
    const options = slotOptions(cs, level, range, uses, cap);
    if (options.length === 0) return null;
    const kind = options.reduce((a, b) => ((uses.get(b) ?? 0) < (uses.get(a) ?? 0) ? b : a));
    uses.set(kind, (uses.get(kind) ?? 0) + 1);
    level += riseOf(kind);
  }
  return level;
}

const isFight = (a: Action) => !!ACTIONS[a].fight;

/** Which words (0-based, before the finale) get an enemy: `n` of them, none adjacent. */
function fightWords(rng: Rng, n: number, regular: number): number[] {
  const picked: number[] = [];
  for (const w of rng.shuffle(Array.from({ length: regular - ENEMY_FROM }, (_, i) => ENEMY_FROM + i))) {
    if (picked.length === n) break;
    if (picked.every((p) => Math.abs(p - w) > 1)) picked.push(w);
  }
  return picked.sort((a, b) => a - b);
}

/** Levels an obstacle takes the runner up or down (the same for all of its actions). */
const riseOf = (kind: ObstacleKind) => ACTIONS[OBSTACLES[kind].actions[0]].rise;

function pickWord(rng: Rng, pool: string[], [min, max]: [number, number], used: Set<string>, focus: string): string {
  let candidates = pool.filter((w) => w.length >= min && w.length <= max && !used.has(w));
  if (candidates.length === 0) candidates = pool.filter((w) => !used.has(w));
  if (candidates.length === 0) candidates = pool;
  // practice on weak letters: only the words with the most of them (when any have some)
  if (focus) {
    const hits = (w: string) => [...w].filter((ch) => focus.includes(ch)).length;
    const most = Math.max(...candidates.map(hits));
    if (most > 0) candidates = candidates.filter((w) => hits(w) === most);
  }
  const word = rng.pick(candidates);
  used.add(word);
  return word;
}

/** Lay slots out on the timeline so no two windows, actions or crashes overlap. */
function timeSlots(plans: Plan[]): { slots: Slot[]; stairs: Stairs[]; end: number } {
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

  // `end`: when the last move (or flight of stairs) is over
  return { slots, stairs, end: prevEnd };
}
