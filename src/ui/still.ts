import * as THREE from 'three';
import { CASTLE_X, CASTLE_Z, type HeightFn } from '../scenes/grassland/terrain';

const EYE_HEIGHT = 1.6;

/** Fixed camera pose used by still mode (style-comparison iframes). */
export function stillCameraPose(heightAt: HeightFn): { position: THREE.Vector3; target: THREE.Vector3 } {
  return {
    position: new THREE.Vector3(8, heightAt(8, 30) + EYE_HEIGHT, 30),
    target: new THREE.Vector3(CASTLE_X, 8, CASTLE_Z),
  };
}
