# typo

A daily typing parkour game. Each day has one seeded course of 20 words. Typing a word in its
slow-mo window performs the move (jump, slide, vault, flip, parry, …); 20 points a run. The
menus live in the 3D world itself (a logo you sit on, a scoreboard you hop onto, signposts).

- `client/`: Vite + TypeScript (strict) + three.js. Everything playable today.
- `server/`: not built yet (daily maps, score validation, leaderboards; see ROADMAP Phase 4).
- `ROADMAP.md`: the plan. It's **untracked on purpose: never commit it**. Read it for the
  big picture and keep it updated when a phase moves.

```sh
cd client
npm run dev        # http://localhost:5173
npm run typecheck  # tsc --noEmit; must pass before anything is staged
npm run build      # typecheck + production build
```

## Code map (`client/src`)

| Folder | What lives there |
|---|---|
| `config.ts` | Tunables: frame units, run speed, timing windows, scoring. Numbers go here, not inline. |
| `layout.ts` | The frame's logical size for this screen (`view`), `fit()`, where the runner sits. |
| `game/` | Pure game logic, no three.js: `types`, `actions` (ACTIONS/OBSTACLES registries), `session` (the run clock, typing, slow-mo, ratings), `motion` (where the runner is at time t), `terrain`, `history` (localStorage `typo:history`), `typing` (keystroke logs and what they say: speeds, trouble letters, the boards' report). |
| `content/` | The seeded generator (`generator.ts`), chunks, biomes, word pools (`words.ts`), skins. |
| `render/` | three.js: `scene.ts` (courses, stages, camera), `world.ts` (the `City`: one per day, built in seeded chunks), `landmarks.ts` (logo, board, signs, doors), `obstacles.ts`, `enemy.ts`, `effects.ts`, `moveFx.ts`, `fightStyles.ts` (how each hero fights: weapons, move versions), `billboards.ts` (results boards), `riso.ts` (the print-look post pass), `palette.ts`, `character/` (rig, poses, move animations, looks, weapons). |
| `audio/` | `audio.ts` (the Web Audio engine: unlock on first gesture, mute, slow-mo low-pass, music hook) and `sounds.ts` (`SOUNDS`: every sound synthesised from a recipe, no files). |
| `ui/` | DOM: HUD, screens (HTML strings), peel/drift animations, ratings, share text. |
| `main.ts` | Wiring: modes, transitions between screens, the frame loop. |

Flow: `generator` makes a `DailyMap` (slots: word + action + obstacle + timing) → `Session` runs
the clock and judges typing → `Scene` draws the runner from `motion` + `MOVE_ANIMS` and fires
`MOVE_FX` → `Hud` shows the word. Game logic never imports render or UI.

## How the code should look

**Modular by default.** Read `.claude/skills/modular-by-default/SKILL.md` before adding any
kind of thing (move, obstacle, enemy, look, palette, screen). Things that vary by kind live in
`Record<Kind, Def>` registries and code looks the entry up; never `if (action === "parry")`.
Capabilities are flags on the entry (`fight`, `timing`, `draw`, `hidden`). A new move or
enemy should be one entry per registry plus its content, and a missing entry a compile error.

**Style** (match what's there):
- Small, named things. Named constants in SCREAMING_CASE at the top of a file, with a
  trailing comment giving units and meaning (`const HOP_DUR = 0.6; // game-seconds …`).
- A short header comment per file saying what it's for and how it fits; `/** … */` on
  exported functions and non-obvious members. Comments explain *why*, not what.
- Units in names or comments: world units (≈ 1 px of game view at z = 0), **game-seconds**
  (slowed by slow-mo) vs **real seconds** (wall clock). Never mix them silently.
- No new dependencies without a reason; three.js + DOM covers almost everything.
- Plain types and functions over classes, unless something owns state and lifetime (Scene,
  Course, Rig, Session).
- Free GPU resources you create (`dispose`), like `Course.dispose` / `World.dispose` do.
- No formatter is configured. **Don't run prettier**; match the surrounding layout by hand
  (long one-line data rows in pose tracks are deliberate).
- Edit with exact replacements; never slice files by line numbers in a script (it has
  eaten half a file before).

## Things that are easy to get wrong

- **Determinism.** Daily maps come from `createRng("typo:<date>:v<CONTENT_VERSION>")`. Anything
  that changes what the generator produces for a date must bump `CONTENT_VERSION` in
  `content/generator.ts`. Render-only randomness (buildings) uses its own seeds.
- **Fairness.** Word timing comes from `config.ts` (`windowRealFor`), the same on every device.
  Wide screens move the runner right so no more than `MAX_AHEAD` is visible ahead.
- **Layout.** The frame is in logical units: 450 wide minimum, keyboard panel `PANEL_H` tall,
  game view takes the rest (`view.w`, `view.gameH`). CSS reads `--frame-w`, `--frame-h`,
  `--game-h`, `--scale`. Don't hard-code 450/800/464 anywhere new; wide-only CSS goes in
  `@container (min-width: …)` on `#frame`.
- **World as UI.** Stages (`logo / modes / rise / run / finish / board`) are in `scene.ts`; DOM
  labels pin to world anchors via `anchorOnScreen`. Camera pans carry dock text with `Drift`;
  screens enter/leave with `peel`. Courses chain: practice `append`s a course after the board,
  and the passed one is dropped and disposed. The city is separate from courses: one `City`
  per day, so starting a run or practice only lays a course into it and never rebuilds the
  street on screen; chunks behind the camera are freed.
- **Signs read on their own.** Sign lettering is painted on the plank (`makeSignpost(pal,
  label)`); the DOM `.sign` button over it is transparent and only adds the click. Text that
  belongs to a place in the world (the results boards' columns) is pinned to it, so a wide
  screen showing several places shows all their text.
- `#frame` is `overflow: clip`, not `hidden`: focusing an element near the edge would
  otherwise scroll the whole frame sideways.
- **Keystroke logs.** Every word's window records `{ word, keys, ms }` (`<` = backspace) and
  it's saved with each daily. Right/wrong is never stored: `game/typing.ts` replays a log with
  the same `pressOk` the session judges by. Keep logs compact; localStorage is small.
- **Riso look.** `riso.ts` prints a pink ghost next to near-black ink. Colours that should read
  as dark but not "inked" (caps, eyes) must be a bit lighter than `ink` or they ghost and look
  see-through.
- **Character depth.** The rig's group is squashed in z; anything simulated (scarves, ribbons)
  must run in the group's local space (`group.worldToLocal`).

## Checking your work

Typecheck isn't enough for a game: look at it.
- Dev URL params (dev builds only): `?date=YYYY-MM-DD`, `?fresh` (start screen even when today
  is played; replaying overwrites it), `?sounds` (a soundboard to audition every sound), `?hero=classic|drip`, `?skin=…`, plus
  the map overrides in `devOverrides` in `main.ts`. `window.__typo` exposes the map, the
  session and the scene in dev, for driving runs from a script.
- Screenshots: headless Chrome via `puppeteer-core` with
  `--use-angle=swiftshader --enable-unsafe-swiftshader`, run against `vite --port 5199`.
  Keep these scripts and their screenshots **outside the repo** (a scratch directory).
  Check at a phone (450×800), a tall phone (390×844) and a desktop size (1440×900).
- Play the flow once in real time when timing or transitions change: menu → modes → back →
  start → a full run → results → practice.
- If the user sees an old version, it's the browser cache: a hard reload fixes it.

## Git and PRs

- `develop` is the default branch. Work on a feature branch, one PR per coherent change.
- **Stage exactly the files of the change** (`git add <paths>`), leave scratch files out, and
  don't commit until the user has reviewed. "push" / "ship" / "merge" from the user means:
  commit, push, open the PR (and merge it when they say merge).
- Commit messages: a short imperative summary line, a blank line, a body explaining what and
  why, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- PR bodies: summary bullets plus how it was checked, ending with
  `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.
- Never commit `ROADMAP.md`, screenshots or lab scripts.
