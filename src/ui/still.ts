import * as THREE from 'three';
import { castleRoute } from '../scenes/grassland/castle/route';
import type { HeightFn } from '../scenes/grassland/terrain';

const EYE_HEIGHT = 1.6;

/** Fixed camera pose used by still mode (style-comparison iframes). */
export function stillCameraPose(heightAt: HeightFn): {
  position: THREE.Vector3;
  target: THREE.Vector3;
  feet: THREE.Vector3;
} {
  const start = castleRoute.pointAt(0);
  const groundY = heightAt(8, 30);
  return {
    position: new THREE.Vector3(8, groundY + EYE_HEIGHT, 30),
    target: new THREE.Vector3(start.x, 10, start.z),
    feet: new THREE.Vector3(8, groundY, 30),
  };
}
