import type { Action, Biome } from "../game/types";

// Every word must describe the move the runner actually performs, so pools are synonyms of
// the action. Lowercase a–z only. A word may appear in more than one pool (e.g. "hurdle").

export const CORE: Record<Action, string[]> = {
  // Running jump over a low obstacle.
  jump: [
    "jump", "hop", "leap", "bound", "spring", "bounce", "skip", "pounce", "hurdle", "soar",
    "clear", "launch", "boing",
  ],
  // Baseball slide under something low.
  slide: [
    "slide", "duck", "crouch", "slip", "skid", "glide", "scoot", "skim", "limbo", "stoop",
    "squat", "hunker", "dip", "lower", "skate", "slink",
  ],
  // Hands on the obstacle, legs swing over.
  vault: [
    "vault", "kong", "swing", "straddle", "scissor", "flip", "overleap", "leapfrog",
  ],
  // Jump at a wall, grab the ledge, pull up.
  climb: [
    "climb", "scale", "mount", "mantle", "ascend", "clamber", "scramble", "grab", "hoist",
    "shin", "pull", "haul", "rise",
  ],
  // Step off a ledge and land.
  drop: [
    "drop", "descend", "fall", "plunge", "dive", "sink", "alight", "land", "plop",
  ],
  // Long running jump across a gap between rooftops.
  leap: [
    "leap", "jump", "bound", "spring", "soar", "launch", "clear", "pounce", "hurdle",
  ],
  // Run sideways along a wall across a gap.
  wallrun: [
    "run", "dash", "sprint", "race", "rush", "bolt", "zoom", "scamper", "streak", "hurtle",
    "scurry", "careen", "wallrun",
  ],
  // Front flip over a low obstacle: a full forward rotation in the air.
  flip: [
    "flip", "frontflip", "somersault", "tumble", "spin", "whirl", "rotate", "salto", "roll",
  ],
  // Front flip off a ledge, down to the level below.
  flipoff: [
    "flip", "frontflip", "somersault", "tumble", "spin", "whirl", "rotate", "salto", "roll",
    "plunge", "dive",
  ],
  // Turn a blade aside. Always just "parry": it's a timing move, the word is the signal.
  parry: ["parry"],
  // Hit the enemy while its guard is open. No blade words: how the hit lands depends on the
  // hero's fight style (a punch, a kick, a cut; see render/fightStyles.ts).
  strike: [
    "strike", "hit", "punch", "smack", "whack", "knock", "thump", "bash", "sock", "slam",
    "clobber", "wallop", "pummel",
  ],
};

/** Longer / trickier synonyms, used once per run on the finale obstacle. */
export const TRICKY: Partial<Record<Action, string[]>> = {
  jump: ["catapult", "skyrocket", "springboard", "bunnyhop", "somersault", "leapfrog"],
  slide: ["hydroplane", "toboggan", "powerslide", "kneeslide", "slither"],
  vault: ["handspring", "somersault", "overleap", "springboard"],
  climb: ["mountaineer", "surmount", "clamber", "scramble", "boulder"],
  leap: ["springboard", "catapult", "skyrocket", "longjump"],
  flip: ["somersault", "frontflip"],
  strike: ["vanquish", "obliterate", "knockout", "haymaker"],
};

/** Optional biome-flavoured synonyms (still must match the action). */
export const BIOME_EXTRAS: Record<Biome, Partial<Record<Action, string[]>>> = {
  city: {},
};

export function poolFor(action: Action, biome: Biome): string[] {
  return [...new Set([...CORE[action], ...(BIOME_EXTRAS[biome][action] ?? [])])];
}
