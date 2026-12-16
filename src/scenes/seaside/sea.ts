import * as THREE from 'three';
import { SEASIDE } from '../../config';
import { styleUniforms } from '../../render/style';
import { HORIZON_COLOR } from '../grassland/sky';

const SEA_SIZE = 1600;
const SEA_SEGMENTS = 64;

const VERT = /* glsl */ `
uniform float uTime;
uniform float uAmp;
uniform float uBreath;
varying vec3 vWorldPos;
varying float vWave;
varying vec3 vNormalDir;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  float w1 = sin(wp.x * 0.14 + uTime * 1.15 + wp.z * 0.08);
  float w2 = cos(wp.z * 0.19 - uTime * 0.92 + wp.x * 0.05);
  float w3 = sin((wp.x - wp.z) * 0.31 + uTime * 1.55) * 0.45;
  float h = (w1 * 0.5 + w2 * 0.35 + w3 * 0.25) * uAmp * (1.0 + uBreath * 0.35) + uBreath * 0.08;
  wp.y += h;

  // Approximate wave normal for toon specular shimmer
  float dhdx = (cos(wp.x * 0.14 + uTime * 1.15 + wp.z * 0.08) * 0.07
              - sin(wp.z * 0.19 - uTime * 0.92 + wp.x * 0.05) * 0.0175
              + cos((wp.x - wp.z) * 0.31 + uTime * 1.55) * 0.035) * uAmp;
  float dhdz = (cos(wp.x * 0.14 + uTime * 1.15 + wp.z * 0.08) * 0.04
              - sin(wp.z * 0.19 - uTime * 0.92 + wp.x * 0.05) * 0.0665
              - cos((wp.x - wp.z) * 0.31 + uTime * 1.55) * 0.035) * uAmp;

  vWorldPos = wp.xyz;
  vWave = h / max(uAmp, 0.001);
  vNormalDir = normalize(vec3(-dhdx * 3.0, 1.0, -dhdz * 3.0));
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform float uBreath;
uniform vec3 uHorizon;
uniform vec3 uSunDir;
uniform sampler2D uPaper;
uniform float uPaperStrength;
varying vec3 vWorldPos;
varying float vWave;
varying vec3 vNormalDir;

float sdBox2(vec2 p, vec2 c, vec2 b) {
  vec2 d = abs(p - c) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

void main() {
  vec2 xz = vWorldPos.xz;

  // Signed distance to the stone quay (z > -12), the stone pier (x in [-3,3], z in [-34,-12]), and rocky capes (|x| > 26, z > -38)
  float dQuay = -12.0 - xz.y;
  float dPier = sdBox2(xz, vec2(0.0, -23.0), vec2(3.15, 11.15));
  float dWestCape = sdBox2(xz, vec2(-46.0, -14.0), vec2(20.0, 22.0));
  float dEastCape = sdBox2(xz, vec2(46.0, -14.0), vec2(20.0, 22.0));
  float shoreDist = min(min(dQuay, dPier), min(dWestCape, dEastCape));

  // Hand-painted 3-band coastal depth gradient (turquoise shallows -> teal -> deep cerulean)
  vec3 shallow = vec3(0.30, 0.72, 0.68);
  vec3 mid = vec3(0.17, 0.51, 0.63);
  vec3 deep = vec3(0.14, 0.36, 0.54);

  float depthT = clamp(shoreDist / 55.0, 0.0, 1.0);
  // Quantized watercolour colour steps
  float band1 = smoothstep(0.14, 0.24, depthT);
  float band2 = smoothstep(0.50, 0.64, depthT);
  vec3 col = mix(shallow, mid, band1);
  col = mix(col, deep, band2);

  // Subtle sunlit wave crest band (toon stepped)
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  vec3 halfVec = normalize(uSunDir + viewDir);
  float spec = pow(max(dot(normalize(vNormalDir), halfVec), 0.0), 28.0);
  float shimmer = step(0.32, spec + vWave * 0.16);
  col = mix(col, vec3(0.95, 0.93, 0.84), shimmer * 0.42);

  // Gentle light-band tint on wave crests
  float crest = smoothstep(0.25, 0.65, vWave);
  col *= 1.0 + crest * 0.09;

  // Animated white surf foam band hugging quay, pier, and rocky capes
  float ripple = sin(xz.x * 0.75 + xz.y * 0.65 + uTime * 2.1) * 0.28
               + cos(xz.x * 1.4 - xz.y * 1.1 - uTime * 1.6) * 0.14;
  float foamMain = 1.0 - smoothstep(0.65, 1.35, shoreDist + ripple - uBreath * 0.45);
  float foamRing = smoothstep(1.9, 2.35, shoreDist + ripple * 1.2 - uBreath * 0.45)
                 * (1.0 - smoothstep(2.45, 2.95, shoreDist + ripple * 1.2 - uBreath * 0.45))
                 * (0.5 + 0.5 * sin(uTime * 1.8 - shoreDist * 1.5));
  float foam = clamp(foamMain + foamRing * 0.55, 0.0, 1.0);
  col = mix(col, vec3(0.94, 0.96, 0.95), foam * 0.88);

  // Paper grain matching painted surfaces
  float paper = texture2D(uPaper, gl_FragCoord.xy / 256.0).r;
  col *= 1.0 + (paper - 0.5) * 2.0 * uPaperStrength;

  // Horizon fog merge
  float dist = length(cameraPosition - vWorldPos);
  float fogF = smoothstep(90.0, 560.0, dist);
  col = mix(col, uHorizon, fogF);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createSea(seaLevel: number): {
  mesh: THREE.Mesh;
  update(elapsed: number, breathOffset?: number): void;
  dispose(): void;
} {
  const geo = new THREE.PlaneGeometry(SEA_SIZE, SEA_SIZE, SEA_SEGMENTS, SEA_SEGMENTS);
  geo.rotateX(-Math.PI / 2);

  const uTime = { value: 0 };
  const uBreath = { value: 0 };
  const sunDir = new THREE.Vector3(-0.82, 0.42, 0.39).normalize();

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uBreath,
      uAmp: { value: SEASIDE.waveAmplitude },
      uHorizon: { value: HORIZON_COLOR },
      uSunDir: { value: sunDir },
      uPaper: styleUniforms.uPaper,
      uPaperStrength: styleUniforms.uPaperStrength,
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    fog: false,
    lights: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'seaside-sea';
  mesh.position.set(0, seaLevel, -420);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;

  return {
    mesh,
    update(elapsed: number, breathOffset = 0) {
      uTime.value = elapsed;
      uBreath.value = breathOffset;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
