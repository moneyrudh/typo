import { SOUNDS, type SoundId } from "./sounds";

// The game's sound (ROADMAP §4.6). Everything is synthesised with Web Audio from the
// recipes in sounds.ts, so there are no files to load. The context starts on the first
// tap or key (browsers block audio before that), the mute setting is kept per device, and
// slow-mo muffles everything through one low-pass on the master bus. A music loop, when
// there is one, rides the same bus and slows with slow-mo (setMusic).

const KEY = "typo:sound";
const OPEN_HZ = 18000; // the master low-pass at normal speed
const SLOW_HZ = 900; // …and at the deepest slow-mo
const MUSIC_SLOW_RATE = 0.8; // music playback rate at the deepest slow-mo

/** A sound's knobs: louder/softer, and a pitch shift (1 = as written). */
export type SoundOpts = { gain?: number; pitch?: number };

/** What a recipe in sounds.ts plays through. */
export type Voice = {
  ctx: AudioContext;
  /** Where to connect: the master bus, through this sound's own gain. */
  out: AudioNode;
  /** When the sound starts (ctx time). */
  t: number;
  pitch: number;
  noise: AudioBuffer;
};

class Audio {
  private ctx?: AudioContext;
  private master?: GainNode;
  private filter?: BiquadFilterNode;
  private noise?: AudioBuffer;
  private music?: AudioBufferSourceNode;
  private musicBuffer?: AudioBuffer;
  private slowness = 0;
  muted = readMuted();

  constructor() {
    // browsers only allow audio after a gesture: start on the first one
    const start = () => this.unlock();
    for (const ev of ["pointerdown", "keydown"]) window.addEventListener(ev, start, { capture: true, passive: true });
    // respect the phone's silent switch where the browser lets us (Safari)
    const session = (navigator as { audioSession?: { type: string } }).audioSession;
    if (session) session.type = "ambient";
  }

  private unlock() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = "lowpass";
    this.filter.frequency.value = OPEN_HZ;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    // sounds stack (a key, the stamp and a sting at once): a gentle limiter keeps them clean
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 6;
    limiter.ratio.value = 8;
    this.filter.connect(this.master).connect(limiter).connect(ctx.destination);
    // one second of white noise, shared by every noisy sound
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    if (this.musicBuffer) this.startMusic();
  }

  /** Play a sound now. Silent (and free) until the first gesture, or when muted. */
  play(id: SoundId, opts: SoundOpts = {}) {
    const { ctx, filter, noise } = this;
    if (!ctx || !filter || !noise || this.muted || ctx.state !== "running") return;
    const out = ctx.createGain();
    out.gain.value = opts.gain ?? 1;
    out.connect(filter);
    SOUNDS[id]({ ctx, out, t: ctx.currentTime + 0.005, pitch: opts.pitch ?? 1, noise });
    // drop the per-sound gain once it's surely done
    setTimeout(() => out.disconnect(), 3000);
  }

  /** 0 at normal speed, 1 at the deepest slow-mo: muffles the mix and slows the music. */
  setSlowness(s: number) {
    if (!this.ctx || !this.filter || Math.abs(s - this.slowness) < 0.01) return;
    this.slowness = s;
    const t = this.ctx.currentTime;
    this.filter.frequency.setTargetAtTime(OPEN_HZ * (SLOW_HZ / OPEN_HZ) ** s, t, 0.03);
    this.music?.playbackRate.setTargetAtTime(1 - (1 - MUSIC_SLOW_RATE) * s, t, 0.05);
  }

  setMuted(m: boolean) {
    this.muted = m;
    try {
      localStorage.setItem(KEY, m ? "off" : "on");
    } catch {
      // storage unavailable: the setting lasts for this visit
    }
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.02);
  }

  /** Loop a music track (decoded audio) under everything. Not used until there is music. */
  setMusic(buffer: AudioBuffer) {
    this.musicBuffer = buffer;
    if (this.ctx) this.startMusic();
  }

  private startMusic() {
    const { ctx, filter, musicBuffer } = this;
    if (!ctx || !filter || !musicBuffer) return;
    this.music?.stop();
    const src = ctx.createBufferSource();
    src.buffer = musicBuffer;
    src.loop = true;
    const gain = ctx.createGain();
    gain.gain.value = 0.5;
    src.connect(gain).connect(filter);
    src.start();
    this.music = src;
  }
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(KEY) === "off";
  } catch {
    return false;
  }
}

export const audio = new Audio();
