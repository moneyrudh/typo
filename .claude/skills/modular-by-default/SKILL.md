---
name: modular-by-default
description: Use whenever adding or changing a kind of thing in typo (a move, obstacle, enemy, look, biome, rating, screen, UI variant) or when about to write a conditional on a kind (`if (action === "parry")`, `kind === "ninja" ? … : …`, a switch over kinds). Keeps the codebase data-driven: things that vary by kind live in registries, not in branches.
---

# Modular by default

typo is built from registries: one table per kind of thing, one entry per member, and code that
looks the entry up instead of asking "which one is this?". Adding a member should mean adding an
entry, not editing every place that branches on kinds.

## The rule

- **No conditionals on a kind's identity** outside its own entry. Not `if (slot.action === "parry")`,
  not `obstacle === "ninja" ? a : b`, not a `switch` over kinds that does different work per case.
- Instead: **put the difference in the entry** (a field, a flag, a function) and have the code read it.
  - Different behaviour → a function in the entry (`behave`, `shape`, `fire`).
  - Different look or numbers → data in the entry (`look`, `levels`, `duration`).
  - A capability some members have → an optional flag (`fight`, `timing`, `draw`), checked as a
    capability (`if (ACTIONS[a].timing)`), never as a name.
  - Optional per-kind extras → `Partial<Record<Kind, …>>`, with a sensible default when absent.
- A new member is one entry (plus its content: words, art, palette). If adding one forces edits in
  unrelated files, the abstraction is missing — fix that first.

## The registries (extend these; don't branch around them)

| What | Where | Keyed by |
|---|---|---|
| Move timing, height change, flags (`fight`, `timing`) | `game/actions.ts` `ACTIONS` | `Action` |
| Obstacles: which actions clear them, size, levels, how drawn | `game/actions.ts` `OBSTACLES` | `ObstacleKind` |
| Move animation (tracks, shaping, IK, `hidden`, `holdCamera`) | `render/character/anim.ts` `MOVE_ANIMS` | `Action` |
| Move effects (beats, trails, impacts, the move's `sound`; beats call `fx.sound`) | `render/moveFx.ts` `MOVE_FX` | `Action` |
| Fight styles: the hero's weapons per fight move, and moves done their own way (several versions, one picked per slot). Look moves up with `moveVersion(style, slot)`, not `MOVE_ANIMS`/`MOVE_FX` directly | `render/fightStyles.ts` `FIGHT_STYLES` | `FightStyle` (a `HeroStyle` field) |
| Sounds (synth recipes; ratings have a sound of the same name) | `audio/sounds.ts` `SOUNDS` | `SoundId` |
| Move HUD presentation (plate, tag, hints, outcome names) | `ui/moveUi.ts` `MOVE_UI` | `Action` (partial) |
| Obstacle meshes | `render/obstacles.ts` `BUILDERS` | `ObstacleKind` (partial) |
| Enemies (look, weapon, trails, choreography) | `render/enemy.ts` `ENEMIES` | `EnemyKind` |
| Character looks (neckwear, head) | `render/character/looks.ts` `LOOKS` | `RigLook` |
| Word pools | `content/words.ts` `CORE`, `TRICKY` | `Action` |
| Results boards: what each billboard paints | `render/billboards.ts` `BILLBOARDS` | `BoardKind` |
| Results boards: the dock text under each | `ui/boards.ts` `BOARD_UI` | `BoardKind` |
| Biomes, palettes, outfits, skins | `content/biomes.ts`, `render/palette.ts`, `content/skins.ts` | `Biome` / kind |

Type registries as `Record<Kind, Def>` so a new kind that's missing an entry is a compile error.

## Where a plain conditional is fine

- Rules that are genuinely one-off and read best in one place, with no second case in sight.
  Don't build a registry for a single member; do it when the second one arrives.
- Branches on state, not identity (`run.state === "missed"`, `t < slot.t2`): those are logic, not kinds.
- Inside an entry's own function (the ninja's `behave` can branch on how the parry went).

## Checklist before finishing a change

1. Did I write `=== "<some kind>"` or a switch over kinds outside that kind's entry? Move it into the entry.
2. Could someone add the next enemy / move / look by adding one entry? If not, what would they have to touch?
3. Are capability checks phrased as capabilities (`fight`, `timing`), not names?
4. Is every new per-kind table typed so a missing entry fails the build?
