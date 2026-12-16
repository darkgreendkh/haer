import { AUDIO } from '../config';
import type { NoiseColor, SoundKit } from './kit';
import { glide } from './ramp';

/** Anything that makes sound into `output`. A synthesised layer and a recorded one are interchangeable. */
export interface Layer {
  readonly output: AudioNode;
  dispose(): void;
}

export interface NoiseBedOptions {
  color: NoiseColor;
  type: BiquadFilterType;
  frequency: number;
  q?: number;
  gain: number;
}

/** Looping noise -> one filter -> gain. The steady body of wind, rain, sea and room tone. */
export class NoiseBed implements Layer {
  readonly output: GainNode;
  readonly filter: BiquadFilterNode;
  private readonly src: AudioBufferSourceNode;

  constructor(private readonly kit: SoundKit, opts: NoiseBedOptions) {
    this.output = kit.gain(opts.gain);
    this.filter = kit.filter(opts.type, opts.frequency, opts.q);
    this.filter.connect(this.output);
    this.src = kit.loop(kit.noise(opts.color), this.filter);
  }

  /** Eases toward a new gain (and filter frequency); safe to call every frame. */
  set(gain: number, frequency?: number, tc = 0.15): void {
    const now = this.kit.now;
    glide(this.output.gain, gain, now, tc);
    if (frequency !== undefined) glide(this.filter.frequency, frequency, now, tc);
  }

  dispose(): void {
    try { this.src.stop(); } catch { /* never started */ }
    this.src.disconnect();
    this.filter.disconnect();
    this.output.disconnect();
  }
}

/**
 * Schedules one-shot sounds at random intervals on the audio clock, a little ahead of time so frame hitches do not
 * make them late. `rate` scales how often (2 = twice as often, 0 = never). After a long gap (a hidden tab) it starts
 * afresh rather than firing everything it missed.
 */
export class Scatter {
  private next: number;

  constructor(
    private readonly kit: SoundKit,
    private readonly interval: { min: number; max: number },
    private readonly fire: (when: number) => void,
  ) {
    this.next = kit.now + this.gap(1);
  }

  update(rate = 1): void {
    const now = this.kit.now;
    if (rate <= 0) {
      this.next = Math.max(this.next, now + this.interval.min);
      return;
    }
    if (this.next < now - 1) this.next = now + this.gap(rate);
    while (this.next < now + AUDIO.lookahead) {
      this.fire(Math.max(this.next, now));
      this.next += this.gap(rate);
    }
  }

  private gap(rate: number): number {
    return this.kit.range(this.interval.min, this.interval.max) / rate;
  }
}

/**
 * A recorded loop (a CC0 file) in place of a synthesised layer: silent until decoded, silent for good if loading
 * fails. The slot the design leaves for swapping any synthesised sound for a recording.
 */
export class SampleLoop implements Layer {
  readonly output: GainNode;
  /** Resolves true once playing, false if the file could not be loaded. */
  readonly ready: Promise<boolean>;
  private src: AudioBufferSourceNode | null = null;
  private disposed = false;

  constructor(kit: SoundKit, url: string, gain: number, fetcher: (url: string) => Promise<ArrayBuffer> = fetchBytes) {
    const output = kit.gain(gain);
    this.output = output;
    this.ready = (async () => {
      try {
        const bytes = await fetcher(url);
        const buffer = await kit.ctx.decodeAudioData(bytes);
        if (this.disposed) return false;
        this.src = kit.loop(buffer, output);
        return true;
      } catch (err) {
        console.warn(`Sound ${url} could not be loaded:`, err);
        return false;
      }
    })();
  }

  dispose(): void {
    this.disposed = true;
    if (this.src) {
      try { this.src.stop(); } catch { /* ignore */ }
      this.src.disconnect();
    }
    this.output.disconnect();
  }
}

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.arrayBuffer();
}

/** A group of layers summed into one output; disposes them together. */
export class Mix implements Layer {
  readonly output: GainNode;
  private readonly layers: Layer[] = [];

  constructor(kit: SoundKit, gain = 1) {
    this.output = kit.gain(gain);
  }

  add<T extends Layer>(layer: T): T {
    layer.output.connect(this.output);
    this.layers.push(layer);
    return layer;
  }

  dispose(): void {
    for (const l of this.layers) l.dispose();
    this.layers.length = 0;
    this.output.disconnect();
  }
}
