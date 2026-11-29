import type { Biome } from "../game/types";

// Per-biome course rules. `levels` is the range of ground levels a run can use:
// 0 = street, 1+ = rooftops (each PLATFORM_H higher), negative = underground (sewers,
// subway, caves; they need the cutaway view, see the roadmap).
export const BIOMES: Record<Biome, { levels: [number, number] }> = {
  city: { levels: [0, 2] },
};
