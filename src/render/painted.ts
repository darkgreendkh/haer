import * as THREE from 'three';
import { getRampTexture, styleUniforms } from './style';

const PARS = /* glsl */ `
#include <gradientmap_pars_fragment>
uniform sampler2D uPaper;
uniform float uPaperStrength;
uniform vec3 uShadowTint;
`;

// Runs after all lighting (direct, shadowed, hemisphere) has been accumulated into outgoingLight,
// just before it is written to gl_FragColor. Shadow attenuation is folded into directLight.color
// before RE_Direct_Toon, so a fully shadowed fragment only has indirect light: tinting has to look
// at the final lit/unlit ratio rather than at the ramp lookup.
const MAIN = /* glsl */ `
{
  const vec3 lumaW = vec3( 0.2126, 0.7152, 0.0722 );
  float lit = dot( outgoingLight, lumaW ) / max( dot( diffuseColor.rgb, lumaW ), 1e-4 );
  float shade = 1.0 - smoothstep( 0.3, 0.85, lit );
  vec3 tintHue = uShadowTint / max( dot( uShadowTint, lumaW ), 1e-4 );
  outgoingLight *= mix( vec3( 1.0 ), tintHue, shade * 0.5 );
  float paper = texture2D( uPaper, gl_FragCoord.xy / 256.0 ).r;
  outgoingLight *= 1.0 + ( paper - 0.5 ) * 2.0 * uPaperStrength;
}
#include <opaque_fragment>
`;

/** MeshToonMaterial on the shared soft ramp, with cool shadow tint and screen-space paper grain. */
export function createPaintedMaterial(opts: {
  color?: THREE.ColorRepresentation; vertexColors?: boolean; side?: THREE.Side; map?: THREE.Texture;
}): THREE.MeshToonMaterial {
  const mat = new THREE.MeshToonMaterial({
    color: opts.color ?? 0xffffff,
    vertexColors: opts.vertexColors ?? false,
    side: opts.side ?? THREE.FrontSide,
    map: opts.map ?? null,
    gradientMap: getRampTexture(),
  });
  // Cast from front faces: faces turned away from the sun then sit behind the lit side in the shadow map
  // and are consistently shadowed (default back-face casting makes them self-compare and speckle, which
  // the toon ramp would show because it still lights N.L < 0). Lit-face acne is handled by normalBias.
  mat.shadowSide = THREE.FrontSide;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uPaper = styleUniforms.uPaper;
    shader.uniforms.uPaperStrength = styleUniforms.uPaperStrength;
    shader.uniforms.uShadowTint = styleUniforms.uShadowTint;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <gradientmap_pars_fragment>', PARS)
      .replace('#include <opaque_fragment>', MAIN);
  };
  mat.customProgramCacheKey = () => 'painted';
  return mat;
}
