import type { SoundKit } from './kit';

/**
 * One-shot synthesised sounds. Each takes the kit, where to play into, and when (audio-clock seconds); it builds
 * its own short-lived nodes, which disconnect themselves when done. Gains here are per voice; callers scale them.
 */

const SILENT = 0.0001;

/** A gain that rises to `peak` in `attack` and dies away over `decay`, connected to `out`. */
function envelope(kit: SoundKit, out: AudioNode, when: number, peak: number, attack: number, decay: number): GainNode {
  const g = kit.ctx.createGain();
  g.gain.value = 0;
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(peak, when + attack);
  g.gain.exponentialRampToValueAtTime(SILENT, when + attack + decay);
  g.connect(out);
  return g;
}

/** Starts a source at `when`, stops it after `dur`, and disconnects it and `chain` once it has ended. */
function play(src: AudioScheduledSourceNode, when: number, dur: number, chain: AudioNode[], offset?: number): void {
  if (offset !== undefined) {
    (src as AudioBufferSourceNode).start(when, offset);
  } else {
    src.start(when);
  }
  src.stop(when + dur + 0.05);
  src.onended = () => {
    src.disconnect();
    for (const n of chain) n.disconnect();
  };
}

function osc(kit: SoundKit, type: OscillatorType, freq: number, when: number): OscillatorNode {
  const o = kit.ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, when);
  return o;
}

/** A short burst of the shared white noise from a random point. */
function noiseBurst(kit: SoundKit, dest: AudioNode, when: number, dur: number, chain: AudioNode[]): void {
  const buf = kit.noise('white');
  const src = kit.ctx.createBufferSource();
  src.buffer = buf;
  src.connect(dest);
  play(src, when, dur, chain, kit.rng() * Math.max(0, buf.duration - dur - 0.1));
}

/** A small songbird: a phrase of 2-5 quick rising-falling whistles around `pitch` Hz. */
export function birdPhrase(kit: SoundKit, out: AudioNode, when: number, opts: { pitch: number; gain: number }): void {
  const notes = 2 + Math.floor(kit.rng() * 4);
  let t = when;
  for (let i = 0; i < notes; i++) {
    const f0 = opts.pitch * kit.range(0.88, 1.15);
    const dur = kit.range(0.06, 0.12);
    const g = envelope(kit, out, t, opts.gain * kit.range(0.6, 1), 0.012, dur);
    const o = osc(kit, 'sine', f0, t);
    o.frequency.linearRampToValueAtTime(f0 * kit.range(1.15, 1.35), t + dur * 0.35);
    o.frequency.linearRampToValueAtTime(f0 * kit.range(0.8, 0.95), t + dur);
    o.connect(g);
    play(o, t, dur + 0.02, [g]);
    t += dur + kit.range(0.03, 0.09);
  }
}

/** A gull far off: two or three "kee-ow" calls, slightly rasped. */
export function gull(kit: SoundKit, out: AudioNode, when: number, opts: { gain: number }): void {
  const calls = 2 + Math.floor(kit.rng() * 2);
  const band = kit.filter('bandpass', 1500, 1.2);
  band.connect(out);
  let t = when;
  for (let i = 0; i < calls; i++) {
    const top = kit.range(1450, 1750);
    const dur = kit.range(0.32, 0.45);
    const g = envelope(kit, band, t, opts.gain * kit.range(0.7, 1), 0.03, dur);
    for (const [type, level] of [['triangle', 1], ['sawtooth', 0.25]] as const) {
      const lg = kit.gain(level);
      lg.connect(g);
      const o = osc(kit, type, top * 0.8, t);
      o.frequency.linearRampToValueAtTime(top, t + 0.07);
      o.frequency.exponentialRampToValueAtTime(top * 0.55, t + dur);
      o.connect(lg);
      play(o, t, dur, type === 'sawtooth' ? [lg, g] : [lg]);
    }
    t += dur + kit.range(0.12, 0.25);
  }
}


/** A cricket chirp: three fast pulses of a high sine. */
export function cricket(kit: SoundKit, out: AudioNode, when: number, opts: { pitch: number; gain: number }): void {
  for (let i = 0; i < 3; i++) {
    const t = when + i * 0.045;
    const g = envelope(kit, out, t, opts.gain, 0.004, 0.026);
    const o = osc(kit, 'sine', opts.pitch, t);
    o.connect(g);
    play(o, t, 0.035, [g]);
  }
}

/**
 * A frog: a "rib-bit" of one or two short calls. Each call is a buzzy tone (sawtooth through two formant bands)
 * pulsed some 40-60 times a second, the rasp of a real frog, with a little upward pitch bend.
 */
export function frog(kit: SoundKit, out: AudioNode, when: number, opts: { pitch: number; gain: number }): void {
  const calls = 1 + Math.floor(kit.rng() * 2);
  const f1 = kit.filter('bandpass', opts.pitch * 2.1, 4);
  const f2 = kit.filter('bandpass', opts.pitch * 3.6, 5);
  f1.connect(out);
  f2.connect(out);
  let t = when;
  for (let c = 0; c < calls; c++) {
    const dur = kit.range(0.09, 0.15);
    const g = envelope(kit, f1, t, opts.gain, 0.012, dur);
    g.connect(f2);
    // Pulsing: an LFO swings the call's amplitude between silence and full.
    const am = kit.gain(0.5);
    am.connect(g);
    const lfo = osc(kit, 'square', kit.range(40, 60), t);
    const depth = kit.gain(0.5);
    lfo.connect(depth);
    depth.connect(am.gain);
    play(lfo, t, dur, [depth]);
    const o = osc(kit, 'sawtooth', opts.pitch, t);
    o.frequency.linearRampToValueAtTime(opts.pitch * 1.12, t + dur);
    o.connect(am);
    play(o, t, dur, [am, g]);
    t += dur + kit.range(0.05, 0.09);
  }
}

/** A crackle in the fire: a tick of bright noise. */
export function crackle(kit: SoundKit, out: AudioNode, when: number, opts: { gain: number }): void {
  const dur = kit.range(0.004, 0.02);
  const hp = kit.filter('highpass', kit.range(1500, 4000), 0.8);
  const g = envelope(kit, out, when, opts.gain * kit.range(0.4, 1), 0.001, dur);
  hp.connect(g);
  noiseBurst(kit, hp, when, dur + 0.01, [hp, g]);
}

/** A clock tick: a dry wooden click at `pitch` Hz. */
export function tick(kit: SoundKit, out: AudioNode, when: number, opts: { pitch: number; gain: number }): void {
  const band = kit.filter('bandpass', opts.pitch, 4);
  const g = envelope(kit, out, when, opts.gain, 0.001, 0.02);
  band.connect(g);
  noiseBurst(kit, band, when, 0.02, [band, g]);
  const body = envelope(kit, out, when, opts.gain * 0.4, 0.001, 0.035);
  const o = osc(kit, 'triangle', opts.pitch * 0.5, when);
  o.connect(body);
  play(o, when, 0.04, [body]);
}

/** A water drop: a sine that plops upward. */
export function drip(kit: SoundKit, out: AudioNode, when: number, opts: { pitch: number; gain: number }): void {
  const g = envelope(kit, out, when, opts.gain, 0.002, 0.09);
  const o = osc(kit, 'sine', opts.pitch, when);
  o.frequency.exponentialRampToValueAtTime(opts.pitch * 2.2, when + 0.035);
  o.connect(g);
  play(o, when, 0.1, [g]);
}

/** A bell far away: inharmonic partials with long decays. */
export function bell(kit: SoundKit, out: AudioNode, when: number, opts: { pitch: number; gain: number; decay: number }): void {
  const partials: Array<[number, number]> = [[1, 1], [2, 0.5], [2.76, 0.35], [4.07, 0.2], [5.4, 0.12]];
  partials.forEach(([ratio, amp], i) => {
    const decay = opts.decay / (1 + i * 0.6);
    const g = envelope(kit, out, when, opts.gain * amp, 0.004, decay);
    const o = osc(kit, 'sine', opts.pitch * ratio, when);
    o.connect(g);
    play(o, when, decay + 0.01, [g]);
  });
}

/** Cloth snapping in the wind: a few quick soft noise flaps. */
export function flap(kit: SoundKit, out: AudioNode, when: number, opts: { gain: number }): void {
  const count = 2 + Math.floor(kit.rng() * 3);
  let t = when;
  for (let i = 0; i < count; i++) {
    const band = kit.filter('bandpass', kit.range(450, 900), 0.8);
    const g = envelope(kit, out, t, opts.gain * kit.range(0.5, 1), 0.006, 0.06);
    band.connect(g);
    noiseBurst(kit, band, t, 0.07, [band, g]);
    t += kit.range(0.07, 0.12);
  }
}

/** A knot of sap popping in the fire: a low knock with a bright snap on top. */
export function pop(kit: SoundKit, out: AudioNode, when: number, opts: { gain: number }): void {
  const knock = kit.filter('bandpass', kit.range(280, 520), 3);
  const g = envelope(kit, out, when, opts.gain, 0.001, 0.05);
  knock.connect(g);
  noiseBurst(kit, knock, when, 0.05, [knock, g]);
  crackle(kit, out, when + 0.004, { gain: opts.gain * 0.8 });
}

/** Sap hissing out of a log: soft high noise that swells and fades over about a second. */
export function sizzle(kit: SoundKit, out: AudioNode, when: number, opts: { gain: number }): void {
  const dur = kit.range(0.6, 1.4);
  const hp = kit.filter('highpass', kit.range(2500, 4000), 0.7);
  const g = kit.ctx.createGain();
  g.gain.value = 0;
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(opts.gain, when + dur * 0.35);
  g.gain.linearRampToValueAtTime(0, when + dur);
  g.connect(out);
  hp.connect(g);
  noiseBurst(kit, hp, when, dur, [hp, g]);
}

/** One raindrop landing: a tiny tick of noise in a random band (many make the patter of rain). */
export function raindrop(kit: SoundKit, out: AudioNode, when: number, opts: { low: number; high: number; q: number; gain: number }): void {
  const dur = kit.range(0.003, 0.009);
  const band = kit.filter('bandpass', kit.range(opts.low, opts.high), opts.q);
  const g = envelope(kit, out, when, opts.gain * kit.range(0.3, 1), 0.0005, dur);
  band.connect(g);
  noiseBurst(kit, band, when, dur + 0.005, [band, g]);
}
