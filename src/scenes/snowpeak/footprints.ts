import * as THREE from 'three';
import { PLAYER, SNOWPEAK } from '../../config';
import { createPaintedMaterial } from '../../render/painted';
import type { SnowpeakLayout } from './layout';
import { SNOW_COLOR } from './summit';

const GROUNDED_EPS = 0.08;
const LATERAL_OFFSET = 0.12;
const GROUND_LIFT = 0.01;
/** Cool blue-grey shadow in a fresh boot hollow, fading back into SNOW_COLOR over footprintLife. */
const FRESH_PRINT_COLOR = 0x7387a3;

/** Builds a rounded boot-sole oval lying in the XZ plane, toe pointing toward -Z. */
function createBootPrintGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CircleGeometry(1, 14);
  geo.rotateX(-Math.PI / 2);
  // 0.16 m wide (radius 0.08), 0.30 m long (radius 0.15), slightly narrower at the heel (+Z).
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const heelTaper = z > 0 ? 1 - 0.18 * z : 1;
    pos.setX(i, x * 0.082 * heelTaper);
    pos.setZ(i, z * 0.148);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Pooled snow footprints (one InstancedMesh draw call, capped at `SNOWPEAK.footprints`).
 * Stamps alternating left/right prints every `SNOWPEAK.footprintSpacing` metres while grounded on snow,
 * aligned with the walk direction and terrain slope, fading into the snow colour over `SNOWPEAK.footprintLife`.
 */
export function createFootprints(layout: SnowpeakLayout): {
  mesh: THREE.InstancedMesh;
  /** `away`: the player is not in this world (a remote update through an open portal): prints age, none are made. */
  update(dt: number, feet: THREE.Vector3, away?: boolean): void;
  count(): number;
  printAt(i: number, out: THREE.Vector3): THREE.Vector3;
  dispose(): void;
} {
  const cap = SNOWPEAK.footprints;
  const geo = createBootPrintGeometry();
  const mat = createPaintedMaterial({ color: 0xffffff });
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -1;
  mat.polygonOffsetUnits = -2;

  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.name = 'snowpeak-footprints';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  const freshCol = new THREE.Color(FRESH_PRINT_COLOR);
  const snowCol = new THREE.Color(SNOW_COLOR);
  const tmpCol = new THREE.Color();
  const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
  for (let i = 0; i < cap; i++) {
    mesh.setMatrixAt(i, zeroMat);
    mesh.setColorAt(i, snowCol);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  // Chronological ring buffer: `head` is the oldest active slot, `len` is the number of active prints (0..cap).
  const pxArr = new Float32Array(cap);
  const pyArr = new Float32Array(cap);
  const pzArr = new Float32Array(cap);
  const ageArr = new Float32Array(cap);
  let head = 0;
  let len = 0;

  let hasLast = false;
  let lastX = 0;
  let lastZ = 0;
  let distAcc = 0;
  let nextSide = 1; // +1 right, -1 left

  const normal = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const rotMat = new THREE.Matrix4();
  const instMat = new THREE.Matrix4();

  const stamp = (wx: number, wz: number, ux: number, uz: number): boolean => {
    // Travel direction (ux, 0, uz); right vector = forward x up = (-uz, 0, ux).
    const rx = -uz;
    const rz = ux;
    const x = wx + rx * nextSide * LATERAL_OFFSET;
    const z = wz + rz * nextSide * LATERAL_OFFSET;
    if (!layout.isSnow(x, z)) return false;
    nextSide = -nextSide;

    const groundY = layout.heightAt(x, z);
    const y = groundY + GROUND_LIFT;

    // Align sole normal with terrain slope and toe (-Z) with travel direction (ux, uz).
    const eps = 0.25;
    const dhx = (layout.heightAt(x + eps, z) - layout.heightAt(x - eps, z)) / (2 * eps);
    const dhz = (layout.heightAt(x, z + eps) - layout.heightAt(x, z - eps)) / (2 * eps);
    normal.set(-dhx, 1, -dhz).normalize();
    // Geometry toe is -Z, so local +Z points backward (-ux, -uz), projected onto the slope plane.
    forward.set(-ux, 0, -uz);
    forward.addScaledVector(normal, -forward.dot(normal)).normalize();
    if (forward.lengthSq() < 1e-6) forward.set(0, 0, 1);
    right.crossVectors(normal, forward).normalize();
    rotMat.makeBasis(right, normal, forward);
    instMat.copy(rotMat).setPosition(x, y, z);

    let slot: number;
    if (len < cap) {
      slot = (head + len) % cap;
      len++;
    } else {
      slot = head;
      head = (head + 1) % cap;
    }
    pxArr[slot] = x;
    pyArr[slot] = y;
    pzArr[slot] = z;
    ageArr[slot] = 0;

    mesh.setMatrixAt(slot, instMat);
    mesh.setColorAt(slot, freshCol);
    return true;
  };

  /** Accumulates horizontal travel from the last feet position and stamps a print every footprintSpacing metres
   *  while grounded on snow. Returns whether any print was stamped. */
  const walk = (fx: number, fz: number, fy: number, dt: number): boolean => {
    let stamped = false;
    const dx = fx - lastX;
    const dz = fz - lastZ;
    const step = Math.hypot(dx, dz);
    const maxContinuousStep = Math.max(3.5, PLAYER.runSpeed * Math.max(dt, 0.05) * 3);
    const grounded = Math.abs(fy - layout.heightAt(fx, fz)) < GROUNDED_EPS;
    const onSnow = grounded && layout.isSnow(fx, fz);

    if (!onSnow || step > maxContinuousStep) {
      lastX = fx;
      lastZ = fz;
      distAcc = 0;
    } else if (step > 1e-6) {
      const ux = dx / step;
      const uz = dz / step;
      let remaining = step;
      let curX = lastX;
      let curZ = lastZ;
      const spacing = SNOWPEAK.footprintSpacing;

      while (distAcc + remaining >= spacing) {
        const need = spacing - distAcc;
        curX += ux * need;
        curZ += uz * need;
        remaining -= need;
        distAcc = 0;
        if (layout.isSnow(curX, curZ) && stamp(curX, curZ, ux, uz)) stamped = true;
      }
      distAcc += remaining;
      lastX = fx;
      lastZ = fz;
    }
    return stamped;
  };

  return {
    mesh,
    update(dt: number, feet: THREE.Vector3, away = false) {
      let matrixDirty = false;
      let colorDirty = false;

      // 1. Age existing prints and fade their tint toward SNOW_COLOR; expire any past footprintLife.
      if (len > 0 && dt > 0) {
        const life = SNOWPEAK.footprintLife;
        let expired = 0;
        for (let k = 0; k < len; k++) {
          const slot = (head + k) % cap;
          ageArr[slot] += dt;
          if (ageArr[slot] >= life) {
            mesh.setMatrixAt(slot, zeroMat);
            matrixDirty = true;
            expired++;
          } else {
            const t = ageArr[slot] / life;
            tmpCol.copy(freshCol).lerp(snowCol, t);
            mesh.setColorAt(slot, tmpCol);
            colorDirty = true;
          }
        }
        // Prints are stamped in monotonic time order, so expired ones sit at the head of the ring.
        if (expired > 0) {
          head = (head + expired) % cap;
          len -= expired;
        }
      }

      // 2. Check grounded & snow state, and accumulate horizontal travel.
      const fx = feet.x;
      const fz = feet.z;
      if (away) {
        // Start afresh when the player arrives: no print for the jump from the mapped feet to the real ones.
        hasLast = false;
        distAcc = 0;
      } else if (!hasLast) {
        hasLast = true;
        lastX = fx;
        lastZ = fz;
      } else if (walk(fx, fz, feet.y, dt)) {
        matrixDirty = true;
        colorDirty = true;
      }
      if (matrixDirty) mesh.instanceMatrix.needsUpdate = true;
      if (colorDirty && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    },
    count(): number {
      return len;
    },
    printAt(i: number, out: THREE.Vector3): THREE.Vector3 {
      if (i < 0 || i >= len) return out.set(0, 0, 0);
      const slot = (head + i) % cap;
      return out.set(pxArr[slot], pyArr[slot], pzArr[slot]);
    },
    dispose() {
      mesh.dispose();
      geo.dispose();
      mat.dispose();
    },
  };
}
