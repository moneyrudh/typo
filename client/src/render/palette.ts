import type { Biome, EnemyKind } from "../game/types";
import type { RigLook } from "./character/looks";
import type { FightStyle } from "./fightStyles";

// Risograph-style palettes: a paper colour, a dark ink and a couple of spot inks, plus a
// handful of material tints mixed from them for the 3D scene.
/** The hero's outfit — each biome can dress the runner differently. */
export type Outfit = {
  jacket: number;
  trim: number;
  pants: number;
  boots: number;
  soles: number;
  scarf: number;
  hair: number;
  gloves: number;
};

export type Palette = {
  paper: number;
  paperDark: number;
  ink: number;
  spotA: number; // main spot ink
  spotB: number; // misregistration / accent ink
  muted: number;
  sky: number;
  skin: number;
  wood: number;
  woodDark: number;
  metal: number;
  metalDark: number;
  brick: number;
  container: number;
  asphalt: number;
  window: number;
  buildings: number[];
  farBuildings: number[];
  skyline: [number, number];
  /** How the runner is dressed here: a look (see character/looks.ts) and its colours. */
  hero: HeroStyle;
  /** What the biome's enemies wear. */
  enemies: Record<EnemyKind, Outfit>;
};

/** How the runner looks, and how they fight (see fightStyles.ts). */
export type HeroStyle = { look: RigLook; outfit: Outfit; fight: FightStyle };

/** Ways the runner can be dressed (a biome picks one; `?hero=` in dev tries the others). */
export const HERO_STYLES = {
  classic: {
    look: "classic",
    fight: "blade",
    outfit: {
      jacket: 0x2f3a62,
      trim: 0xf5c518,
      pants: 0x2c2934,
      boots: 0xf4efe4,
      soles: 0x231f2b,
      scarf: 0xff4f6d,
      hair: 0x1d1a26,
      gloves: 0x231f2b,
    },
  },
  /** Streetwear: a pink tee, charcoal joggers, white high-tops with black, a black snapback. */
  drip: {
    look: "drip",
    fight: "street",
    outfit: {
      jacket: 0xff5a7d, // tee
      trim: 0xf4efe4, // crew neck rib
      // (the cap's logo, a gold T, is part of the look)
      pants: 0x3b3746, // joggers
      boots: 0xf4efe4, // sneakers
      soles: 0xf4efe4,
      // accent: snapback, high-top collars; kept lighter than the ink, or the riso print
      // treats it as ink and ghosts it (a pink see-through band under the brim)
      scarf: 0x423c55,
      hair: 0x1d1a26,
      gloves: 0xf6c48e, // bare hands
    },
  },
} satisfies Record<string, HeroStyle>;

export const PALETTES: Record<Biome, Palette> = {
  city: {
    paper: 0xf3e9d6,
    paperDark: 0xe4d6bd,
    ink: 0x231f2b,
    spotA: 0xf5c518,
    spotB: 0xff5a7d,
    muted: 0xa79d93,
    sky: 0xf6ead2,
    skin: 0xf6c48e,
    wood: 0xe9b44c,
    woodDark: 0xb9802f,
    metal: 0xc9c2b8,
    metalDark: 0x8f877e,
    brick: 0xe0705f,
    container: 0xff7d93,
    asphalt: 0x3a3540,
    window: 0x8fa6b3,
    buildings: [0xe9d9bb, 0xf3b9a6, 0xf2d27a, 0xd8cfc4, 0xffc2cd],
    farBuildings: [0xd9c7c0, 0xe3cfc6, 0xcfc0bb],
    skyline: [0xefc9c3, 0xe2c4bc],
    hero: HERO_STYLES.drip,
    enemies: {
      ninja: {
        jacket: 0x463f5c, // gi, kept lighter than the ink so it never reads as a hole
        trim: 0xff4f6d, // sash, lapels
        pants: 0x3b3550,
        boots: 0x564e6e, // tabi
        soles: 0x231f2b,
        scarf: 0xff4f6d, // headband
        hair: 0x3b3550, // hood + mask
        gloves: 0x564e6e,
      },
      brawler: {
        jacket: 0x7a9a6b, // sage hoodie
        trim: 0xf5c518, // beanie fold
        pants: 0x4a5a78, // jeans
        boots: 0xf4efe4, // sneakers
        soles: 0x231f2b,
        scarf: 0x7a9a6b,
        hair: 0xe0705f, // beanie
        gloves: 0xf6c48e, // bare hands
      },
    },
  },
};

export const hex = (n: number) => `#${n.toString(16).padStart(6, "0")}`;

/** Expose the palette to CSS so the DOM UI matches the canvas. */
export function applyPaletteToCss(p: Palette) {
  const root = document.documentElement.style;
  root.setProperty("--paper", hex(p.paper));
  root.setProperty("--paper-dark", hex(p.paperDark));
  root.setProperty("--ink", hex(p.ink));
  root.setProperty("--spot-a", hex(p.spotA));
  root.setProperty("--spot-b", hex(p.spotB));
  root.setProperty("--muted", hex(p.muted));
}
