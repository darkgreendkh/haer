import * as THREE from 'three';
import { mulberry32 } from '../../core/random';

/** Projected size scale: pixels for a 1 m point at 1 m (about a 1080p viewport at 70 degrees), as the fireflies use. */
const PIXELS_PER_METRE = 800;

const VERT = /* glsl */ `
attribute float aAlpha;
attribute vec3 color;
uniform float uSize;
uniform float uPixels;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aAlpha > 0.0 ? clamp( uSize * uPixels / max( -mv.z, 0.1 ), 1.0, 32.0 ) : 0.0;
  vAlpha = aAlpha;
  vColor = color;
}
`;

const FRAG = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
void main() {
  if ( vAlpha <= 0.0 ) discard;
  float r = length( gl_PointCoord - 0.5 ) * 2.0;
  if ( r > 1.0 ) discard;
  // A soft round drop, a little brighter in the middle.
  float a = vAlpha * ( 1.0 - smoothstep( 0.55, 1.0, r ) );
  gl_FragColor = vec4( vColor * ( 0.9 + 0.1 * ( 1.0 - r ) ), a );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export interface ParticleBurstOptions {
  /** Pool size: never more particles than this alive at once. */
  capacity: number;
  /** Default particle colour (emit can name another). */
  color: number;
  /** Particle diameter in metres. */
  size: number;
  /** Vertical acceleration, m/s^2 (negative falls). */
  gravity: number;
  /** Seconds each particle lives; it fades out over that time. */
  life: number;
  seed: number;
  /**
   * Air drag, 1/s (default 0: none). With drag every particle's velocity relaxes toward `wind` at this rate, so the
   * swarm is carried along by the wind and falls no faster than gravity / drag.
   */
  drag?: number;
}

/** Pooled one-shot particles under gravity; one Points draw call, fades over `life`. */
export class ParticleBurst {
  readonly points: THREE.Points;
  /** Air velocity (m/s) the particles are carried toward when `drag` is set; set it each frame as the wind changes. */
  readonly wind = new THREE.Vector3();
  private readonly drag: number;
  private readonly capacity: number;
  private readonly gravity: number;
  private readonly life: number;
  private readonly defaultColor: THREE.Color;
  private readonly rng: () => number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly age: Float32Array;
  private readonly alpha: Float32Array;
  private readonly col: Float32Array;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly alphaAttr: THREE.BufferAttribute;
  private readonly colAttr: THREE.BufferAttribute;
  /** Next slot to fill: the ring buffer's oldest (all particles live equally long). */
  private cursor = 0;
  private live = 0;
  private readonly tmp = new THREE.Color();

  constructor(opts: ParticleBurstOptions) {
    this.capacity = opts.capacity;
    this.gravity = opts.gravity;
    this.life = opts.life;
    this.drag = opts.drag ?? 0;
    this.defaultColor = new THREE.Color(opts.color);
    this.rng = mulberry32(opts.seed);
    const n = opts.capacity;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.age = new Float32Array(n).fill(Infinity);
    this.alpha = new Float32Array(n);
    this.col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) this.defaultColor.toArray(this.col, i * 3);

    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.alphaAttr = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('aAlpha', this.alphaAttr);
    geo.setAttribute('color', this.colAttr);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uSize: { value: opts.size }, uPixels: { value: PIXELS_PER_METRE } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.name = 'particle-burst';
    // The particles move every frame (a stale bounding sphere), and portal projections break culling anyway.
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
  }

  /**
   * Emits up to `count` (fewer when the pool is full: the oldest are reused). Each starts within `spread` metres of
   * `origin`, flying in a random direction at up to `speed` m/s; `color` overrides the default colour for these.
   */
  emit(origin: THREE.Vector3, count: number, speed: number, spread: number, color?: number): void {
    const n = Math.min(count, this.capacity);
    const c = color === undefined ? this.defaultColor : this.tmp.setHex(color);
    const r = this.rng;
    for (let k = 0; k < n; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
      if (!(this.age[i] < this.life)) this.live++;
      // Uniform in a ball (start) and on a sphere (direction).
      const u = 2 * r() - 1;
      const th = r() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const dr = spread * Math.cbrt(r());
      const v = speed * (0.35 + 0.65 * r());
      const dx = s * Math.cos(th);
      const dz = s * Math.sin(th);
      const u2 = 2 * r() - 1;
      const th2 = r() * Math.PI * 2;
      const s2 = Math.sqrt(1 - u2 * u2);
      this.pos[i * 3] = origin.x + dx * dr;
      this.pos[i * 3 + 1] = origin.y + u * dr;
      this.pos[i * 3 + 2] = origin.z + dz * dr;
      this.vel[i * 3] = s2 * Math.cos(th2) * v;
      this.vel[i * 3 + 1] = u2 * v;
      this.vel[i * 3 + 2] = s2 * Math.sin(th2) * v;
      this.age[i] = 0;
      this.alpha[i] = 1;
      c.toArray(this.col, i * 3);
    }
    this.posAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
  }

  update(dt: number): void {
    if (this.live === 0) return;
    const g = this.gravity;
    // Exact exponential relaxation toward the wind over dt (stable for any dt).
    const k = this.drag > 0 ? 1 - Math.exp(-this.drag * dt) : 0;
    const wx = this.wind.x;
    const wy = this.wind.y;
    const wz = this.wind.z;
    for (let i = 0; i < this.capacity; i++) {
      if (!(this.age[i] < this.life)) continue;
      this.age[i] += dt;
      if (this.age[i] >= this.life) {
        this.age[i] = Infinity;
        this.alpha[i] = 0;
        this.live--;
        continue;
      }
      const j = i * 3;
      this.vel[j + 1] += g * dt;
      if (k > 0) {
        this.vel[j] += (wx - this.vel[j]) * k;
        this.vel[j + 1] += (wy - this.vel[j + 1]) * k;
        this.vel[j + 2] += (wz - this.vel[j + 2]) * k;
      }
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      // Full for the first part of its life, then fading out.
      const t = this.age[i] / this.life;
      this.alpha[i] = 1 - t * t;
    }
    this.posAttr.needsUpdate = true;
    this.alphaAttr.needsUpdate = true;
  }

  get alive(): number {
    return this.live;
  }

  dispose(): void {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}
