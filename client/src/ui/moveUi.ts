import type { Action, SlotOutcome } from "../game/types";

// How each move presents itself in the HUD, beyond the defaults: the plate's style and tag,
// what the status line says while its word is up, and its own names for outcomes. A move
// with no entry gets the plain plate, "type it!" and the usual rating labels.

/** A little katana for fight plates (the ⚔ emoji is missing from many fonts). */
const BLADE_ICON = `<svg class="blade" viewBox="0 0 44 22" aria-hidden="true"><path d="M2 15 L12 15 L12 11 L2 11 Z" fill="currentColor"/><rect x="12" y="7" width="3" height="12" rx="1" fill="currentColor"/><path d="M15 11.5 L36 9 Q41 9 42 11 L38 14.5 L15 14.5 Z" fill="var(--paper)" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>`;

export type MoveUi = {
  /** Extra classes on the word plate (see style.css). */
  plate: string;
  /** Icon shown before the move's name in the plate's tag. */
  icon: string;
  /** Status line while the word is up; `first` is shown the very first time. */
  hint: { first?: string; usual: string };
  /** Status line when the word is missed. */
  missed?: string;
  /** Its own names for outcomes. */
  labels?: Partial<Record<SlotOutcome, string>>;
};

export const MOVE_UI: Partial<Record<Action, MoveUi>> = {
  parry: {
    plate: "combat parry",
    icon: BLADE_ICON,
    hint: { first: "hit the last letter as the bar reaches the mark", usual: "wait for it… last letter on the mark" },
    missed: "you took the hit!",
    labels: { perfect: "DEFLECT!", great: "DEFLECT!", nice: "BLOCK", phew: "BLOCK", missed: "HIT!" },
  },
  strike: {
    plate: "combat",
    icon: BLADE_ICON,
    hint: { usual: "it's open — strike!" },
  },
};
