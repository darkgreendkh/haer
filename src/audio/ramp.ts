/**
 * Moves an AudioParam from wherever it is now to `value` over `seconds`, linearly; never a jump. Holds the current
 * automated value first, so a ramp started mid-ramp continues smoothly from where the old one had got to.
 */
export function rampTo(param: AudioParam, value: number, seconds: number, now: number): void {
  if (typeof param.cancelAndHoldAtTime === 'function') {
    param.cancelAndHoldAtTime(now);
  } else {
    const current = param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(current, now);
  }
  param.linearRampToValueAtTime(value, now + Math.max(0.01, seconds));
}

/** Eases a param toward `value` (exponential approach with time constant `tc`); for per-frame parameter tracking. */
export function glide(param: AudioParam, value: number, now: number, tc = 0.15): void {
  param.setTargetAtTime(value, now, tc);
}
