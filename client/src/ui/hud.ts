import { PARRY_ZONE_REAL } from "../config";
import type { SlotRun } from "../game/session";
import type { Slot } from "../game/types";
import { outcomeLabel } from "./ratings";

/** A little katana for fight plates (the ⚔ emoji is missing from many fonts). */
const BLADE_ICON = `<svg class="blade" viewBox="0 0 44 22" aria-hidden="true"><path d="M2 15 L12 15 L12 11 L2 11 Z" fill="currentColor"/><rect x="12" y="7" width="3" height="12" rx="1" fill="currentColor"/><path d="M15 11.5 L36 9 Q41 9 42 11 L38 14.5 L15 14.5 Z" fill="var(--paper)" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>`;

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

export class Hud {
  private score = $("#hud-score");
  private combo = $("#hud-combo");
  private progressFill = $("#hud-progress-fill");
  private progressLabel = $("#hud-progress-label");
  private word = $("#word");
  private wordLetters = $("#word-letters");
  private wordTag = $("#word-tag");
  private timer = $("#word-timer-wrap");
  private timerFill = $("#word-timer-fill");
  private timerZone = $("#word-timer-zone");
  /** Parry plates charge towards a mark instead of draining (timing, not speed). */
  private parry = false;
  private zone = 0; // fraction of the window that counts as a deflect
  private vignette = $("#vignette");
  private popups = $("#popups");
  private shownScore = 0;
  private targetScore = 0;

  reset(total: number) {
    this.shownScore = 0;
    this.targetScore = 0;
    this.score.textContent = formatScore(0);
    this.setStreak(0);
    this.setProgress(0, total);
    this.word.className = "hidden";
    this.vignette.style.opacity = "0";
  }

  setScore(score: number) {
    this.targetScore = score;
  }

  setStreak(combo: number) {
    this.combo.textContent = combo > 0 ? `🔥 ${combo}` : "";
    this.combo.classList.toggle("bump", false);
    if (combo > 0) {
      void this.combo.offsetWidth;
      this.combo.classList.add("bump");
    }
  }

  setProgress(done: number, total: number) {
    this.progressFill.style.width = `${(done / total) * 100}%`;
    this.progressLabel.textContent = `${done}/${total}`;
  }

  showWord(slot: Slot) {
    this.wordLetters.replaceChildren(
      ...[...slot.word].map((ch) => {
        const span = document.createElement("span");
        span.className = "l";
        span.textContent = ch;
        return span;
      }),
    );
    const fight = slot.action === "parry" || slot.action === "strike";
    // a fight can be the tricky finale too: it keeps its fight plate, with the star
    if (fight) this.wordTag.innerHTML = `${slot.tricky ? "★ " : BLADE_ICON}${slot.action}${slot.tricky ? " · tricky" : ""}`;
    else this.wordTag.textContent = slot.tricky ? "★ tricky" : "";
    this.word.className = `show${this.plateClass(slot)}`;
    this.timer.style.visibility = "visible";
    this.parry = slot.action === "parry";
    this.zone = this.parry ? Math.min(0.5, PARRY_ZONE_REAL / slot.windowReal) : 0;
    this.timerZone.style.width = `${this.zone * 100}%`;
    this.timer.style.setProperty("--zone", `${this.zone * 100}%`);
    this.timerZone.classList.remove("now");
    this.timer.classList.remove("now");
    this.updateTyped(slot, { typed: "" } as SlotRun);
  }

  private plateClass(slot: Slot) {
    if (slot.action === "parry") return " combat parry";
    if (slot.action === "strike") return " combat";
    return slot.tricky ? " tricky" : "";
  }

  updateTyped(slot: Slot, run: Pick<SlotRun, "typed">) {
    const spans = this.wordLetters.children;
    let ok = true;
    for (let i = 0; i < spans.length; i++) {
      const span = spans[i] as HTMLElement;
      if (i < run.typed.length) {
        ok = ok && run.typed[i] === slot.word[i];
        span.className = ok ? "l correct" : "l wrong";
        span.textContent = ok ? slot.word[i] : run.typed[i];
      } else {
        span.className = i === run.typed.length ? "l caret" : "l";
        // a parry's last letter is the deflect: it glows and waits for the mark
        if (this.parry && i === spans.length - 1) span.className += " last";
        span.textContent = slot.word[i];
      }
    }
  }

  wordComplete(slot: Slot, run: SlotRun) {
    this.word.className = `show${this.plateClass(slot)} stamp`;
    this.timer.style.visibility = "hidden";
    const rating = run.rating ?? "phew";
    this.popup(outcomeLabel(slot.action, rating), rating);
  }

  wordMissed(slot: Slot) {
    this.word.className = `show${this.plateClass(slot)} miss`;
    this.timer.style.visibility = "hidden";
    this.popup(outcomeLabel(slot.action, "missed"), "missed");
  }

  private popup(text: string, kind: string) {
    const el = document.createElement("div");
    el.className = `popup ${kind}`;
    el.textContent = text;
    this.popups.appendChild(el);
    el.addEventListener("animationend", () => el.remove());
  }

  /** Per-frame bits: window timer, slow-mo vignette, rolling score. */
  frame(windowLeft: number | null, slowness: number, realDt: number) {
    if (windowLeft !== null) {
      if (this.parry) {
        this.timerFill.style.transform = `scaleX(${1 - windowLeft})`;
        this.timerFill.classList.remove("low");
        const now = windowLeft <= this.zone;
        this.timerZone.classList.toggle("now", now);
        this.timer.classList.toggle("now", now);
      } else {
        this.timerFill.style.transform = `scaleX(${windowLeft})`;
        this.timerFill.classList.toggle("low", windowLeft < 0.3);
      }
    }
    this.vignette.style.opacity = slowness.toFixed(3);

    if (this.shownScore !== this.targetScore) {
      const gap = this.targetScore - this.shownScore;
      this.shownScore = Math.abs(gap) < 0.01 ? this.targetScore : this.shownScore + gap * Math.min(1, realDt * 8);
      this.score.textContent = formatScore(this.shownScore);
    }
  }
}

/** Scores are out of the word count, shown with one decimal. */
export const formatScore = (n: number) => (Math.floor(n * 10) / 10).toFixed(1);
