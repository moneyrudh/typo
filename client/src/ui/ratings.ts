import type { Action, SlotOutcome } from "../game/types";
import { MOVE_UI } from "./moveUi";

export const OUTCOME_LABEL: Record<SlotOutcome, string> = {
  perfect: "PERFECT!",
  great: "GREAT!",
  nice: "NICE",
  phew: "PHEW!",
  missed: "MISS",
};

export const OUTCOME_EMOJI: Record<SlotOutcome, string> = {
  perfect: "🟩",
  great: "🟦",
  nice: "🟨",
  phew: "🟧",
  missed: "🟥",
};

/** What an outcome is called for a word; some moves have their own words (a parry: deflect, block, hit). */
export function outcomeLabel(action: Action, o: SlotOutcome): string {
  return MOVE_UI[action]?.labels?.[o] ?? OUTCOME_LABEL[o];
}
