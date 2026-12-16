import { makeLoopable, type SoundKit } from './kit';
import type { Layer } from './layers';
import { glide, rampTo } from './ramp';

/**
 * Strips tiny decoder priming silence (< -70 dBFS) at the head/tail of a decoded loop buffer (e.g. AAC .m4a)
 * and equal-power crossfades a short seam so Web Audio looping has zero click on every browser.
 */
function prepareSeamlessBuffer(ctx: BaseAudioContext, buf: AudioBuffer): AudioBuffer {
  if (buf.length < 4096) return buf;
  const chCount = buf.numberOfChannels;
  let peak = 0;
  for (let c = 0; c < chCount; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) {
      const a = Math.abs(d[i]);
      if (a > peak) peak = a;
    }
  }
  if (peak < 1e-3) return buf;

  const thresh = peak * 0.002;
  let start = 0;
  let end = buf.length;
  const maxTrim = Math.min(4096, Math.floor(buf.length * 0.05));
  while (start < maxTrim) {
    let loud = false;
    for (let c = 0; c < chCount; c++) if (Math.abs(buf.getChannelData(c)[start]) >= thresh) { loud = true; break; }
    if (loud) break;
    start++;
  }
  while (end > buf.length - maxTrim) {
    let loud = false;
    for (let c = 0; c < chCount; c++) if (Math.abs(buf.getChannelData(c)[end - 1]) >= thresh) { loud = true; break; }
    if (loud) break;
    end--;
  }

  const trimmedLen = end - start;
  const fade = Math.min(1024, Math.floor(trimmedLen * 0.05));
  const outLen = trimmedLen - fade;
  if (outLen < 2048) return buf;

  const out = ctx.createBuffer(chCount, outLen, buf.sampleRate);
  for (let c = 0; c < chCount; c++) {
    const slice = buf.getChannelData(c).subarray(start, end);
    out.getChannelData(c).set(makeLoopable(slice, outLen, fade));
  }
  return out;
}

export type FetchBytes = (url: string) => Promise<ArrayBuffer>;

async function defaultFetchBytes(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.arrayBuffer();
}

/**
 * Decoded AudioBuffer cache scoped to one AudioContext. Deduplicates concurrent loads, supports scene-level lazy
 * preloading, and returns null (never throws) on network or decode errors so synthesised fallbacks always work.
 */
export class AudioAssetCache {
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly pending = new Map<string, Promise<AudioBuffer | null>>();

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly fetcher?: FetchBytes,
  ) {}

  /** Returns the decoded buffer immediately if already loaded, else null. */
  get(url: string): AudioBuffer | null {
    return this.buffers.get(url) ?? null;
  }

  /** Loads and decodes `url` once; concurrent calls share the same promise. */
  load(url: string): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(url);
    if (cached) return Promise.resolve(cached);
    const existing = this.pending.get(url);
    if (existing) return existing;

    // In Node/test environments without a custom fetcher, skip relative browser URLs quietly.
    if (!this.fetcher && (typeof window === 'undefined' || typeof fetch !== 'function') && url.startsWith('/')) {
      return Promise.resolve(null);
    }
    const fetchFn = this.fetcher ?? defaultFetchBytes;

    const task = (async () => {
      try {
        const bytes = await fetchFn(url);
        const buf = await this.ctx.decodeAudioData(bytes);
        this.buffers.set(url, buf);
        return buf;
      } catch (err) {
        console.warn(`Audio asset ${url} could not be loaded:`, err);
        return null;
      } finally {
        this.pending.delete(url);
      }
    })();
    this.pending.set(url, task);
    return task;
  }

  /** Preloads a list of URLs in parallel (e.g. when entering or preloading a scene). */
  preload(urls: readonly string[]): Promise<Array<AudioBuffer | null>> {
    return Promise.all(urls.map((u) => this.load(u)));
  }

  clear(): void {
    this.buffers.clear();
    this.pending.clear();
  }
}

const contextCaches = new WeakMap<BaseAudioContext, AudioAssetCache>();

/** Returns the shared AudioAssetCache for `ctx`. */
export function getAssetCache(ctx: BaseAudioContext): AudioAssetCache {
  let cache = contextCaches.get(ctx);
  if (!cache) {
    cache = new AudioAssetCache(ctx);
    contextCaches.set(ctx, cache);
  }
  return cache;
}

export interface SamplePlayOptions {
  gain?: number;
  /** Pitch variation fraction, e.g. 0.04 => playbackRate in [0.96, 1.04]. */
  rateJitter?: number;
  /** Gain variation fraction, e.g. 0.12 => gain * [0.88, 1.12]. */
  gainJitter?: number;
  /** Stereo pan in [-1, 1] (ignored if the context has no StereoPannerNode). */
  pan?: number;
  /** Optional base playbackRate multiplier (e.g. pentatonic pitch shifting from one chime sample). */
  rate?: number;
}

/**
 * A pool of recorded one-shot variations (e.g. 4-5 wood footsteps or bird calls).
 * Avoids repeating the same clip twice in a row and adds subtle pitch/gain jitter so repeated hits sound organic.
 * Returns `false` from play() if no variation is loaded yet, letting callers fall back to synthesis seamlessly.
 */
export class SamplePool {
  private lastIndex = -1;
  private readonly loaded: AudioBuffer[] = [];
  private loading: Promise<number> | null = null;

  constructor(
    private readonly kit: SoundKit,
    readonly urls: readonly string[],
    private readonly cache: AudioAssetCache = getAssetCache(kit.ctx),
  ) {}

  get readyCount(): number {
    return this.loaded.length;
  }

  /** Starts loading all variations in the background; resolves with how many succeeded. */
  preload(): Promise<number> {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      const results = await this.cache.preload(this.urls);
      this.loaded.length = 0;
      for (const b of results) if (b) this.loaded.push(b);
      return this.loaded.length;
    })();
    return this.loading;
  }

  /**
   * Plays one randomly chosen variation (never repeating the immediate previous index when >= 2 clips exist).
   * Returns true if a sample played, or false if the pool is not ready yet.
   */
  play(out: AudioNode, when: number, opts: SamplePlayOptions = {}): boolean {
    const n = this.loaded.length;
    if (n === 0) {
      if (this.urls.length > 0 && !this.loading) void this.preload();
      return false;
    }
    let idx = Math.floor(this.kit.rng() * n);
    if (n > 1 && idx === this.lastIndex) idx = (idx + 1 + Math.floor(this.kit.rng() * (n - 1))) % n;
    this.lastIndex = idx;

    const buf = this.loaded[idx];
    const src = this.kit.ctx.createBufferSource();
    src.buffer = buf;

    const rateJitter = opts.rateJitter ?? 0.04;
    const baseRate = opts.rate ?? 1;
    const rate = baseRate * (1 + (this.kit.rng() * 2 - 1) * rateJitter);
    src.playbackRate.setValueAtTime(Math.max(0.25, rate), when);

    const gainJitter = opts.gainJitter ?? 0.1;
    const gainValue = (opts.gain ?? 1) * (1 + (this.kit.rng() * 2 - 1) * gainJitter);
    const g = this.kit.gain(gainValue);

    const chain: AudioNode[] = [g];
    let dest: AudioNode = out;
    if (opts.pan !== undefined && opts.pan !== 0) {
      const ctx = this.kit.ctx as BaseAudioContext & { createStereoPanner?: () => StereoPannerNode };
      if (typeof ctx.createStereoPanner === 'function') {
        const p = ctx.createStereoPanner();
        p.pan.value = Math.max(-1, Math.min(1, opts.pan));
        p.connect(out);
        dest = p;
        chain.push(p);
      }
    }

    src.connect(g);
    g.connect(dest);
    const dur = buf.duration / Math.max(0.25, rate);
    src.start(when);
    src.stop(when + dur + 0.05);
    src.onended = () => {
      src.disconnect();
      for (const node of chain) node.disconnect();
    };
    return true;
  }
}

export interface AdaptiveSampleLoopOptions {
  /** Initial output gain. */
  gain: number;
  /** Optional lowpass filter cutoff (Hz), modulatable per frame (e.g. gust brightness or greenhouse shelter). */
  lowpassHz?: number;
  /** Crossfade seconds when swapping from fallback synthesis into the loaded recording. */
  fadeSeconds?: number;
  /** Optional fallback layer played until the recording finishes loading (or permanently if loading fails). */
  fallback?: Layer | null;
}

/**
 * Recorded ambient loop with dynamic gain & lowpass control and automatic fallback to a synthesised layer.
 * Once the CC0 file decodes, it crossfades smoothly in while fading out and disposing the fallback layer.
 */
export class AdaptiveSampleLoop implements Layer {
  readonly output: GainNode;
  readonly filter: BiquadFilterNode;
  readonly ready: Promise<boolean>;
  private readonly sampleGain: GainNode;
  private fallbackGain: GainNode | null = null;
  private fallback: Layer | null;
  private src: AudioBufferSourceNode | null = null;
  private disposed = false;
  private _loaded = false;

  /** True once the recorded sample has decoded and started playing. */
  get loaded(): boolean {
    return this._loaded;
  }

  constructor(
    private readonly kit: SoundKit,
    url: string,
    opts: AdaptiveSampleLoopOptions,
    cache: AudioAssetCache = getAssetCache(kit.ctx),
  ) {
    this.output = kit.gain(opts.gain);
    this.filter = kit.filter('lowpass', opts.lowpassHz ?? 20000, 0.7);
    this.filter.connect(this.output);
    const sampleGain = kit.gain(0);
    this.sampleGain = sampleGain;
    sampleGain.connect(this.filter);

    this.fallback = opts.fallback ?? null;
    let fallbackGain: GainNode | null = null;
    if (this.fallback) {
      fallbackGain = kit.gain(1);
      this.fallbackGain = fallbackGain;
      this.fallback.output.connect(fallbackGain);
      fallbackGain.connect(this.filter);
    }

    const fade = opts.fadeSeconds ?? 1.2;
    this.ready = (async () => {
      const raw = await cache.load(url);
      if (!raw || this.disposed) return false;
      const buf = prepareSeamlessBuffer(kit.ctx, raw);
      this.src = kit.loop(buf, sampleGain);
      this._loaded = true;
      const now = kit.now;
      rampTo(sampleGain.gain, 1, fade, now);
      if (fallbackGain) rampTo(fallbackGain.gain, 0, fade, now);
      return true;
    })();
  }

  /** Eases output gain and optional lowpass frequency; safe to call every frame. */
  set(gain: number, lowpassHz?: number, tc = 0.15): void {
    const now = this.kit.now;
    glide(this.output.gain, gain, now, tc);
    if (lowpassHz !== undefined) glide(this.filter.frequency, lowpassHz, now, tc);
  }

  dispose(): void {
    this.disposed = true;
    if (this.src) {
      try { this.src.stop(); } catch { /* ignore */ }
      this.src.disconnect();
      this.src = null;
    }
    this.fallback?.dispose();
    this.fallback = null;
    this.fallbackGain?.disconnect();
    this.fallbackGain = null;
    this.sampleGain.disconnect();
    this.filter.disconnect();
    this.output.disconnect();
  }
}
