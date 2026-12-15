import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RAINGARDEN } from '../../config';
import { mulberry32 } from '../../core/random';
import { PieceCollector } from '../../render/meshUtil';
import { styleUniforms } from '../../render/style';
import { SKY_GLSL, type SkyUniforms } from '../grassland/sky';
import { type RippleRings, rippleGlsl } from '../world/ripples';
import { FOG_FAR, FOG_NEAR, type RaingardenLayout } from './layout';

/** Grey-green rain fog; the scene fog uses the same colour. */
export const FOG_COLOR = new THREE.Color(0xa7b3aa);
/** Dark, slightly green water seen straight down, mixed under the sky reflection by the Fresnel term. */
const DEEP_COLOR = new THREE.Color(0x26302b);
/** Puddles lie this far above the path level (the gravel is at 0.02). */
const PUDDLE_LIFT = 0.035;
/** The pond's water disc reaches under the stone coping. */
const POND_OVERLAP = 0.2;
/** Raindrop rings: cell size (m) and drops per cell per second, in two offset layers. */
const DROP_CELL = 0.5;
const DROP_RATE = 0.9;
/** Splash strength of a footstep's ring. */
const SPLASH_STRENGTH = 0.7;
/** Faster than this (m/s, horizontal) counts as walking; a jump of more than a metre in one frame is a teleport. */
const WALK_SPEED_MIN = 1;
const TELEPORT = 1;

const COLORS = { pad: 0x4f7a43, padDark: 0x3d6236, lily: 0xf3eee6, lilyPink: 0xe7aab8, lilyHeart: 0xe8c860 };

const VERT = /* glsl */ `
attribute float aPuddle;
attribute float aEdge;
varying vec3 vWorldPos;
varying float vPuddle;
varying float vEdge;
void main() {
  vec4 wp = modelMatrix * vec4( position, 1.0 );
  vWorldPos = wp.xyz;
  vPuddle = aPuddle;
  vEdge = aEdge;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

function fragmentShader(rippleCapacity: number): string {
  return /* glsl */ `
${SKY_GLSL}
${rippleGlsl(rippleCapacity)}
uniform vec3 uDeep;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
uniform float uDropCell;
uniform float uDropRate;
uniform sampler2D uPaper;
uniform float uPaperStrength;
varying vec3 vWorldPos;
varying float vPuddle;
varying float vEdge;

float gwHash( vec2 p ) {
  return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
}

/**
 * One layer of raindrop rings, all in the shader: every cell of the grid gets a drop once per cycle (its phase
 * hashed from the cell), at a spot re-hashed each cycle; the ring spreads and fades over the cycle.
 */
vec2 gwDropSlope( vec2 xz, float seed ) {
  vec2 cell = floor( xz / uDropCell );
  float t = uTime * uDropRate + gwHash( cell + seed );
  float cycle = floor( t );
  float age = fract( t );
  vec2 jitter = vec2( gwHash( cell + cycle * 1.37 + seed + 3.1 ), gwHash( cell + cycle * 2.11 + seed + 7.7 ) ) - 0.5;
  vec2 centre = ( cell + 0.5 + jitter * 0.3 ) * uDropCell;
  vec2 d = xz - centre;
  float dist = length( d );
  float x = dist - age * uDropCell * 0.4;
  float band = exp( -x * x / 0.0016 );
  float fade = ( 1.0 - age ) * ( 1.0 - age );
  return d / max( dist, 1e-3 ) * ( 0.5 * fade * band * cos( x * 60.0 ) );
}

void main() {
  vec2 xz = vWorldPos.xz;
  vec2 slope = rippleSlope( xz ) + gwDropSlope( xz, 0.0 ) + gwDropSlope( xz + uDropCell * 0.5, 19.7 );
  vec3 N = normalize( vec3( -slope.x, 1.0, -slope.y ) );
  vec3 V = normalize( vWorldPos - cameraPosition );
  vec3 R = reflect( V, N );
  R.y = max( R.y, 0.002 );
  R = normalize( R );

  // The overcast sky mirrored, a little darker than the sky itself, over dark water.
  vec3 refl = skyWash( R ) * 0.72;
  float cosV = clamp( dot( -V, N ), 0.0, 1.0 );
  float fresnel = mix( 0.25, 0.8, pow( 1.0 - cosV, 3.0 ) );
  vec3 col = mix( uDeep, refl, fresnel );

  // Puddles fade out at a ragged rim; the pond is solid.
  float rag = gwHash( floor( xz * 6.0 ) ) * 0.12 + 0.06 * sin( xz.x * 3.1 + xz.y * 2.3 );
  float alpha = mix( 1.0, 1.0 - smoothstep( 0.72, 1.0, vEdge + rag ), vPuddle );
  if ( alpha < 0.01 ) discard;

  float paper = texture2D( uPaper, gl_FragCoord.xy / 256.0 ).r;
  col *= 1.0 + ( paper - 0.5 ) * 2.0 * uPaperStrength;
  col = mix( col, uFogColor, smoothstep( uFogNear, uFogFar, distance( cameraPosition, vWorldPos ) ) );

  gl_FragColor = vec4( col, alpha );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
}

/** A flat disc of `radius` at (x, y, z) with aPuddle = puddle and aEdge = distance from the centre / radius. */
function disc(x: number, y: number, z: number, radius: number, segments: number, puddle: number): THREE.BufferGeometry {
  const g = new THREE.CircleGeometry(radius, segments, 0, Math.PI * 2);
  g.rotateX(-Math.PI / 2);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const pos = g.getAttribute('position');
  const edge = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) edge[i] = Math.hypot(pos.getX(i), pos.getZ(i)) / radius;
  g.setAttribute('aEdge', new THREE.BufferAttribute(edge, 1));
  g.setAttribute('aPuddle', new THREE.BufferAttribute(new Float32Array(pos.count).fill(puddle), 1));
  g.translate(x, y, z);
  return g;
}

/** Puddles and the pond: dark sky-tinted water with procedural raindrop rings plus RippleRings. */
export function createGardenWater(layout: RaingardenLayout, sky: SkyUniforms, ripples: RippleRings):
  { group: THREE.Group; update(elapsed: number): void; dispose(): void } {
  const group = new THREE.Group();
  group.name = 'raingarden-water-group';
  const { pond } = layout;
  const parts = [disc(pond.center[0], pond.waterY, pond.center[1], pond.radius + POND_OVERLAP, 96, 0)];
  for (const p of layout.puddles) {
    const [x, z] = p.center;
    parts.push(disc(x, layout.heightAt(x, z) + PUDDLE_LIFT, z, p.radius, 40, 1));
  }
  const geo = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  if (!geo) throw new Error('raingarden: failed to merge the water');
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...sky,
      ...ripples.uniforms,
      uDeep: { value: DEEP_COLOR.clone() },
      uFogColor: { value: FOG_COLOR.clone() },
      uFogNear: { value: FOG_NEAR },
      uFogFar: { value: FOG_FAR },
      uDropCell: { value: DROP_CELL },
      uDropRate: { value: DROP_RATE },
      uPaper: styleUniforms.uPaper,
      uPaperStrength: styleUniforms.uPaperStrength,
    },
    vertexShader: VERT,
    fragmentShader: fragmentShader(ripples.uniforms.uRipples.value.length),
    transparent: true,
    fog: false,
    lights: false,
  });
  const water = new THREE.Mesh(geo, mat);
  water.name = 'raingarden-water';
  water.frustumCulled = false;
  water.castShadow = false;
  water.receiveShadow = false;
  group.add(water);

  // Lily pads (notched discs) and a few flowers floating on the pond.
  const rng = mulberry32(RAINGARDEN.seed + 77);
  const pads = new PieceCollector();
  for (let i = 0; i < 22; i++) {
    const a = rng() * Math.PI * 2;
    const r = 1.2 + Math.sqrt(rng()) * (pond.radius - 1.8);
    const x = pond.center[0] + Math.cos(a) * r;
    const z = pond.center[1] + Math.sin(a) * r;
    const size = 0.28 + rng() * 0.22;
    const pad = new THREE.CircleGeometry(size, 12, 0.35, Math.PI * 2 - 0.35);
    pad.rotateX(-Math.PI / 2);
    pads.add(pad, i % 3 === 0 ? COLORS.padDark : COLORS.pad, x, pond.waterY + 0.012 + i * 0.0004, z, rng() * Math.PI * 2);
    if (i % 4 === 1) {
      const petal = i % 8 === 1 ? COLORS.lilyPink : COLORS.lily;
      for (let k = 0; k < 5; k++) {
        const pa = (k / 5) * Math.PI * 2;
        pads.add(new THREE.ConeGeometry(0.05, 0.14, 4), petal, x + Math.cos(pa) * 0.05, pond.waterY + 0.07, z + Math.sin(pa) * 0.05,
          -pa + Math.PI / 2, 0, -0.7);
      }
      pads.sphere(0.035, COLORS.lilyHeart, x, pond.waterY + 0.08, z, 6);
    }
  }
  const padMesh = pads.build('raingarden-lilypads', undefined, false);
  (padMesh.material as THREE.Material).side = THREE.DoubleSide;
  group.add(padMesh);

  return {
    group,
    update(elapsed: number) {
      ripples.update(elapsed);
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      padMesh.geometry.dispose();
      (padMesh.material as THREE.Material).dispose();
    },
  };
}

/** Spawns a splash ring at the feet every RAINGARDEN.splashInterval seconds while the player walks inside a puddle. */
export function createSplashes(layout: RaingardenLayout, ripples: RippleRings):
  { update(dt: number, feet: THREE.Vector3): void } {
  const last = new THREE.Vector3();
  let hasLast = false;
  // Primed, so the first step into a puddle splashes at once.
  let timer = RAINGARDEN.splashInterval;
  return {
    update(dt: number, feet: THREE.Vector3) {
      const moved = hasLast ? Math.hypot(feet.x - last.x, feet.z - last.z) : 0;
      last.copy(feet);
      hasLast = true;
      const walking = dt > 0 && moved < TELEPORT && moved / dt > WALK_SPEED_MIN;
      const puddle = walking
        ? layout.puddles.find((p) => Math.hypot(feet.x - p.center[0], feet.z - p.center[1]) < p.radius)
        : undefined;
      if (!puddle || feet.y > layout.heightAt(puddle.center[0], puddle.center[1]) + 0.3) {
        timer = RAINGARDEN.splashInterval;
        return;
      }
      timer += dt;
      if (timer >= RAINGARDEN.splashInterval) {
        timer -= RAINGARDEN.splashInterval;
        ripples.spawn(feet.x, feet.z, SPLASH_STRENGTH);
      }
    },
  };
}
