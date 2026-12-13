import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { currentStyle, styleUniforms } from './style';

/** 0.4 gives a 0.004-0.008 rad shell (about 3.5-7 px at 1080p, FOV 70) for the preset widths; 0.05 was sub-pixel. */
const OUTLINE_DISTANCE_FACTOR = 0.4;

const VERT = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
uniform float uOutlineWidth;
void main() {
  vec4 worldPos = modelMatrix * vec4( position, 1.0 );
  vec3 worldNormal = normalize( mat3( modelMatrix ) * normal );
  // Scale by camera distance so the shell keeps a roughly constant on-screen width.
  worldPos.xyz += worldNormal * uOutlineWidth * distance( worldPos.xyz, cameraPosition ) * ${OUTLINE_DISTANCE_FACTOR.toFixed(3)};
  vec4 mvPosition = viewMatrix * worldPos;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
#include <common>
#include <fog_pars_fragment>
void main() {
  gl_FragColor = vec4( uColor, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

const FALLBACK = new THREE.Color(0x808080);

/**
 * Inverted-hull outline added as a child of `mesh`. Colour is `darkenFrom * outlineDarken`
 * (style at creation time); darkenFrom defaults to the mesh material's colour.
 */
export function addOutline(mesh: THREE.Mesh, darkenFrom?: THREE.Color): THREE.Mesh {
  const matColor = (mesh.material as THREE.Material & { color?: THREE.Color }).color;
  // Darken in sRGB so outlineDarken is perceptual; scaling the linear value would look far lighter.
  const color = (darkenFrom ?? matColor ?? FALLBACK).clone()
    .convertLinearToSRGB().multiplyScalar(currentStyle().outlineDarken).convertSRGBToLinear();

  // Weld split vertices so hard-edged geometry (boxes) gets averaged normals and the shell has no gaps.
  const src = mesh.geometry.clone();
  for (const name of Object.keys(src.attributes)) if (name !== 'position') src.deleteAttribute(name);
  const geo = mergeVertices(src);
  src.dispose();
  geo.computeVertexNormals();

  const material = new THREE.ShaderMaterial({
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uOutlineWidth: styleUniforms.uOutlineWidth,
      uColor: { value: color },
    },
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.BackSide,
    fog: true,
  });
  const outline = new THREE.Mesh(geo, material);
  outline.name = 'outline';
  outline.castShadow = false;
  outline.receiveShadow = false;
  mesh.add(outline);
  return outline;
}
