import type { Voice } from "./audio";

// The sound registry: one recipe per sound, synthesised from sine tones and filtered noise.
// The aim is crisp and quiet, like a well-made hand-drawn game: soft rounded attacks, no
// buzzy waveforms, short bodies, and a little of the shared room (audio.ts) for an airy tail
// on the tonal sounds. Pitch and gain are set per play.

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
  | "punch"
  | "tap"
  | "swish"
  | "fanfare";

type Recipe = (v: Voice) => void;

// ---------- building blocks ----------

type Shape = {
  /** Peak level, seconds to reach it, seconds to die away. */
  peak: number;
  a: number;
  d: number;
  /** Start this long after the sound does. */
  at?: number;
  /** How much goes to the room (0 = dry). */
  wet?: number;
};

/** An envelope: up to `peak` in `a`, an exponential fall to silence by `a + d`. */
function env(v: Voice, { peak, a, d, at = 0, wet = 0 }: Shape): GainNode {
  const g = v.ctx.createGain();
  const t = v.t + at;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  g.connect(v.out);
  if (wet > 0) {
    const send = v.ctx.createGain();
    send.gain.value = wet;
    g.connect(send).connect(v.room);
  }
  return g;
}

/** A pure tone gliding from `f0` to `f1` Hz. */
function tone(v: Voice, f0: number, f1: number, shape: Shape, type: OscillatorType = "sine") {
  const o = v.ctx.createOscillator();
  o.type = type;
  const t = v.t + (shape.at ?? 0);
  const end = t + shape.a + shape.d;
  o.frequency.setValueAtTime(f0 * v.pitch, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(1, f1 * v.pitch), end);
  o.connect(env(v, shape));
  o.start(t);
  o.stop(end + 0.02);
}

/** Filtered noise; the filter glides from `f0` to `f1` Hz. */
function noise(v: Voice, type: BiquadFilterType, f0: number, f1: number, q: number, shape: Shape) {
  const src = v.ctx.createBufferSource();
  src.buffer = v.noise;
  const f = v.ctx.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  const t = v.t + (shape.at ?? 0);
  const end = t + shape.a + shape.d;
  f.frequency.setValueAtTime(f0 * v.pitch, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * v.pitch), end);
  src.connect(f).connect(env(v, shape));
  // a random start so repeated sounds don't share the same grain
  src.start(t, Math.random() * 0.5);
  src.stop(end + 0.02);
}

/**
 * A soft bell: a sine with two quiet overtones that die faster than it does, into the room.
 * The overtones are slightly inharmonic, which is what makes it read as struck, not beeped.
 */
function bell(v: Voice, f: number, peak: number, d: number, at = 0, wet = 0.35) {
  tone(v, f, f, { peak, a: 0.004, d, at, wet });
  tone(v, f * 2.01, f * 2.01, { peak: peak * 0.28, a: 0.003, d: d * 0.45, at, wet });
  tone(v, f * 3.02, f * 3.02, { peak: peak * 0.1, a: 0.002, d: d * 0.25, at, wet });
}

// notes (Hz)
const C4 = 261.63, E4 = 329.63, A4 = 440, C5 = 523.25, E5 = 659.25, G5 = 783.99, A5 = 880, C6 = 1046.5;

// ---------- the sounds ----------

export const SOUNDS: Record<SoundId, Recipe> = {
  // typing: a small woody tock per key, a soft low knock for a wrong one, a tiny tick back
  key: (v) => {
    tone(v, 1500, 1150, { peak: 0.09, a: 0.002, d: 0.035 });
    noise(v, "highpass", 5000, 5000, 0.7, { peak: 0.05, a: 0.001, d: 0.008 });
  },
  keyWrong: (v) => {
    tone(v, 330, 240, { peak: 0.16, a: 0.003, d: 0.09 });
    tone(v, 349, 254, { peak: 0.07, a: 0.003, d: 0.09 });
  },
  backspace: (v) => tone(v, 900, 1100, { peak: 0.05, a: 0.002, d: 0.03 }),

  // a word done: a soft, round thump with a click on top
  stamp: (v) => {
    tone(v, 150, 70, { peak: 0.32, a: 0.004, d: 0.1 });
    noise(v, "bandpass", 2400, 1600, 1, { peak: 0.08, a: 0.001, d: 0.02 });
  },

  // ratings: small bells, more of them and higher the better it went
  perfect: (v) => [E5, G5, C6].forEach((n, i) => bell(v, n, 0.11, 0.5, i * 0.06)),
  great: (v) => [E5, A5].forEach((n, i) => bell(v, n, 0.1, 0.42, i * 0.07)),
  nice: (v) => bell(v, G5, 0.1, 0.38),
  phew: (v) => [C5, A4].forEach((n, i) => bell(v, n, 0.08, 0.32, i * 0.09)),
  miss: (v) => {
    tone(v, E4, C4, { peak: 0.12, a: 0.01, d: 0.4, wet: 0.2 });
    tone(v, E4 / 2, C4 / 2, { peak: 0.08, a: 0.01, d: 0.4 });
  },

  // the body: footsteps (as they were), a light breath of air on take-off, soft landings
  step: (v) => noise(v, "lowpass", 700, 200, 1, { peak: 0.28, a: 0.003, d: 0.05 }),
  whoosh: (v) => noise(v, "lowpass", 600, 2200, 0.5, { peak: 0.45, a: 0.05, d: 0.14 }),
  land: (v) => {
    tone(v, 95, 55, { peak: 0.36, a: 0.004, d: 0.1 });
    noise(v, "lowpass", 500, 150, 0.7, { peak: 0.22, a: 0.002, d: 0.07 });
  },
  scrape: (v) => noise(v, "bandpass", 1400, 700, 0.6, { peak: 0.28, a: 0.04, d: 0.32 }),
  crash: (v) => {
    tone(v, 110, 45, { peak: 0.45, a: 0.004, d: 0.2 });
    noise(v, "lowpass", 1400, 120, 0.7, { peak: 0.35, a: 0.003, d: 0.22 });
  },

  // the fights: a clear ringing clang for a deflect (the signature), a short clink for a block
  clang: (v) => {
    for (const [f, g, d] of [[1180, 0.13, 1.3], [1830, 0.08, 0.9], [2710, 0.05, 0.6], [3970, 0.03, 0.4]] as const) {
      tone(v, f, f * 0.998, { peak: g, a: 0.002, d, wet: 0.5 });
    }
    noise(v, "highpass", 6000, 6000, 0.7, { peak: 0.12, a: 0.001, d: 0.025 });
  },
  clank: (v) => {
    for (const [f, g] of [[1250, 0.09], [1960, 0.05]] as const) tone(v, f, f, { peak: g, a: 0.002, d: 0.22, wet: 0.3 });
    noise(v, "bandpass", 3000, 3000, 1, { peak: 0.08, a: 0.001, d: 0.02 });
  },
  blink: (v) => noise(v, "lowpass", 3000, 400, 0.5, { peak: 0.2, a: 0.01, d: 0.12 }),
  shing: (v) => {
    noise(v, "highpass", 6000, 9000, 0.5, { peak: 0.12, a: 0.004, d: 0.18 });
    tone(v, 2900, 3100, { peak: 0.05, a: 0.004, d: 0.4, wet: 0.4 });
  },
  bonk: (v) => {
    tone(v, 300, 150, { peak: 0.3, a: 0.003, d: 0.14 });
    noise(v, "lowpass", 900, 200, 0.7, { peak: 0.18, a: 0.002, d: 0.06 });
  },

  // a fist or a foot landing: a tight low thud with a dry snap on top
  punch: (v) => {
    tone(v, 140, 60, { peak: 0.4, a: 0.003, d: 0.12 });
    noise(v, "bandpass", 1800, 900, 0.8, { peak: 0.22, a: 0.001, d: 0.035 });
    noise(v, "lowpass", 700, 200, 0.7, { peak: 0.18, a: 0.002, d: 0.08, wet: 0.15 });
  },

  // the screens: a soft tick for a button, a breath of air for a pan, the score's little phrase
  tap: (v) => tone(v, 1300, 1000, { peak: 0.07, a: 0.002, d: 0.045, wet: 0.15 }),
  swish: (v) => noise(v, "lowpass", 400, 1600, 0.5, { peak: 0.3, a: 0.12, d: 0.22 }),
  fanfare: (v) => {
    [C5, E5, G5].forEach((n, i) => bell(v, n, 0.09, 0.4, i * 0.1));
    bell(v, C6, 0.1, 1.1, 0.32, 0.5);
    // a quiet low note under the last bell
    tone(v, C4, C4, { peak: 0.05, a: 0.02, d: 0.9, at: 0.32, wet: 0.3 });
  },
};
