import type * as THREE from 'three';
import { AUDIO } from '../config';
import type { SpacePreset } from './reverb';

export type NoiseColor = 'white' | 'pink' | 'brown';

/** RMS every noise colour is normalised to, so beds of different colours start at comparable loudness. */
const NOISE_RMS = 0.2;
/** Samples crossfaded across the loop point so a looping buffer has no seam. */
const LOOP_FADE = 2048;

/**
 * Fills `out` with noise of one colour (white: flat; pink: -3 dB/octave, Paul Kellet's filter; brown: -6 dB/octave,
 * leaky integrator), normalised to NOISE_RMS.
 */
export function fillNoise(color: NoiseColor, out: Float32Array, rng: () => number): void {
  let b0 = 0, b1 = 0, b2 = 0, last = 0;
  for (let i = 0; i < out.length; i++) {
    const w = rng() * 2 - 1;
    if (color === 'white') {
      out[i] = w;
    } else if (color === 'pink') {
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      out[i] = b0 + b1 + b2 + w * 0.1848;
    } else {
      last = (last + 0.02 * w) / 1.02;
      out[i] = last;
    }
  }
  let mean = 0;
  for (let i = 0; i < out.length; i++) mean += out[i];
  mean /= out.length;
  let sum = 0;
  for (let i = 0; i < out.length; i++) {
    out[i] -= mean;
    sum += out[i] * out[i];
  }
  const scale = NOISE_RMS / Math.max(1e-9, Math.sqrt(sum / out.length));
  for (let i = 0; i < out.length; i++) out[i] *= scale;
}

/**
 * Returns the first `length` samples of `src` (which must be at least length + fade long) with its tail crossfaded
 * into its head (equal power), so the result loops without a click.
 */
export function makeLoopable(src: Float32Array, length: number, fade = LOOP_FADE): Float32Array {
  const out = src.slice(0, length);
  const f = Math.min(fade, length, src.length - length);
  for (let i = 0; i < f; i++) {
    const u = i / f;
    out[i] = src[i] * Math.sin(u * Math.PI / 2) + src[length + i] * Math.cos(u * Math.PI / 2);
  }
  return out;
}

/** What a scene's ambience builds with: the context, shared looping noise and small node helpers. */
export interface SoundKit {
  readonly ctx: BaseAudioContext;
  /** The audio clock (ctx.currentTime). */
  readonly now: number;
  readonly rng: () => number;
  /** A shared stereo looping noise buffer of `color` (made on first use). */
  noise(color: NoiseColor): AudioBuffer;
  gain(value: number): GainNode;
  filter(type: BiquadFilterType, frequency: number, q?: number): BiquadFilterNode;
  /** Starts `buffer` looping into `out` from a random point, so beds sharing a buffer are not in phase. */
  loop(buffer: AudioBuffer, out: AudioNode): AudioBufferSourceNode;
  /** rng() mapped into [a, b). */
  range(a: number, b: number): number;
  /** Shared acoustic reverb send bus, if available. */
  readonly reverb?: AudioNode | null;
  /** Allows a scene with sub-zones (e.g. hall/room/terrace, greenhouse) to switch the active space. */
  setSpace?(space: SpacePreset, fadeSeconds?: number): void;
}

const noiseCache = new WeakMap<BaseAudioContext, Map<NoiseColor, AudioBuffer>>();

function makeNoiseBuffer(ctx: BaseAudioContext, color: NoiseColor, rng: () => number): AudioBuffer {
  const length = Math.max(LOOP_FADE * 2, Math.round(ctx.sampleRate * AUDIO.noiseSeconds));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  const raw = new Float32Array(length + LOOP_FADE);
  for (let ch = 0; ch < 2; ch++) {
    fillNoise(color, raw, rng);
    buffer.getChannelData(ch).set(makeLoopable(raw, length));
  }
  return buffer;
}

export interface KitOptions {
  reverb?: AudioNode | null;
  setSpace?: (space: SpacePreset, fadeSeconds?: number) => void;
}

export function createKit(ctx: BaseAudioContext, rng: () => number = Math.random, opts: KitOptions = {}): SoundKit {
  let cache = noiseCache.get(ctx);
  if (!cache) {
    cache = new Map();
    noiseCache.set(ctx, cache);
  }
  const buffers = cache;
  return {
    ctx,
    get now() { return ctx.currentTime; },
    rng,
    reverb: opts.reverb ?? null,
    setSpace: opts.setSpace,
    noise(color) {
      let b = buffers.get(color);
      if (!b) {
        b = makeNoiseBuffer(ctx, color, rng);
        buffers.set(color, b);
      }
      return b;
    },
    gain(value) {
      const g = ctx.createGain();
      g.gain.value = value;
      return g;
    },
    filter(type, frequency, q = 0.7) {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = frequency;
      f.Q.value = q;
      return f;
    },
    loop(buffer, out) {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.connect(out);
      src.start(ctx.currentTime, rng() * buffer.duration);
      return src;
    },
    range(a, b) { return a + (b - a) * rng(); },
  };
}

/** Smooth 1-D value noise in [0, 1]: slow, natural-feeling drift for gusts and swells (one unit of t per wobble). */
export function wobble(t: number, seed = 0): number {
  const i = Math.floor(t);
  const f = t - i;
  const h = (n: number) => {
    const x = Math.sin((n + seed * 101.3) * 127.1) * 43758.5453;
    return x - Math.floor(x);
  };
  const u = f * f * (3 - 2 * f);
  return h(i) + (h(i + 1) - h(i)) * u;
}

/** smoothstep(a, b, x) as in GLSL. */
export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Wraps a node in a stereo position (-1 left .. 1 right) where the browser supports it. */
export function panned(kit: SoundKit, out: AudioNode, pan: number): AudioNode {
  const ctx = kit.ctx as BaseAudioContext & { createStereoPanner?: () => StereoPannerNode };
  if (typeof ctx.createStereoPanner !== 'function') return out;
  const p = ctx.createStereoPanner();
  p.pan.value = pan;
  p.connect(out);
  return p;
}

/** Creates a StereoPannerNode connected to `out`, or null if unsupported. */
export function stereoPanner(kit: SoundKit, out: AudioNode, initialPan = 0): StereoPannerNode | null {
  const ctx = kit.ctx as BaseAudioContext & { createStereoPanner?: () => StereoPannerNode };
  if (typeof ctx.createStereoPanner !== 'function') return null;
  const p = ctx.createStereoPanner();
  p.pan.value = initialPan;
  p.connect(out);
  return p;
}

/**
 * Horizontal stereo pan in [-maxPan, maxPan] for `source` relative to the listener's position and camera orientation.
 * Positive = right ear, negative = left ear. Safe if `camera` has an uninitialised matrix (returns 0).
 */
export function spatialPan(
  listener: THREE.Vector3Like,
  camera: { matrixWorld?: { elements: ArrayLike<number> } } | null | undefined,
  source: THREE.Vector3Like,
  maxPan = 0.82,
): number {
  const dx = source.x - listener.x;
  const dz = source.z - listener.z;
  const len = Math.hypot(dx, dz);
  if (len < 0.15) return 0;
  // Camera right vector is column 0 of matrixWorld: (e[0], e[1], e[2]).
  const e = camera?.matrixWorld?.elements;
  const rx = e ? e[0] : 1;
  const rz = e ? e[2] : 0;
  const rLen = Math.hypot(rx, rz);
  if (rLen < 1e-4) return 0;
  const dot = (dx * rx + dz * rz) / (len * rLen);
  return Math.max(-maxPan, Math.min(maxPan, dot * maxPan));
}

/**
 * Natural air-absorption lowpass frequency (Hz) for a sound at `distance` metres.
 * Close sounds stay bright (`nearHz`); far sounds soften smoothly toward `farHz`.
 */
export function distanceCutoff(distance: number, nearHz = 14000, farHz = 1800, halfDistance = 8): number {
  const factor = 1 / (1 + Math.max(0, distance) / Math.max(0.1, halfDistance));
  return farHz + (nearHz - farHz) * factor;
}

/** Connects `src` to the kit's shared reverb bus at `wetGain`, if a reverb bus is attached. Returns the send node. */
export function sendToReverb(kit: SoundKit, src: AudioNode, wetGain: number): GainNode | null {
  if (!kit.reverb || wetGain <= 0) return null;
  const send = kit.gain(wetGain);
  src.connect(send);
  send.connect(kit.reverb);
  return send;
}
