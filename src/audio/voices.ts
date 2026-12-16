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

/** A small songbird: a phrase of 2-5 soft rising-falling whistles around `pitch` Hz. */
export function birdPhrase(kit: SoundKit, out: AudioNode, when: number, opts: { pitch: number; gain: number }): void {
  const notes = 2 + Math.floor(kit.rng() * 4);
  let t = when;
  for (let i = 0; i < notes; i++) {
    const f0 = opts.pitch * kit.range(0.88, 1.14);
    const dur = kit.range(0.065, 0.13);
    const g = envelope(kit, out, t, opts.gain * kit.range(0.6, 1), 0.016, dur);
    const o = osc(kit, 'sine', f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * kit.range(1.12, 1.3), t + dur * 0.38);
    o.frequency.exponentialRampToValueAtTime(f0 * kit.range(0.82, 0.96), t + dur);
    o.connect(g);
    play(o, t, dur + 0.02, [g]);
    t += dur + kit.range(0.035, 0.095);
  }
}

/** A gull far off: two or three soft "kee-ow" calls, lightly rasped and air-softened. */
export function gull(kit: SoundKit, out: AudioNode, when: number, opts: { gain: number }): void {
  const calls = 2 + Math.floor(kit.rng() * 2);
  const soft = kit.filter('lowpass', 3200, 0.7);
  soft.connect(out);
  const band = kit.filter('bandpass', 1450, 1.1);
  band.connect(soft);
  let t = when;
  for (let i = 0; i < calls; i++) {
    const isLast = i === calls - 1;
    const top = kit.range(1400, 1700);
    const dur = kit.range(0.32, 0.45);
    const g = envelope(kit, band, t, opts.gain * kit.range(0.7, 1), 0.045, dur);
    for (const [type, level] of [['triangle', 1], ['sawtooth', 0.12]] as const) {
      const lg = kit.gain(level);
      lg.connect(g);
      const o = osc(kit, type, top * 0.82, t);
      o.frequency.exponentialRampToValueAtTime(top, t + 0.08);
      o.frequency.exponentialRampToValueAtTime(top * 0.56, t + dur);
      o.connect(lg);
      const cleanup: AudioNode[] = type === 'sawtooth' ? [lg, g] : [lg];
      if (isLast && type === 'sawtooth') cleanup.push(band, soft);
      play(o, t, dur, cleanup);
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
 * A frog: a gentle "rib-bit" of one or two short calls. Uses a warm sine-pulsed throat tone through soft formant
 * bands and a lowpass ceiling so it sounds organic rather than buzzer-like.
 */
export function frog(kit: SoundKit, out: AudioNode, when: number, opts: { pitch: number; gain: number }): void {
  const calls = 1 + Math.floor(kit.rng() * 2);
  const warm = kit.filter('lowpass', Math.min(2600, opts.pitch * 4.5), 0.7);
  warm.connect(out);
  const f1 = kit.filter('bandpass', opts.pitch * 1.9, 2.8);
  const f2 = kit.filter('bandpass', opts.pitch * 3.1, 3.2);
  f1.connect(warm);
  f2.connect(warm);
  let t = when;
  for (let c = 0; c < calls; c++) {
    const isLast = c === calls - 1;
    const dur = kit.range(0.09, 0.15);
    const g = envelope(kit, f1, t, opts.gain, 0.018, dur);
    g.connect(f2);
    // Smooth sinusoidal pulsing (26-38 Hz) avoids the harsh clicky harmonics of a square LFO.
    const am = kit.gain(0.62);
    am.connect(g);
    const lfo = osc(kit, 'sine', kit.range(26, 38), t);
    const depth = kit.gain(0.36);
    lfo.connect(depth);
    depth.connect(am.gain);
    play(lfo, t, dur, [depth]);

    const body = osc(kit, 'triangle', opts.pitch, t);
    body.frequency.exponentialRampToValueAtTime(opts.pitch * 1.12, t + dur);
    body.connect(am);
    play(body, t, dur, []);

    const raspGain = kit.gain(0.32);
    raspGain.connect(am);
    const rasp = osc(kit, 'sawtooth', opts.pitch, t);
    rasp.frequency.exponentialRampToValueAtTime(opts.pitch * 1.12, t + dur);
    rasp.connect(raspGain);
    play(rasp, t, dur, isLast ? [raspGain, am, g, f1, f2, warm] : [raspGain, am, g]);
    t += dur + kit.range(0.055, 0.095);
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

/** A bell: warm bronze inharmonic partials with natural gentle beating and a soft striker tap. */
export function bell(kit: SoundKit, out: AudioNode, when: number, opts: { pitch: number; gain: number; decay: number }): void {
  // Soft clapper/striker transient gives the ring physical presence.
  const strikeBand = kit.filter('bandpass', Math.min(6000, opts.pitch * 2.4), 2.5);
  const strikeGain = envelope(kit, out, when, opts.gain * 0.22, 0.001, 0.018);
  strikeBand.connect(strikeGain);
  noiseBurst(kit, strikeBand, when, 0.022, [strikeBand, strikeGain]);

  // Classic bronze partial ratios plus a slightly detuned fundamental companion for gentle acoustic shimmer.
  const partials: Array<[number, number]> = [
    [1, 0.72],
    [1.0028, 0.32],
    [2, 0.42],
    [2.756, 0.28],
    [4.07, 0.14],
    [5.404, 0.08],
  ];
  partials.forEach(([ratio, amp], i) => {
    const decay = opts.decay / (1 + i * 0.55);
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

/** A knock on wood (or stone at a higher pitch): a short band of noise with a low body thump. */
export function knock(kit: SoundKit, out: AudioNode, when: number, opts: { pitch: number; gain: number; q?: number }): void {
  const band = kit.filter('bandpass', opts.pitch * kit.range(0.92, 1.08), opts.q ?? 3);
  const g = envelope(kit, out, when, opts.gain, 0.001, 0.045);
  band.connect(g);
  noiseBurst(kit, band, when, 0.05, [band, g]);
  const body = envelope(kit, out, when, opts.gain * 0.6, 0.002, 0.09);
  const o = osc(kit, 'sine', opts.pitch * 0.22, when);
  o.frequency.exponentialRampToValueAtTime(opts.pitch * 0.15, when + 0.09);
  o.connect(body);
  play(o, when, 0.1, [body]);
}

/** A soft low thud (a pillow, a foot on earth, a box set down). */
export function thump(kit: SoundKit, out: AudioNode, when: number, opts: { pitch: number; gain: number }): void {
  const g = envelope(kit, out, when, opts.gain, 0.004, 0.14);
  const o = osc(kit, 'sine', opts.pitch, when);
  o.frequency.exponentialRampToValueAtTime(opts.pitch * 0.55, when + 0.12);
  o.connect(g);
  play(o, when, 0.15, [g]);
  const low = kit.filter('lowpass', opts.pitch * 4, 0.7);
  const n = envelope(kit, out, when, opts.gain * 0.5, 0.004, 0.08);
  low.connect(n);
  noiseBurst(kit, low, when, 0.09, [low, n]);
}

/** Wood (or a metal hinge, at a higher pitch) creaking: lowpass-warmed wandering friction tone through a body resonance. */
export function creak(kit: SoundKit, out: AudioNode, when: number, opts: { pitch: number; dur: number; gain: number }): void {
  const warm = kit.filter('lowpass', Math.min(1800, opts.pitch * 9), 0.7);
  warm.connect(out);
  const band = kit.filter('bandpass', opts.pitch * 4.5, 3.2);
  band.connect(warm);
  const g = kit.ctx.createGain();
  g.gain.value = 0;
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(opts.gain, when + 0.05);
  const steps = 6;
  for (let i = 1; i <= steps; i++) {
    g.gain.linearRampToValueAtTime(opts.gain * kit.range(0.3, 0.95), when + (opts.dur * i) / (steps + 1));
  }
  g.gain.linearRampToValueAtTime(0, when + opts.dur);
  g.connect(band);
  const o = osc(kit, 'sawtooth', opts.pitch, when);
  for (let i = 1; i <= steps; i++) {
    o.frequency.linearRampToValueAtTime(opts.pitch * kit.range(0.86, 1.22), when + (opts.dur * i) / steps);
  }
  o.connect(g);
  play(o, when, opts.dur, [g, band, warm]);
}

/** Air or cloth moving: noise through a band that sweeps from one frequency to another. */
export function swish(kit: SoundKit, out: AudioNode, when: number, opts: { from: number; to: number; dur: number; gain: number }): void {
  const band = kit.filter('bandpass', opts.from, 1.2);
  band.frequency.setValueAtTime(opts.from, when);
  band.frequency.exponentialRampToValueAtTime(opts.to, when + opts.dur);
  const g = kit.ctx.createGain();
  g.gain.value = 0;
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(opts.gain, when + opts.dur * 0.4);
  g.gain.linearRampToValueAtTime(0, when + opts.dur);
  g.connect(out);
  band.connect(g);
  noiseBurst(kit, band, when, opts.dur, [band, g]);
}

/**
 * Many tiny grains of noise over `dur` seconds: leaves rustling, paper, gravel or snow crunching underfoot, depending
 * on the band and density.
 */
export function grains(
  kit: SoundKit,
  out: AudioNode,
  when: number,
  opts: { dur: number; count: number; low: number; high: number; gain: number; q?: number; grain?: number },
): void {
  for (let i = 0; i < opts.count; i++) {
    const t = when + kit.rng() * opts.dur;
    const len = (opts.grain ?? 0.012) * kit.range(0.5, 1.5);
    const band = kit.filter('bandpass', kit.range(opts.low, opts.high), opts.q ?? 1.2);
    const g = envelope(kit, out, t, opts.gain * kit.range(0.3, 1), 0.001, len);
    band.connect(g);
    noiseBurst(kit, band, t, len + 0.005, [band, g]);
  }
}

/** Something dropping into water: a hollow plop and a short wash of spray. */
export function splash(kit: SoundKit, out: AudioNode, when: number, opts: { gain: number; size: number }): void {
  drip(kit, out, when, { pitch: kit.range(260, 420) / Math.max(0.5, opts.size), gain: opts.gain * 0.8 });
  const low = kit.filter('lowpass', 2200, 0.7);
  const g = envelope(kit, out, when + 0.01, opts.gain * 0.5, 0.008, 0.12 + 0.2 * opts.size);
  low.connect(g);
  noiseBurst(kit, low, when + 0.01, 0.15 + 0.2 * opts.size, [low, g]);
  for (let i = 0; i < 2; i++) {
    drip(kit, out, when + kit.range(0.08, 0.3), { pitch: kit.range(700, 1300), gain: opts.gain * 0.25 });
  }
}

/** Something spinning down: a whirr whose flutter slows as it coasts to a stop. */
export function whirr(kit: SoundKit, out: AudioNode, when: number, opts: { dur: number; gain: number; pitch?: number }): void {
  const band = kit.filter('bandpass', opts.pitch ?? 1400, 2);
  const g = kit.ctx.createGain();
  g.gain.value = 0;
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(opts.gain, when + 0.08);
  g.gain.linearRampToValueAtTime(0, when + opts.dur);
  g.connect(out);
  const am = kit.gain(0.5);
  am.connect(g);
  band.connect(am);
  const lfo = osc(kit, 'triangle', 14, when);
  lfo.frequency.exponentialRampToValueAtTime(2.5, when + opts.dur);
  const depth = kit.gain(0.5);
  lfo.connect(depth);
  depth.connect(am.gain);
  play(lfo, when, opts.dur, [depth]);
  noiseBurst(kit, band, when, opts.dur, [band, am, g]);
}

/** A run of small clicks (a dial's detents, a ratchet). */
export function ratchet(kit: SoundKit, out: AudioNode, when: number, opts: { count: number; spacing: number; gain: number }): void {
  for (let i = 0; i < opts.count; i++) {
    tick(kit, out, when + i * opts.spacing * kit.range(0.85, 1.15), { pitch: kit.range(2800, 3400), gain: opts.gain });
  }
}

/** Pentatonic notes high up (C6 D6 E6 G6 A6 C7), shared by chimes and sparkles. */
const PENTA = [1046.5, 1174.7, 1318.5, 1568, 1760, 2093];

/** Wind chimes: a few tubes touching one another, each ringing a pentatonic note. */
export function chimes(kit: SoundKit, out: AudioNode, when: number, opts: { gain: number; count?: number }): void {
  const n = opts.count ?? 3 + Math.floor(kit.rng() * 3);
  for (let i = 0; i < n; i++) {
    const pitch = PENTA[Math.floor(kit.rng() * PENTA.length)];
    bell(kit, out, when + kit.rng() * 1.2, { pitch, gain: opts.gain * kit.range(0.5, 1), decay: 2.5 });
  }
}

/** A faint sparkle: quick soft high pings, rising. */
export function sparkle(kit: SoundKit, out: AudioNode, when: number, opts: { gain: number }): void {
  for (let i = 0; i < 5; i++) {
    const pitch = PENTA[Math.min(PENTA.length - 1, i + Math.floor(kit.rng() * 2))] * 2;
    const t = when + i * kit.range(0.07, 0.12);
    const g = envelope(kit, out, t, opts.gain * kit.range(0.5, 1), 0.004, 0.5);
    const o = osc(kit, 'sine', pitch, t);
    o.connect(g);
    play(o, t, 0.52, [g]);
  }
}
