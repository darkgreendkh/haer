/**
 * A tiny stand-in for the Web Audio API, enough for the audio engine, layers, voices and ambiences to run in node:
 * time only moves when a test calls advance(); AudioParams record their automation and can be evaluated at a time.
 */

type ParamEvent =
  | { kind: 'set'; time: number; value: number }
  | { kind: 'linear'; time: number; value: number }
  | { kind: 'exp'; time: number; value: number }
  | { kind: 'target'; time: number; value: number; tc: number }
  | { kind: 'curve'; time: number; values: number[]; duration: number };

export class FakeParam {
  events: ParamEvent[] = [];
  private _value: number;
  constructor(private readonly ctx: FakeAudioContext, value: number) { this._value = value; }

  get value(): number { return this.at(this.ctx.currentTime); }
  set value(v: number) { this._value = v; this.events = []; }

  setValueAtTime(value: number, time: number): this { this.push({ kind: 'set', time, value }); return this; }
  linearRampToValueAtTime(value: number, time: number): this { this.push({ kind: 'linear', time, value }); return this; }
  exponentialRampToValueAtTime(value: number, time: number): this { this.push({ kind: 'exp', time, value }); return this; }
  setTargetAtTime(value: number, time: number, tc: number): this { this.push({ kind: 'target', time, value, tc }); return this; }
  setValueCurveAtTime(values: number[] | Float32Array, time: number, duration: number): this {
    this.push({ kind: 'curve', time, values: Array.from(values), duration });
    return this;
  }
  cancelScheduledValues(time: number): this { this.events = this.events.filter((e) => e.time < time); return this; }
  cancelAndHoldAtTime(time: number): this {
    const v = this.at(time);
    this.events = this.events.filter((e) => e.time < time);
    this.push({ kind: 'set', time, value: v });
    return this;
  }

  /** The value this param would have at time t. */
  at(t: number): number {
    let v = this._value;
    let lastTime = 0;
    for (let i = 0; i < this.events.length; i++) {
      const e = this.events[i];
      if (e.kind === 'linear' || e.kind === 'exp') {
        if (t >= e.time) { v = e.value; lastTime = e.time; continue; }
        if (t > lastTime) {
          const u = (t - lastTime) / Math.max(1e-9, e.time - lastTime);
          v = e.kind === 'linear' ? v + (e.value - v) * u : v * Math.pow(Math.max(1e-9, e.value) / Math.max(1e-9, v), u);
        }
        return v;
      }
      if (t < e.time) return v;
      if (e.kind === 'set') { v = e.value; lastTime = e.time; continue; }
      if (e.kind === 'curve') {
        const end = e.time + e.duration;
        if (t >= end) { v = e.values[e.values.length - 1]; lastTime = end; continue; }
        const idx = Math.min(e.values.length - 1, Math.floor(((t - e.time) / e.duration) * (e.values.length - 1)));
        return e.values[idx];
      }
      // target: approach until the next event's time (or t)
      const next = this.events[i + 1];
      const until = next ? Math.min(t, next.time) : t;
      v = e.value + (v - e.value) * Math.exp(-(until - e.time) / e.tc);
      lastTime = until;
      if (!next || t < next.time) return v;
    }
    return v;
  }

  private push(e: ParamEvent): void {
    this.events.push(e);
    this.events.sort((a, b) => a.time - b.time);
  }
}

export class FakeNode {
  readonly outputs = new Set<FakeNode | FakeParam>();
  disconnected = false;
  constructor(readonly ctx: FakeAudioContext, readonly kind: string) { ctx.nodes.push(this); }
  connect<T extends FakeNode | FakeParam>(dest: T): T { this.outputs.add(dest); this.disconnected = false; return dest; }
  disconnect(): void { this.outputs.clear(); this.disconnected = true; }
}

export class FakeGain extends FakeNode {
  readonly gain: FakeParam;
  constructor(ctx: FakeAudioContext) { super(ctx, 'gain'); this.gain = new FakeParam(ctx, 1); }
}

export class FakeFilter extends FakeNode {
  type = 'lowpass';
  readonly frequency: FakeParam;
  readonly Q: FakeParam;
  readonly gain: FakeParam;
  constructor(ctx: FakeAudioContext) {
    super(ctx, 'filter');
    this.frequency = new FakeParam(ctx, 350);
    this.Q = new FakeParam(ctx, 1);
    this.gain = new FakeParam(ctx, 0);
  }
}

class FakeScheduled extends FakeNode {
  startedAt: number | null = null;
  stoppedAt: number | null = null;
  onended: (() => void) | null = null;
  start(when = 0): void { this.startedAt = when; }
  stop(when = 0): void { this.stoppedAt = when; }
}

export class FakeOscillator extends FakeScheduled {
  type = 'sine';
  readonly frequency: FakeParam;
  readonly detune: FakeParam;
  constructor(ctx: FakeAudioContext) {
    super(ctx, 'oscillator');
    this.frequency = new FakeParam(ctx, 440);
    this.detune = new FakeParam(ctx, 0);
  }
}

export class FakeBufferSource extends FakeScheduled {
  buffer: FakeBuffer | null = null;
  loop = false;
  offset = 0;
  readonly playbackRate: FakeParam;
  constructor(ctx: FakeAudioContext) { super(ctx, 'buffer-source'); this.playbackRate = new FakeParam(ctx, 1); }
  override start(when = 0, offset = 0): void { this.startedAt = when; this.offset = offset; }
}

export class FakeBuffer {
  private readonly channels: Float32Array[];
  constructor(readonly numberOfChannels: number, readonly length: number, readonly sampleRate: number) {
    this.channels = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  get duration(): number { return this.length / this.sampleRate; }
  getChannelData(i: number): Float32Array { return this.channels[i]; }
}

export class FakeAudioContext {
  currentTime = 0;
  sampleRate: number;
  state: 'suspended' | 'running' | 'closed' = 'suspended';
  readonly nodes: FakeNode[] = [];
  readonly destination: FakeNode;
  resumeCalls = 0;
  suspendCalls = 0;
  /** What decodeAudioData does with the bytes; replace in a test. */
  decode: (data: ArrayBuffer) => Promise<FakeBuffer> = async () => new FakeBuffer(2, 100, this.sampleRate);

  constructor(sampleRate = 8000) {
    this.sampleRate = sampleRate;
    this.destination = new FakeNode(this, 'destination');
  }

  advance(seconds: number): void { this.currentTime += seconds; }

  resume(): Promise<void> { this.resumeCalls++; this.state = 'running'; return Promise.resolve(); }
  suspend(): Promise<void> { this.suspendCalls++; this.state = 'suspended'; return Promise.resolve(); }
  close(): Promise<void> { this.state = 'closed'; return Promise.resolve(); }

  createGain(): FakeGain { return new FakeGain(this); }
  createBiquadFilter(): FakeFilter { return new FakeFilter(this); }
  createOscillator(): FakeOscillator { return new FakeOscillator(this); }
  createBufferSource(): FakeBufferSource { return new FakeBufferSource(this); }
  createBuffer(channels: number, length: number, rate: number): FakeBuffer { return new FakeBuffer(channels, length, rate); }
  createDynamicsCompressor(): FakeNode & Record<string, FakeParam> {
    const n = new FakeNode(this, 'compressor') as FakeNode & Record<string, FakeParam>;
    for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = new FakeParam(this, 0);
    return n;
  }
  createStereoPanner(): FakeNode & { pan: FakeParam } {
    const n = new FakeNode(this, 'panner') as FakeNode & { pan: FakeParam };
    n.pan = new FakeParam(this, 0);
    return n;
  }
  createConvolver(): FakeNode & { buffer: FakeBuffer | null; normalize: boolean } {
    const n = new FakeNode(this, 'convolver') as FakeNode & { buffer: FakeBuffer | null; normalize: boolean };
    n.buffer = null;
    n.normalize = true;
    return n;
  }
  createAnalyser(): FakeNode & { fftSize: number; getFloatTimeDomainData(a: Float32Array): void } {
    const n = new FakeNode(this, 'analyser') as FakeNode & { fftSize: number; getFloatTimeDomainData(a: Float32Array): void };
    n.fftSize = 2048;
    n.getFloatTimeDomainData = (a) => a.fill(0);
    return n;
  }
  decodeAudioData(data: ArrayBuffer): Promise<FakeBuffer> { return this.decode(data); }

  /** Nodes of one type created so far. */
  ofType<T extends FakeNode = FakeNode>(kind: string): T[] { return this.nodes.filter((n) => n.kind === kind) as T[]; }
}

/** The fake, typed as the real thing for code under test. */
export function fakeContext(sampleRate?: number): { fake: FakeAudioContext; ctx: AudioContext } {
  const fake = new FakeAudioContext(sampleRate);
  return { fake, ctx: fake as unknown as AudioContext };
}
