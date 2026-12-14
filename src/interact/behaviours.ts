/** Smoothstep-eased 0..1 open/close state that reverses smoothly mid-way. */
export class Toggle {
  private _open: boolean;
  private progress: number;

  constructor(private readonly duration: number, open = false) {
    this._open = open;
    this.progress = open ? 1 : 0;
  }

  get open(): boolean { return this._open; }

  /** Eased progress 0 (closed) .. 1 (open). */
  get t(): number {
    const p = this.progress;
    return p * p * (3 - 2 * p);
  }

  get moving(): boolean {
    return this._open ? this.progress < 1 : this.progress > 0;
  }

  toggle(): void {
    this._open = !this._open;
  }

  update(dt: number): void {
    const target = this._open ? 1 : 0;
    if (this.progress === target) return;
    if (this.duration <= 0) {
      this.progress = target;
      return;
    }
    const step = dt / this.duration;
    if (this._open) this.progress = this.progress + step >= 1 - 1e-6 ? 1 : this.progress + step;
    else this.progress = this.progress - step <= 1e-6 ? 0 : this.progress - step;
  }
}

/** Free-spinning angle with exponential velocity damping. */
export class Spinner {
  angle = 0;
  velocity = 0;

  constructor(private readonly damping: number) {}

  /** Adds `velocity`; repeated kicks stack up to twice one kick, so mashing E never makes it a blur. */
  kick(velocity: number): void {
    const max = 2 * Math.abs(velocity);
    this.velocity = Math.max(-max, Math.min(max, this.velocity + velocity));
  }

  update(dt: number): void {
    if (this.velocity === 0) return;
    this.velocity *= Math.exp(-this.damping * dt);
    this.angle += this.velocity * dt;
    if (Math.abs(this.velocity) < 1e-4) this.velocity = 0;
  }
}

const MAX_SWING_SUBSTEP = 0.005;

/** Damped harmonic pendulum integrated via substepped semi-implicit Euler so large dt never gains energy. */
export class Swing {
  angle = 0;
  private velocity = 0;
  private readonly omegaSq: number;

  constructor(frequencyHz: number, private readonly damping: number) {
    const omega = 2 * Math.PI * frequencyHz;
    this.omegaSq = omega * omega;
  }

  kick(angularVelocity: number): void {
    this.velocity += angularVelocity;
  }

  update(dt: number): void {
    if (this.angle === 0 && this.velocity === 0) return;
    const steps = Math.max(1, Math.ceil(dt / MAX_SWING_SUBSTEP));
    const h = dt / steps;
    const damp = Math.exp(-this.damping * h);
    for (let i = 0; i < steps; i++) {
      this.velocity -= this.omegaSq * this.angle * h;
      this.velocity *= damp;
      this.angle += this.velocity * h;
    }
    if (Math.abs(this.angle) < 1e-5 && Math.abs(this.velocity) < 1e-5) {
      this.angle = 0;
      this.velocity = 0;
    }
  }
}

/** One-shot half-sine pulse: 0 -> 1 -> 0 over duration. */
export class Pulse {
  private age = Infinity;

  constructor(private readonly duration: number) {}

  get t(): number {
    if (this.age >= this.duration || this.duration <= 0) return 0;
    return Math.sin((this.age / this.duration) * Math.PI);
  }

  trigger(): void {
    this.age = 0;
  }

  update(dt: number): void {
    if (this.age < this.duration) this.age += dt;
  }
}
