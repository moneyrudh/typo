import type { Voice } from "./audio";

// The sound registry: one recipe per sound, synthesised from oscillators and noise. They're
// short and a little lo-fi, like the riso print: paper taps for keys, inky thuds for
// landings, a ringing metal clang for the parry. Pitch and gain are set per play (audio.ts).

export type SoundId =
  | "key"
  | "keyWrong"
  | "backspace"
  | "stamp"
  | "perfect"
  | "great"
  | "nice"
  | "phew"
  | "miss"
  | "step"
  | "whoosh"
  | "land"
  | "scrape"
  | "crash"
  | "clang"
  | "clank"
  | "blink"
  | "shing"
  | "bonk"
  | "tap"
  | "swish"
  | "fanfare";

type Recipe = (v: Voice) => void;

// ---------- building blocks ----------

/** An attack-decay envelope on a gain node: up to `peak` in `a`, down to silence by `a + d`. */
function env(v: Voice, peak: number, a: number, d: number, at = 0): GainNode {
  const g = v.ctx.createGain();
  const t = v.t + at;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  g.connect(v.out);
  return g;
}

/** A tone gliding from `f0` to `f1` Hz over `dur`, through an envelope. */
function tone(v: Voice, type: OscillatorType, f0: number, f1: number, peak: number, a: number, d: number, at = 0) {
  const o = v.ctx.createOscillator();
  o.type = type;
  const t = v.t + at;
  o.frequency.setValueAtTime(f0 * v.pitch, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(1, f1 * v.pitch), t + a + d);
  o.connect(env(v, peak, a, d, at));
  o.start(t);
  o.stop(t + a + d + 0.02);
}

/** A burst of filtered noise; the filter's centre glides from `f0` to `f1`. */
function noise(v: Voice, type: BiquadFilterType, f0: number, f1: number, q: number, peak: number, a: number, d: number, at = 0) {
  const src = v.ctx.createBufferSource();
  src.buffer = v.noise;
  const f = v.ctx.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  const t = v.t + at;
  f.frequency.setValueAtTime(f0 * v.pitch, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * v.pitch), t + a + d);
  src.connect(f).connect(env(v, peak, a, d, at));
  // a random start so repeated sounds don't share the same grain
  src.start(t, Math.random() * 0.5);
  src.stop(t + a + d + 0.02);
}

/** A few notes in a row (Hz), each `step` apart. */
function arp(v: Voice, type: OscillatorType, notes: number[], step: number, peak: number, d: number) {
  notes.forEach((n, i) => tone(v, type, n, n, peak, 0.005, d, i * step));
}

// note frequencies used by the stings
const C5 = 523.25, E5 = 659.25, G5 = 783.99, C6 = 1046.5, D5 = 587.33, A4 = 440, F4 = 349.23, E4 = 329.63, C4 = 261.63;

// ---------- the sounds ----------

export const SOUNDS: Record<SoundId, Recipe> = {
  // typing: a papery tap, a dull wrong-key thunk, a soft backspace tick
  key: (v) => {
    noise(v, "bandpass", 3200, 2200, 1.2, 0.35, 0.002, 0.035);
    tone(v, "triangle", 1800, 900, 0.08, 0.002, 0.03);
  },
  keyWrong: (v) => {
    tone(v, "square", 180, 120, 0.12, 0.003, 0.09);
    noise(v, "lowpass", 900, 300, 1, 0.2, 0.002, 0.06);
  },
  backspace: (v) => noise(v, "highpass", 2500, 4000, 0.8, 0.18, 0.002, 0.03),

  // a word done: a rubber stamp hitting paper
  stamp: (v) => {
    tone(v, "sine", 160, 60, 0.6, 0.003, 0.12);
    noise(v, "lowpass", 2400, 400, 0.9, 0.45, 0.002, 0.08);
  },

  // ratings: brighter and longer the better it went
  perfect: (v) => arp(v, "triangle", [C5, E5, G5, C6], 0.055, 0.22, 0.22),
  great: (v) => arp(v, "triangle", [C5, E5, G5], 0.06, 0.2, 0.2),
  nice: (v) => arp(v, "triangle", [D5, G5], 0.07, 0.18, 0.18),
  phew: (v) => arp(v, "sine", [A4, E5], 0.1, 0.16, 0.2),
  miss: (v) => {
    tone(v, "sawtooth", 220, 110, 0.12, 0.01, 0.35);
    tone(v, "sawtooth", 233, 116, 0.08, 0.01, 0.35);
  },

  // the body: footsteps, take-off, landing, sliding
  step: (v) => noise(v, "lowpass", 700, 200, 1, 0.28, 0.003, 0.05),
  whoosh: (v) => noise(v, "bandpass", 500, 1800, 1.2, 1.4, 0.06, 0.16),
  land: (v) => {
    tone(v, "sine", 120, 50, 0.5, 0.003, 0.14);
    noise(v, "lowpass", 900, 200, 1, 0.4, 0.002, 0.1);
  },
  scrape: (v) => noise(v, "bandpass", 1800, 900, 0.7, 0.25, 0.03, 0.4),
  crash: (v) => {
    tone(v, "sine", 140, 40, 0.6, 0.003, 0.25);
    noise(v, "lowpass", 2000, 150, 0.8, 0.55, 0.003, 0.3);
    noise(v, "bandpass", 3000, 1200, 2, 0.15, 0.02, 0.2, 0.05);
  },

  // the fights: a ringing clang for a deflect (the signature), a shorter clank for a block
  clang: (v) => {
    for (const [f, g] of [[1220, 0.2], [1870, 0.13], [2960, 0.09], [4410, 0.05]] as const) tone(v, "sine", f, f * 0.995, g, 0.002, 1.1);
    noise(v, "highpass", 4000, 6000, 0.7, 0.35, 0.001, 0.05);
  },
  clank: (v) => {
    for (const [f, g] of [[900, 0.16], [1400, 0.1]] as const) tone(v, "square", f, f * 0.98, g, 0.002, 0.18);
    noise(v, "bandpass", 2500, 1500, 1.5, 0.25, 0.001, 0.06);
  },
  blink: (v) => noise(v, "bandpass", 3000, 600, 2, 0.3, 0.01, 0.15),
  shing: (v) => {
    noise(v, "highpass", 5000, 9000, 1, 0.3, 0.005, 0.25);
    tone(v, "sine", 2600, 3400, 0.08, 0.005, 0.4);
  },
  bonk: (v) => {
    tone(v, "triangle", 420, 180, 0.4, 0.002, 0.16);
    noise(v, "lowpass", 1200, 300, 1, 0.3, 0.002, 0.08);
  },

  // the screens: a button tap, the camera panning along the street, the score coming up
  tap: (v) => tone(v, "triangle", 660, 520, 0.14, 0.002, 0.06),
  swish: (v) => noise(v, "bandpass", 300, 1400, 1, 0.9, 0.12, 0.25),
  fanfare: (v) => {
    arp(v, "triangle", [C4, E4, F4, G5 / 2], 0.09, 0.16, 0.18);
    tone(v, "triangle", C5, C5, 0.18, 0.01, 0.6, 0.38);
    tone(v, "triangle", E5, E5, 0.12, 0.01, 0.6, 0.38);
  },
};
