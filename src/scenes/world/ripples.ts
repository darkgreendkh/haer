import * as THREE from 'three';

/** Seconds a ring lives, from spawn until it has faded out. */
export const RIPPLE_LIFE = 2;
/** Ring expansion speed, metres per second. */
const RIPPLE_SPEED = 1.1;
/** Gaussian half-width of the ring band, metres. */
const RIPPLE_WIDTH = 0.22;
/** Wavelength of the crests inside the band, metres. */
const RIPPLE_WAVELENGTH = 0.35;
/** Peak slope of a fresh ring at strength 1. */
const RIPPLE_SLOPE = 0.35;

/**
 * GLSL: uniform vec4 uRipples[RIPPLE_CAPACITY] (x, z, startTime, strength), uRippleTime;
 * vec2 rippleSlope( vec2 xz ) — summed ring slopes, for perturbing a water normal.
 * A ring with strength 0 contributes nothing.
 */
export function rippleGlsl(capacity: number): string {
  const k = (2 * Math.PI) / RIPPLE_WAVELENGTH;
  return /* glsl */ `
#define RIPPLE_CAPACITY ${capacity}
uniform vec4 uRipples[ ${capacity} ];
uniform float uRippleTime;

vec2 rippleSlope( vec2 xz ) {
  vec2 slope = vec2( 0.0 );
  for ( int i = 0; i < RIPPLE_CAPACITY; i++ ) {
    vec4 r = uRipples[ i ];
    float age = uRippleTime - r.z;
    if ( r.w <= 0.0 || age < 0.0 || age > ${RIPPLE_LIFE.toFixed(4)} ) continue;
    vec2 d = xz - r.xy;
    float dist = length( d );
    float x = dist - age * ${RIPPLE_SPEED.toFixed(4)};
    float band = exp( -( x * x ) / ${(RIPPLE_WIDTH * RIPPLE_WIDTH).toFixed(5)} );
    float life = 1.0 - age / ${RIPPLE_LIFE.toFixed(4)};
    // Radial derivative of a crest train sin(kx) under the band; points away from the centre.
    float dhdr = ${RIPPLE_SLOPE.toFixed(4)} * r.w * life * life * band * cos( x * ${k.toFixed(4)} );
    slope += d / max( dist, 1e-3 ) * dhdr;
  }
  return slope;
}
`;
}

/** Fixed-capacity ring buffer of expanding water rings, written straight into shader uniforms. */
export class RippleRings {
  readonly uniforms: { uRipples: { value: THREE.Vector4[] }; uRippleTime: { value: number } };
  /** Spawn order of each slot's ring (for replacing the oldest); -1 = free. */
  private readonly order: number[];
  private spawned = 0;

  constructor(capacity: number) {
    this.uniforms = {
      uRipples: { value: Array.from({ length: capacity }, () => new THREE.Vector4(0, 0, 0, 0)) },
      uRippleTime: { value: 0 },
    };
    this.order = new Array<number>(capacity).fill(-1);
  }

  /** Starts a ring at (x, z) now (the last update's time); reuses a free slot, else the oldest ring's. */
  spawn(x: number, z: number, strength = 1): void {
    let slot = this.order.indexOf(-1);
    if (slot < 0) {
      slot = 0;
      for (let i = 1; i < this.order.length; i++) if (this.order[i] < this.order[slot]) slot = i;
    }
    this.uniforms.uRipples.value[slot].set(x, z, this.uniforms.uRippleTime.value, strength);
    this.order[slot] = this.spawned++;
  }

  /** Sets the shader time and frees rings RIPPLE_LIFE seconds old. */
  update(elapsed: number): void {
    this.uniforms.uRippleTime.value = elapsed;
    const rings = this.uniforms.uRipples.value;
    for (let i = 0; i < rings.length; i++) {
      if (this.order[i] >= 0 && elapsed - rings[i].z >= RIPPLE_LIFE) {
        rings[i].w = 0;
        this.order[i] = -1;
      }
    }
  }

  activeCount(): number {
    let n = 0;
    for (const o of this.order) if (o >= 0) n++;
    return n;
  }
}
