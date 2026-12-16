import { mulberry32 } from '../core/random';
import { rampTo } from './ramp';

/** Acoustic spaces available across the game's worlds. */
export type SpacePreset = 'outdoor' | 'hall' | 'room' | 'greenhouse';

interface SpaceSpec {
  /** Impulse duration in seconds. */
  seconds: number;
  /** Decay steepness (higher = shorter RT60). */
  decay: number;
  /** Stereo early-reflection taps: [delaySeconds, gain, pan]. */
  early: ReadonlyArray<[number, number, number]>;
  /** Gentle one-pole lowpass coefficient in [0, 1) (higher = darker/warmer tail). */
  damping: number;
  /** Default wet return gain for this space. */
  wet: number;
}

export const SPACE_SPECS: Record<SpacePreset, SpaceSpec> = {
  // Subtle open-air sheen: gives distant birds, bells, frogs and gulls air depth without sounding indoors.
  outdoor: {
    seconds: 0.9,
    decay: 3.4,
    early: [
      [0.018, 0.16, -0.45],
      [0.031, 0.12, 0.5],
      [0.052, 0.08, -0.25],
    ],
    damping: 0.72,
    wet: 0.16,
  },
  // Castle hall: warm stone-and-timber reverberation that glues fireplace, clock, footsteps and doors together.
  hall: {
    seconds: 1.25,
    decay: 2.7,
    early: [
      [0.011, 0.35, -0.55],
      [0.019, 0.28, 0.5],
      [0.029, 0.22, -0.3],
      [0.043, 0.18, 0.4],
      [0.061, 0.12, -0.2],
    ],
    damping: 0.65,
    wet: 0.3,
  },
  // Upstairs bedroom & study: close, cozy timber room with quick decay.
  room: {
    seconds: 0.48,
    decay: 4.5,
    early: [
      [0.006, 0.32, -0.4],
      [0.012, 0.24, 0.45],
      [0.021, 0.15, -0.25],
    ],
    damping: 0.68,
    wet: 0.22,
  },
  // Rain garden greenhouse: clear glass-and-stone reflections, softly damped at the top.
  greenhouse: {
    seconds: 0.72,
    decay: 3.4,
    early: [
      [0.008, 0.36, -0.6],
      [0.015, 0.3, 0.58],
      [0.025, 0.22, -0.35],
      [0.038, 0.16, 0.32],
    ],
    damping: 0.48,
    wet: 0.28,
  },
};

const irCache = new WeakMap<BaseAudioContext, Map<SpacePreset, AudioBuffer>>();

/**
 * Generates a smooth, diffused stereo impulse response for `preset`, cached per AudioContext.
 * Deterministic per preset so playback is consistent across runs.
 */
export function buildImpulseResponse(ctx: BaseAudioContext, preset: SpacePreset): AudioBuffer {
  let map = irCache.get(ctx);
  if (!map) {
    map = new Map();
    irCache.set(ctx, map);
  }
  const cached = map.get(preset);
  if (cached) return cached;

  const spec = SPACE_SPECS[preset];
  const sr = ctx.sampleRate;
  const length = Math.max(256, Math.round(sr * spec.seconds));
  const buffer = ctx.createBuffer(2, length, sr);
  const seed = preset === 'outdoor' ? 101 : preset === 'hall' ? 202 : preset === 'room' ? 303 : 404;
  const rng = mulberry32(seed);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lp = 0;
    const damp = spec.damping;
    // Fade-in over first ~8 ms so the tail swells smoothly behind the dry attack instead of smearing transients.
    const fadeIn = Math.max(1, Math.round(sr * 0.008));
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const white = rng() * 2 - 1;
      // Progressively darken the tail over time (higher frequencies die out faster in real air/wood/stone).
      const d = Math.min(0.95, damp + (1 - damp) * 0.55 * t);
      lp = lp * d + white * (1 - d);
      const env = Math.pow(1 - t, spec.decay) * Math.min(1, i / fadeIn);
      data[i] = lp * env * 0.45;
    }
    // Add early room reflections panned across stereo.
    for (const [delaySec, gain, pan] of spec.early) {
      const idx = Math.round(delaySec * sr);
      if (idx >= 0 && idx < length - 2) {
        const sideGain = ch === 0 ? Math.sqrt((1 - pan) * 0.5) : Math.sqrt((1 + pan) * 0.5);
        const amp = gain * sideGain * 0.45;
        // Spread across 3 samples to avoid a harsh single-sample impulse click.
        data[idx] += amp * 0.5;
        data[idx + 1] += amp;
        data[idx + 2] += amp * 0.5;
      }
    }
  }

  // Normalise RMS so switching spaces stays level-matched and predictable.
  let energy = 0;
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) energy += data[i] * data[i];
  }
  const rms = Math.sqrt(energy / (2 * length));
  const scale = rms > 1e-6 ? 0.08 / rms : 1;
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) data[i] *= scale;
  }

  map.set(preset, buffer);
  return buffer;
}

/**
 * Shared stereo convolution reverb with smooth preset switching (crossfade via dual convolvers so changing spaces
 * while walking through a doorway or entering the greenhouse never clicks).
 */
export class ReverbUnit {
  readonly input: GainNode;
  readonly output: GainNode;
  private readonly slots: Array<{ convolver: ConvolverNode; gain: GainNode }> = [];
  private active = 0;
  private _preset: SpacePreset = 'outdoor';

  constructor(private readonly ctx: AudioContext, initial: SpacePreset = 'outdoor') {
    this.input = ctx.createGain();
    this.input.gain.value = 1;
    this.output = ctx.createGain();
    this.output.gain.value = 1;
    this._preset = initial;

    const maybeCtx = ctx as AudioContext & { createConvolver?: () => ConvolverNode };
    if (typeof maybeCtx.createConvolver !== 'function') return;

    for (let i = 0; i < 2; i++) {
      const convolver = maybeCtx.createConvolver();
      convolver.normalize = false;
      const gain = ctx.createGain();
      gain.gain.value = i === 0 ? SPACE_SPECS[initial].wet : 0;
      if (i === 0) convolver.buffer = buildImpulseResponse(ctx, initial);
      this.input.connect(convolver);
      convolver.connect(gain);
      gain.connect(this.output);
      this.slots.push({ convolver, gain });
    }
  }

  get preset(): SpacePreset {
    return this._preset;
  }

  /** Switches acoustic space smoothly over `fadeSeconds` without clicking. */
  setSpace(preset: SpacePreset, fadeSeconds = 0.6, wetOverride?: number): void {
    const targetWet = wetOverride ?? SPACE_SPECS[preset].wet;
    if (this.slots.length === 0) {
      this._preset = preset;
      return;
    }
    const now = this.ctx.currentTime;
    if (preset === this._preset) {
      rampTo(this.slots[this.active].gain.gain, targetWet, fadeSeconds, now);
      return;
    }
    const next = 1 - this.active;
    const prevSlot = this.slots[this.active];
    const nextSlot = this.slots[next];
    nextSlot.convolver.buffer = buildImpulseResponse(this.ctx, preset);
    rampTo(prevSlot.gain.gain, 0, fadeSeconds, now);
    rampTo(nextSlot.gain.gain, targetWet, fadeSeconds, now);
    this.active = next;
    this._preset = preset;
  }

  dispose(): void {
    this.input.disconnect();
    for (const s of this.slots) {
      s.convolver.disconnect();
      s.gain.disconnect();
    }
    this.slots.length = 0;
    this.output.disconnect();
  }
}
