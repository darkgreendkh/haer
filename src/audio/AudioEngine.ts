import { AUDIO } from '../config';
import { rampTo } from './ramp';
import { ReverbUnit, type SpacePreset } from './reverb';

export type BusName = keyof typeof AUDIO.buses;
const BUS_NAMES = Object.keys(AUDIO.buses) as BusName[];

type VisibilityDoc = Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'>;

export interface AudioEngineOptions {
  /** Makes the AudioContext; defaults to `new AudioContext()`. */
  createContext?: () => AudioContext;
  /** Watched for visibilitychange; defaults to `document` when there is one. */
  doc?: VisibilityDoc | null;
  /** Adds an analyser after the limiter so level() can read the output (debug). */
  meter?: boolean;
}

/**
 * The one AudioContext, created on the first user gesture (unlock). master -> soft limiter -> speakers, with four
 * buses under master. The master level is the product of the default level, the unlock fade, tab visibility and the
 * pause duck, and always moves by ramps.
 */
export class AudioEngine {
  private _ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private readonly _buses = new Map<BusName, GainNode>();
  private reverb: ReverbUnit | null = null;
  private _space: SpacePreset = 'outdoor';
  private analyser: AnalyserNode | null = null;
  private meterBuf: Float32Array<ArrayBuffer> | null = null;
  private paused = false;
  private hidden: boolean;
  private suspendTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly doc: VisibilityDoc | null;
  private readonly unlockListeners: Array<() => void> = [];

  constructor(private readonly options: AudioEngineOptions = {}) {
    this.doc = options.doc !== undefined ? options.doc : typeof document !== 'undefined' ? document : null;
    this.hidden = this.doc?.visibilityState === 'hidden';
    this.doc?.addEventListener('visibilitychange', this.onVisibility);
  }

  /** Null until unlock(). */
  get ctx(): AudioContext | null { return this._ctx; }
  get unlocked(): boolean { return this._ctx !== null; }

  /** A bus to connect into; null until unlock(). */
  bus(name: BusName): GainNode | null { return this._buses.get(name) ?? null; }

  /** Shared acoustic space send input; null until unlock(). */
  reverbInput(): AudioNode | null { return this.reverb?.input ?? null; }

  /** Current acoustic space preset. */
  get space(): SpacePreset { return this._space; }

  /** Smoothly switches the shared reverb to `space` (safe before unlock; applied once unlocked). */
  setSpace(space: SpacePreset, fadeSeconds = AUDIO.spaceFade): void {
    this._space = space;
    this.reverb?.setSpace(space, fadeSeconds);
  }

  /** Runs `cb` once audio is unlocked (right away if it already is). */
  onUnlock(cb: () => void): void {
    if (this._ctx) cb();
    else this.unlockListeners.push(cb);
  }

  /** Call from a user gesture. Creates the context once and lets the sound rise; later calls only resume it. */
  unlock(): void {
    if (this._ctx) {
      if (this._ctx.state === 'suspended' && !this.hidden) void this._ctx.resume().catch(() => {});
      return;
    }
    let ctx: AudioContext;
    try {
      ctx = this.options.createContext ? this.options.createContext() : new AudioContext();
    } catch (err) {
      console.warn('Audio unavailable:', err);
      return;
    }
    this._ctx = ctx;

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 8;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.005;
    limiter.release.value = 0.3;
    limiter.connect(ctx.destination);

    // Warm anti-fatigue tone shaping: master -> HPF (clean sub-bass) -> presence dip -> soft air rolloff -> limiter.
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = AUDIO.eq.highpassHz;
    hp.Q.value = 0.7;

    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = AUDIO.eq.presenceHz;
    presence.Q.value = AUDIO.eq.presenceQ;
    presence.gain.value = AUDIO.eq.presenceGainDb;

    const air = ctx.createBiquadFilter();
    air.type = 'highshelf';
    air.frequency.value = AUDIO.eq.airShelfHz;
    air.gain.value = AUDIO.eq.airShelfGainDb;

    hp.connect(presence);
    presence.connect(air);
    air.connect(limiter);

    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(hp);
    this.master = master;

    for (const name of BUS_NAMES) {
      const g = ctx.createGain();
      g.gain.value = AUDIO.buses[name];
      g.connect(master);
      this._buses.set(name, g);
    }

    const reverb = new ReverbUnit(ctx, this._space);
    reverb.output.connect(master);
    this.reverb = reverb;

    if (this.options.meter) {
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      limiter.connect(analyser);
      this.analyser = analyser;
      this.meterBuf = new Float32Array(analyser.fftSize);
    }

    if (!this.hidden) void ctx.resume().catch(() => {});
    this.applyMaster(AUDIO.unlockFadeIn);
    const listeners = this.unlockListeners.splice(0);
    for (const cb of listeners) cb();
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    this.applyMaster(AUDIO.pauseFade);
  }

  setHidden(hidden: boolean): void {
    if (this.hidden === hidden) return;
    this.hidden = hidden;
    const ctx = this._ctx;
    if (!ctx) return;
    if (this.suspendTimer !== null) {
      clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
    if (hidden) {
      this.applyMaster(AUDIO.hideFade);
      // Once faded out, stop the audio clock to save the CPU; resumed when the tab shows again.
      this.suspendTimer = setTimeout(() => {
        this.suspendTimer = null;
        if (this.hidden && ctx.state === 'running') void ctx.suspend().catch(() => {});
      }, (AUDIO.hideFade + 0.25) * 1000);
    } else {
      void ctx.resume().catch(() => {});
      this.applyMaster(AUDIO.hideFade);
    }
  }

  /** The master level being ramped toward. */
  targetLevel(): number {
    if (this.hidden) return 0;
    return AUDIO.master * (this.paused ? AUDIO.pauseDuck : 1);
  }

  /** RMS of the output in dBFS (-Infinity when silent or without a meter). Debug only. */
  level(): number {
    if (!this.analyser || !this.meterBuf) return -Infinity;
    this.analyser.getFloatTimeDomainData(this.meterBuf);
    let sum = 0;
    for (let i = 0; i < this.meterBuf.length; i++) sum += this.meterBuf[i] * this.meterBuf[i];
    const rms = Math.sqrt(sum / this.meterBuf.length);
    return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
  }

  /** Peak absolute sample of the current output window. Debug only. */
  peak(): number {
    if (!this.analyser || !this.meterBuf) return 0;
    this.analyser.getFloatTimeDomainData(this.meterBuf);
    let p = 0;
    for (let i = 0; i < this.meterBuf.length; i++) p = Math.max(p, Math.abs(this.meterBuf[i]));
    return p;
  }

  dispose(): void {
    this.doc?.removeEventListener('visibilitychange', this.onVisibility);
    if (this.suspendTimer !== null) clearTimeout(this.suspendTimer);
    this.suspendTimer = null;
    this.reverb?.dispose();
    this.reverb = null;
    void this._ctx?.close().catch(() => {});
    this._ctx = null;
    this.master = null;
    this._buses.clear();
    this.analyser = null;
  }

  private applyMaster(seconds: number): void {
    if (!this._ctx || !this.master) return;
    rampTo(this.master.gain, this.targetLevel(), seconds, this._ctx.currentTime);
  }

  private readonly onVisibility = (): void => {
    this.setHidden(this.doc?.visibilityState === 'hidden');
  };
}
