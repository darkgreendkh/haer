import * as THREE from 'three';
import { Engine } from './core/Engine';

const engine = new Engine(document.getElementById('app') as HTMLCanvasElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9ec9e8);
const cube = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshNormalMaterial());
scene.add(cube);
engine.camera.position.set(0, 0.5, 3);

engine.start((dt) => {
  cube.rotation.x += dt;
  cube.rotation.y += dt * 0.7;
  engine.renderer.render(scene, engine.camera);
});
