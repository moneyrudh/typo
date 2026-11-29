import type { Biome, ObstacleKind } from "../game/types";

// A chunk is a short, hand-authored stretch of course. The generator strings chunks
// together and fills each slot with a word. `lead` adds extra run-up (game-seconds)
// before a slot on top of the minimum spacing the generator enforces.
// Chunks connect by level: the generator only places a chunk where every step has an
// obstacle that can stand at that level (see ObstacleSpec.levels) and the climbs, drops and
// stairs keep the runner inside the biome's level range, so pieces always join up. Chunks
// don't name a level themselves: a jump chunk on a roof just gets rooftop obstacles.

export type ChunkSlot = {
  obstacles: ObstacleKind[]; // one is picked at random
  lead?: number;
};

/** Stairs between levels: sloped ground with no word, placed between slots. */
export type ChunkStairs = { stairs: 1 | -1 };

export type ChunkStep = ChunkSlot | ChunkStairs;

export type Chunk = {
  id: string;
  biomes: Biome[];
  difficulty: 1 | 2 | 3;
  slots: ChunkStep[];
};

export const isStairs = (s: ChunkStep): s is ChunkStairs => "stairs" in s;
export const wordCount = (c: Chunk) => c.slots.filter((s) => !isStairs(s)).length;

const JUMP: ObstacleKind[] = ["crate", "barrier", "acunit"];
const SLIDE: ObstacleKind[] = ["beam", "sign"];
const VAULT: ObstacleKind[] = ["railing", "bench"];
const UP: ChunkSlot = { obstacles: ["ledge"], lead: 0.2 };
const DOWN: ChunkSlot = { obstacles: ["edge"], lead: 0.15 };
// on the rooftops
const ROOF_JUMP: ChunkSlot = { obstacles: ["acunit", "crate"] };
const GAP: ChunkSlot = { obstacles: ["gap"], lead: 0.15 };
const WALL: ChunkSlot = { obstacles: ["wallgap"], lead: 0.2 };
const STAIRS_UP: ChunkStairs = { stairs: 1 };
const STAIRS_DOWN: ChunkStairs = { stairs: -1 };

export const CHUNKS: Chunk[] = [
  { id: "single_jump", biomes: ["city"], difficulty: 1, slots: [{ obstacles: JUMP, lead: 0.4 }] },
  { id: "single_slide", biomes: ["city"], difficulty: 1, slots: [{ obstacles: SLIDE, lead: 0.4 }] },
  { id: "single_vault", biomes: ["city"], difficulty: 1, slots: [{ obstacles: VAULT, lead: 0.4 }] },
  { id: "rooftop_quick", biomes: ["city"], difficulty: 1, slots: [UP, DOWN] },
  {
    id: "jump_slide",
    biomes: ["city"],
    difficulty: 1,
    slots: [{ obstacles: JUMP, lead: 0.3 }, { obstacles: SLIDE, lead: 0.2 }],
  },
  { id: "double_jump", biomes: ["city"], difficulty: 2, slots: [{ obstacles: JUMP }, { obstacles: JUMP }] },
  { id: "vault_slide", biomes: ["city"], difficulty: 2, slots: [{ obstacles: VAULT }, { obstacles: SLIDE }] },
  { id: "rooftop_hop", biomes: ["city"], difficulty: 2, slots: [UP, { obstacles: ["crate", "acunit"] }, DOWN] },
  { id: "rooftop_rail", biomes: ["city"], difficulty: 2, slots: [UP, { obstacles: ["railing"] }, DOWN] },
  {
    id: "slide_vault_jump",
    biomes: ["city"],
    difficulty: 2,
    slots: [{ obstacles: SLIDE }, { obstacles: VAULT }, { obstacles: JUMP }],
  },
  {
    id: "rooftop_run",
    biomes: ["city"],
    difficulty: 3,
    slots: [UP, { obstacles: ["acunit", "crate"] }, { obstacles: SLIDE }, DOWN],
  },
  {
    id: "gauntlet",
    biomes: ["city"],
    difficulty: 3,
    slots: [{ obstacles: SLIDE }, { obstacles: JUMP }, { obstacles: VAULT }],
  },
  {
    id: "street_to_roof",
    biomes: ["city"],
    difficulty: 3,
    slots: [{ obstacles: VAULT }, UP, { obstacles: JUMP }, DOWN],
  },

  // up to the rooftops, and stay there
  { id: "stairs_up", biomes: ["city"], difficulty: 1, slots: [STAIRS_UP, ROOF_JUMP] },
  { id: "vault_climb", biomes: ["city"], difficulty: 2, slots: [{ obstacles: VAULT }, UP] },

  // rooftop chunks (gaps only fit on a roof, so these only appear up there)
  { id: "roof_gap", biomes: ["city"], difficulty: 1, slots: [GAP] },
  { id: "roof_down", biomes: ["city"], difficulty: 1, slots: [ROOF_JUMP, DOWN] },
  { id: "stairs_down", biomes: ["city"], difficulty: 1, slots: [STAIRS_DOWN, { obstacles: JUMP }] },
  // quick ways back down, so a long rooftop stretch can always end
  { id: "roof_drop", biomes: ["city"], difficulty: 1, slots: [DOWN] },
  { id: "roof_gap_jump", biomes: ["city"], difficulty: 2, slots: [GAP, ROOF_JUMP] },
  { id: "roof_wallrun", biomes: ["city"], difficulty: 2, slots: [WALL] },
  { id: "roof_rail_gap", biomes: ["city"], difficulty: 2, slots: [{ obstacles: ["railing"] }, GAP] },
  { id: "roof_parkour", biomes: ["city"], difficulty: 3, slots: [GAP, WALL, ROOF_JUMP] },
  { id: "roof_dash", biomes: ["city"], difficulty: 3, slots: [ROOF_JUMP, { obstacles: ["beam"] }, GAP, DOWN] },
];

/**
 * An enemy fight, placed once per run around the middle (not picked like other chunks):
 * the ninja attacks (parry), then is left open (strike). Flat ground, any level.
 */
export const ENCOUNTER: Chunk = {
  id: "ninja",
  biomes: ["city"],
  difficulty: 2,
  slots: [{ obstacles: ["ninja"], lead: 0.35 }, { obstacles: ["opening"], lead: 0.1 }],
};

/** Word length range used for each chunk difficulty. */
export const LENGTH_BY_DIFFICULTY: Record<1 | 2 | 3, [number, number]> = {
  1: [2, 5],
  2: [3, 6],
  3: [4, 8],
};
