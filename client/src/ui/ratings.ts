import type { Action, SlotOutcome } from "../game/types";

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

/** What an outcome is called for a word; a parry has its own words (deflect, block, hit). */
export function outcomeLabel(action: Action, o: SlotOutcome): string {
  if (action !== "parry") return OUTCOME_LABEL[o];
  if (o === "missed") return "HIT!";
  return o === "perfect" || o === "great" ? "DEFLECT!" : "BLOCK";
}
