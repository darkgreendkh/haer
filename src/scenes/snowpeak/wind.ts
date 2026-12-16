import * as THREE from 'three';
import { SNOWPEAK } from '../../config';
import { mulberry32 } from '../../core/random';
import { styleUniforms } from '../../render/style';
import { SUN_DIR } from './layout';

const GUST_RISE = 0.3;
const GUST_FALL = 1.0;
const BASE_STRENGTH = 1;
const PEAK_STRENGTH = 3;

/**
 * Horizontal unit direction the mountain wind blows toward (east-south-east): the one source for the drifting snow,
 * the prayer flags (both get it as the uniform uWindDir) and the snow thrown up by the props. Never mutate it.
 */
export const WIND_DIR = new THREE.Vector3(0.88, 0, -0.46).normalize();
/** The snow falls as it blows (vertical part added to WIND_DIR before normalising): a steady, visible snowfall. */
const DRIFT_DIP = -0.3;
/** The prayer flags' cloth lifts a little as it blows (vertical part added to WIND_DIR before normalising). */
const FLAG_LIFT = 0.08;

export interface Wind {
  readonly strength: { value: number };    // 1 calm .. 3 in a gust; shared by drift and flags
  gust(seconds: number): void;             // restarts the gust; never stacks
  update(dt: number): void;
}

function smooth01(t: number): number {
  const c = t <= 0 ? 0 : t >= 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

/** Shared mountain wind state: calm at 1, rising to 3 in 0.3 s on a gust and settling over the final 1 s; never stacks. */
export function createWind(): Wind {
  const strength = { value: BASE_STRENGTH };
  let age = Infinity;
  let duration = 0;
  let startStrength = BASE_STRENGTH;

  return {
    strength,
    gust(seconds: number) {
      if (seconds <= 0) return;
      startStrength = Math.min(PEAK_STRENGTH, Math.max(BASE_STRENGTH, strength.value));
      duration = seconds;
      age = 0;
    },
    update(dt: number) {
      if (!(age < duration)) return;
      age += dt;
      if (age >= duration) {
        age = Infinity;
        strength.value = BASE_STRENGTH;
        return;
      }
      const rise = Math.min(GUST_RISE, duration * 0.3);
      const fall = Math.min(GUST_FALL, duration - rise);
      if (age < rise) {
        const u = rise > 1e-5 ? smooth01(age / rise) : 1;
        strength.value = startStrength + (PEAK_STRENGTH - startStrength) * u;
      } else if (age <= duration - fall) {
        strength.value = PEAK_STRENGTH;
      } else {
        const u = fall > 1e-5 ? smooth01((age - (duration - fall)) / fall) : 1;
        strength.value = PEAK_STRENGTH - (PEAK_STRENGTH - BASE_STRENGTH) * u;
      }
    },
  };
}

// ============================================================================
// Wind-blown snow drift around the camera (one Points draw call)
// ============================================================================

const DRIFT_BOX_XZ = 34;
const DRIFT_BOX_Y = 9.0;
const DRIFT_BASE_SPEED = 4.4;
const PIXELS_PER_METRE = 800;

const DRIFT_VERT = /* glsl */ `
attribute vec3 aSeed;
uniform vec3 uCamera;
uniform float uTravel;
uniform float uTime;
uniform float uStrength;
uniform vec3 uWindDir;
varying float vAlpha;

void main() {
  vec3 box = vec3( ${DRIFT_BOX_XZ.toFixed(1)}, ${DRIFT_BOX_Y.toFixed(1)}, ${DRIFT_BOX_XZ.toFixed(1)} );
  vec3 windDir = normalize( uWindDir + vec3( 0.0, ${DRIFT_DIP.toFixed(2)}, 0.0 ) );
  float speedScale = 0.65 + 0.7 * aSeed.x;
  vec3 adv = windDir * ( uTravel * speedScale );

  // Cross-wind spindrift swirl that intensifies during a gust.
  float swirlAmp = 0.18 + 0.16 * uStrength;
  float ph = aSeed.y * 6.2831853 + uTime * ( 1.4 + 0.5 * uStrength );
  vec3 swirl = vec3( sin( ph ) * 0.4, cos( ph * 1.3 ) * 0.25, cos( ph ) * 0.4 ) * swirlAmp;

  // Wrap around the camera from 2 m below the eye (just under a standing player's feet) to 7 m above it, so snow
  // falls from overhead and skims the ground instead of being buried in it.
  vec3 origin = uCamera - vec3( box.x * 0.5, 2.0, box.z * 0.5 );
  vec3 world = mod( position + adv + swirl - origin, box ) + origin;

  // Fade near the wrap walls so grains never pop in or out.
  vec3 rel = ( world - origin ) / box;
  vec3 edge = smoothstep( vec3( 0.0 ), vec3( 0.12 ), rel ) * smoothstep( vec3( 1.0 ), vec3( 0.88 ), rel );
  vAlpha = edge.x * edge.y * edge.z * ( 0.7 + 0.1 * min( uStrength, 3.0 ) );

  vec4 mv = viewMatrix * vec4( world, 1.0 );
  gl_Position = projectionMatrix * mv;
  float diam = ( 0.05 + 0.035 * aSeed.z ) * ( 0.9 + 0.1 * uStrength );
  gl_PointSize = clamp( diam * ${PIXELS_PER_METRE.toFixed(1)} / max( -mv.z, 0.2 ), 1.6, 18.0 );
}
`;

const DRIFT_FRAG = /* glsl */ `
varying float vAlpha;

void main() {
  if ( vAlpha <= 0.005 ) discard;
  float r = length( gl_PointCoord - 0.5 ) * 2.0;
  if ( r > 1.0 ) discard;
  float a = vAlpha * ( 1.0 - smoothstep( 0.35, 1.0, r ) );
  // Cool white snowflake, just under the 0.85 bloom threshold.
  gl_FragColor = vec4( vec3( 0.8, 0.83, 0.88 ), a );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** SNOWPEAK.drift snow grains blown across the ridge around the camera; speed scales with `wind.strength`. */
export function createDrift(wind: Wind): {
  points: THREE.Points;
  update(dt: number, elapsed: number, camera: THREE.Vector3): void;
  dispose(): void;
} {
  const rng = mulberry32(SNOWPEAK.seed + 313);
  const n = SNOWPEAK.drift;
  const pos = new Float32Array(n * 3);
  const seeds = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = rng() * DRIFT_BOX_XZ;
    // Bias initial Y toward the lower part of the wrap box so snow hugs the ridge surface.
    const uy = rng();
    pos[i * 3 + 1] = uy * uy * DRIFT_BOX_Y;
    pos[i * 3 + 2] = rng() * DRIFT_BOX_XZ;
    seeds[i * 3] = rng();
    seeds[i * 3 + 1] = rng();
    seeds[i * 3 + 2] = rng();
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

  const uniforms = {
    uCamera: { value: new THREE.Vector3() },
    uTravel: { value: 0 },
    uTime: { value: 0 },
    uStrength: wind.strength,
    uWindDir: { value: WIND_DIR },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: DRIFT_VERT,
    fragmentShader: DRIFT_FRAG,
    transparent: true,
    depthWrite: false,
    fog: false,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'snowpeak-drift';
  points.frustumCulled = false;
  points.renderOrder = 2;

  return {
    points,
    update(dt: number, elapsed: number, camera: THREE.Vector3) {
      uniforms.uTime.value = elapsed;
      uniforms.uTravel.value += dt * DRIFT_BASE_SPEED * wind.strength.value;
      uniforms.uCamera.value.copy(camera);
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

// ============================================================================
// Plain solid-coloured prayer flags (one merged Mesh draw call, vertex flutter)
// ============================================================================

/** Five solid watercolour cloth hues (no text, no symbols) plus dark hemp rope. */
const FLAG_COLORS = [0x5c88b8, 0xd8d0be, 0xb85a48, 0x68946e, 0xcfa04e];
const ROPE_COLOR = 0x56402e;

const FLAG_VERT = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec3 color;
attribute vec3 aFlutter; // x: cloth hang 0..1, y: rope mid-span 0..1, z: phase
uniform float uTime;
uniform float uStrength;
uniform vec3 uWindDir;
varying vec3 vColor;
varying vec3 vWorldNormal;

void main() {
  vec3 pos = position;
  float cloth = aFlutter.x;
  float ropeSway = aFlutter.y;
  float phase = aFlutter.z;

  vec3 windDir = normalize( uWindDir + vec3( 0.0, ${FLAG_LIFT.toFixed(2)}, 0.0 ) );
  float rate = 3.6 + 1.8 * uStrength;
  float wave = sin( uTime * rate + phase - cloth * 3.4 ) + 0.45 * sin( uTime * rate * 1.7 + phase * 1.9 - cloth * 5.5 );

  // Rope sways gently across mid-span; cloth lifts and ripples in the wind proportionally to uStrength.
  float amp = uStrength;
  pos += windDir * ( ropeSway * 0.025 * amp * sin( uTime * 2.1 + phase ) );
  if ( cloth > 0.0 ) {
    float lift = clamp( 0.16 * amp, 0.0, 0.62 ) * cloth;
    pos += windDir * ( lift + 0.055 * amp * cloth * cloth * wave );
    pos.y += 0.045 * amp * cloth * ( 0.5 + 0.5 * wave );
  }

  vec4 worldPos = modelMatrix * vec4( pos, 1.0 );
  vWorldNormal = normalize( mat3( modelMatrix ) * normal + windDir * ( cloth * 0.35 * wave ) );
  vColor = color;
  vec4 mvPosition = viewMatrix * worldPos;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FLAG_FRAG = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform vec3 uSunDir;
uniform sampler2D uPaper;
uniform float uPaperStrength;
varying vec3 vColor;
varying vec3 vWorldNormal;

void main() {
  // Double-sided cloth light: warm alpine sun + translucent backlight so flags glow softly against the sky without blooming.
  vec3 n = normalize( gl_FrontFacing ? vWorldNormal : -vWorldNormal );
  float ndl = dot( n, uSunDir );
  float band = mix( 0.68, 1.08, smoothstep( -0.2, 0.45, ndl ) );
  vec3 col = vColor * band;

  float paper = texture2D( uPaper, gl_FragCoord.xy / 256.0 ).r;
  col *= 1.0 + ( paper - 0.5 ) * 2.0 * uPaperStrength;

  gl_FragColor = vec4( col, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

/** Builds sagging hemp lines hung with plain solid-coloured cloth rectangles fluttering with `wind.strength`. */
export function createPrayerFlags(
  lines: Array<[THREE.Vector3, THREE.Vector3]>,
  wind: Wind,
): { mesh: THREE.Mesh; update(elapsed: number): void; dispose(): void } {
  const rng = mulberry32(SNOWPEAK.seed + 607);
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const flutters: number[] = [];
  const indices: number[] = [];
  const tmpCol = new THREE.Color();

  const pushVert = (
    x: number, y: number, z: number,
    nx: number, ny: number, nz: number,
    col: THREE.Color,
    cloth: number, ropeSway: number, phase: number,
  ): number => {
    const idx = positions.length / 3;
    positions.push(x, y, z);
    normals.push(nx, ny, nz);
    colors.push(col.r, col.g, col.b);
    flutters.push(cloth, ropeSway, phase);
    return idx;
  };

  const ropeCol = new THREE.Color(ROPE_COLOR);
  const catenary = (a: THREE.Vector3, b: THREE.Vector3, sag: number, u: number, out: THREE.Vector3): THREE.Vector3 => {
    out.lerpVectors(a, b, u);
    out.y -= sag * 4 * u * (1 - u);
    return out;
  };

  const p0 = new THREE.Vector3();
  const p1 = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const side = new THREE.Vector3();

  let colorCursor = 0;
  for (const [start, end] of lines) {
    const span = start.distanceTo(end);
    if (span < 0.3) continue;
    const sag = Math.min(0.85, span * 0.065);
    const linePhase = rng() * Math.PI * 2;

    dir.subVectors(end, start).normalize();
    side.set(-dir.z, 0, dir.x);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
    side.normalize();

    // 1. Thin crossed-ribbon hemp rope along the catenary.
    const ropeSegs = Math.max(8, Math.round(span * 2));
    const rHalf = 0.014;
    for (let s = 0; s < ropeSegs; s++) {
      const u0 = s / ropeSegs;
      const u1 = (s + 1) / ropeSegs;
      catenary(start, end, sag, u0, p0);
      catenary(start, end, sag, u1, p1);
      const sw0 = 4 * u0 * (1 - u0);
      const sw1 = 4 * u1 * (1 - u1);
      const v0 = pushVert(p0.x, p0.y - rHalf, p0.z, side.x, 0, side.z, ropeCol, 0, sw0, linePhase);
      const v1 = pushVert(p0.x, p0.y + rHalf, p0.z, side.x, 0, side.z, ropeCol, 0, sw0, linePhase);
      const v2 = pushVert(p1.x, p1.y - rHalf, p1.z, side.x, 0, side.z, ropeCol, 0, sw1, linePhase);
      const v3 = pushVert(p1.x, p1.y + rHalf, p1.z, side.x, 0, side.z, ropeCol, 0, sw1, linePhase);
      indices.push(v0, v2, v1, v1, v2, v3);
    }

    // 2. Plain solid-coloured cloth flags (subdivided 3 x 4 so each cloth waves smoothly).
    const flagSpacing = 0.44;
    const usable = Math.max(0, span - 0.9);
    const flagCount = Math.floor(usable / flagSpacing);
    const flagW = 0.25;
    const flagH = 0.33;
    const cols = 3;
    const rows = 4;

    for (let f = 0; f < flagCount; f++) {
      const uCenter = (0.55 + f * flagSpacing) / span;
      const du = (flagW * 0.5) / span;
      if (uCenter + du >= 0.96) break;

      tmpCol.setHex(FLAG_COLORS[colorCursor % FLAG_COLORS.length]);
      colorCursor++;
      const flagPhase = linePhase + f * 0.85 + rng() * 0.5;

      const baseIdx = positions.length / 3;
      for (let r = 0; r <= rows; r++) {
        const cloth = r / rows;
        for (let c = 0; c <= cols; c++) {
          const u = uCenter + ((c / cols) * 2 - 1) * du;
          catenary(start, end, sag, u, p0);
          const sw = 4 * u * (1 - u);
          pushVert(p0.x, p0.y - cloth * flagH, p0.z, side.x, 0, side.z, tmpCol, cloth, sw, flagPhase);
        }
      }
      const stride = cols + 1;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const a = baseIdx + r * stride + c;
          const b = a + 1;
          const d = a + stride;
          const e = d + 1;
          indices.push(a, d, b, b, d, e);
        }
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('aFlutter', new THREE.Float32BufferAttribute(flutters, 3));
  geo.setIndex(indices);

  const uniforms = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
    uTime: { value: 0 },
    uStrength: wind.strength,
    uWindDir: { value: WIND_DIR },
    uSunDir: { value: SUN_DIR.clone() },
    uPaper: styleUniforms.uPaper,
    uPaperStrength: styleUniforms.uPaperStrength,
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: FLAG_VERT,
    fragmentShader: FLAG_FRAG,
    side: THREE.DoubleSide,
    fog: true,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'snowpeak-prayer-flags';
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;

  return {
    mesh,
    update(elapsed: number) {
      uniforms.uTime.value = elapsed;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
