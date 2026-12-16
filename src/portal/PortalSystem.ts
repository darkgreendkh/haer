import * as THREE from 'three';
import { PORTAL } from '../config';
import type { FrameContext, GameScene, SpawnPoint } from '../core/GameScene';
import type { Portal } from './Portal';
import { crossedThreshold, mapSpawn, obliqueProjection, portalMatrix } from './portalMath';
import { setPortalTexture } from './surface';

export interface PortalRenderer {
  setRenderTarget(t: THREE.WebGLRenderTarget | null): void;
  getRenderTarget(): THREE.WebGLRenderTarget | null;
  render(scene: THREE.Scene, camera: THREE.Camera): void;
}

export interface Crossing {
  sceneId: string;
  portalId: string;
  at: SpawnPoint;
}

type Resident = (id: string) => GameScene | null;

const TMP_MAT = new THREE.Matrix4();
const TMP_VP = new THREE.Matrix4();
const TMP_FRUSTUM = new THREE.Frustum();
const TMP_SPHERE = new THREE.Sphere();
const TMP_CAM_POS = new THREE.Vector3();
const TMP_ANCHOR_POS = new THREE.Vector3();
const TMP_FAR_POS = new THREE.Vector3();
const TMP_FAR_NORMAL = new THREE.Vector3();
const TMP_PLANE = new THREE.Plane();
const TMP_REMOTE_FEET = new THREE.Vector3();
/** Targets kept after their portal leaves the current scene, so stepping back over a threshold reuses them. */
const MAX_SPARE_TARGETS = 2;

export class PortalSystem {
  private readonly targets = new Map<Portal, THREE.WebGLRenderTarget>();
  private readonly spareTargets: THREE.WebGLRenderTarget[] = [];
  private readonly remoteUpdated = new Set<GameScene>();
  private readonly drawSize = new THREE.Vector2(1, 1);
  private rtWidth = 1;
  private rtHeight = 1;

  private readonly virtualCamera = new THREE.PerspectiveCamera();
  private readonly remoteCamera = new THREE.PerspectiveCamera();
  private readonly remoteFrame: FrameContext;

  private lastFeet: THREE.Vector3 | null = null;
  private lastSceneId: string | null = null;
  private skipSceneReset = false;

  constructor(private readonly renderer: PortalRenderer) {
    this.virtualCamera.matrixAutoUpdate = false;
    this.remoteCamera.matrixAutoUpdate = false;
    this.remoteFrame = {
      dt: 0,
      elapsed: 0,
      player: TMP_REMOTE_FEET,
      camera: this.remoteCamera,
      remote: true,
    };
  }

  /** Render targets are sized to drawing-buffer size × rtScale (defaults to PORTAL.rtScale). */
  setSize(width: number, height: number, pixelRatio: number, rtScale = PORTAL.rtScale): void {
    const bw = Math.max(1, Math.round(width * pixelRatio));
    const bh = Math.max(1, Math.round(height * pixelRatio));
    this.drawSize.set(bw, bh);
    this.rtWidth = Math.max(1, Math.round(bw * rtScale));
    this.rtHeight = Math.max(1, Math.round(bh * rtScale));
    for (const rt of this.targets.values()) rt.setSize(this.rtWidth, this.rtHeight);
    for (const rt of this.spareTargets) rt.setSize(this.rtWidth, this.rtHeight);
  }

  /** After physics.step. Returns the crossing to perform if the player walked through an active doorway since the last call. */
  checkCrossing(current: GameScene, feet: THREE.Vector3, yaw: number, resident: Resident): Crossing | null {
    if (!this.lastFeet || (this.lastSceneId !== current.id && !this.skipSceneReset)) {
      this.lastSceneId = current.id;
      this.lastFeet = feet.clone();
      this.skipSceneReset = false;
      return null;
    }
    this.lastSceneId = current.id;
    this.skipSceneReset = false;

    const portals = current.portals;
    if (portals) {
      for (const portal of portals) {
        const linked = this.resolveLink(portal, resident);
        if (!linked) continue;
        if (crossedThreshold(this.lastFeet, feet, portal.anchor, PORTAL.doorWidth, PORTAL.doorHeight)) {
          const at = mapSpawn(feet, yaw, portal.anchor, linked.farPortal.anchor);
          this.lastFeet.copy(feet);
          return { sceneId: linked.farScene.id, portalId: linked.farPortal.id, at };
        }
      }
    }

    this.lastFeet.copy(feet);
    return null;
  }

  /** Call after a successful swap or scene enter so the next check starts from the mapped position. */
  resetCrossing(feet: THREE.Vector3): void {
    if (!this.lastFeet) this.lastFeet = feet.clone();
    else this.lastFeet.copy(feet);
    this.skipSceneReset = true;
  }

  /** Mirrors far doors and updates each scene seen through an active doorway with a remote frame (mapped feet and camera). */
  updateRemote(current: GameScene, frame: FrameContext, resident: Resident): void {
    const portals = current.portals;
    if (!portals || portals.length === 0) return;

    const updated = this.remoteUpdated;
    updated.clear();
    if (frame.camera.matrixAutoUpdate) frame.camera.updateMatrixWorld();

    for (const portal of portals) {
      if (portal.openness <= 0) {
        // The far door follows this one; on the frame this one finishes closing, snap the far one shut
        // too, or it would stay at the last gap it was mirrored to (and keep its shut collider parked).
        const far = this.farPortal(portal, resident);
        if (far && far.portal.openness > 0) far.portal.mirror(0);
        continue;
      }
      const linked = this.resolveLink(portal, resident);
      if (!linked) continue;
      linked.farPortal.mirror(portal.openness);
      if (updated.has(linked.farScene)) continue;
      updated.add(linked.farScene);

      portalMatrix(portal.anchor, linked.farPortal.anchor, TMP_MAT);
      TMP_REMOTE_FEET.copy(frame.player).applyMatrix4(TMP_MAT);

      this.syncCameraParams(frame.camera, this.remoteCamera);
      this.remoteCamera.matrixWorld.multiplyMatrices(TMP_MAT, frame.camera.matrixWorld);
      this.remoteCamera.matrixWorld.decompose(
        this.remoteCamera.position,
        this.remoteCamera.quaternion,
        this.remoteCamera.scale,
      );
      this.remoteCamera.matrixWorldInverse.copy(this.remoteCamera.matrixWorld).invert();

      this.remoteFrame.dt = frame.dt;
      this.remoteFrame.elapsed = frame.elapsed;
      linked.farScene.update(this.remoteFrame);
    }
  }

  /** Renders every active, visible portal of `current` into its target. Call right before postfx.render(). */
  render(current: GameScene, camera: THREE.PerspectiveCamera, resident: Resident): void {
    const portals = current.portals;
    // Free targets belonging to portals no longer in the current scene.
    if (this.targets.size > 0) {
      const activeSet = portals && portals.length > 0 ? new Set(portals) : null;
      for (const [portal, rt] of this.targets) {
        if (!activeSet || !activeSet.has(portal)) {
          this.targets.delete(portal);
          if (this.spareTargets.length < MAX_SPARE_TARGETS) this.spareTargets.push(rt);
          else rt.dispose();
        }
      }
    }
    if (!portals || portals.length === 0) return;

    if (camera.matrixAutoUpdate) camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    TMP_VP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    TMP_FRUSTUM.setFromProjectionMatrix(TMP_VP);
    camera.getWorldPosition(TMP_CAM_POS);

    const prevTarget = this.renderer.getRenderTarget();

    for (const portal of portals) {
      const linked = this.resolveLink(portal, resident);
      if (!linked) {
        portal.surface.visible = false;
        continue;
      }

      portal.anchor.updateWorldMatrix(true, false);
      portal.surface.updateWorldMatrix(true, false);

      portal.anchor.getWorldPosition(TMP_ANCHOR_POS);
      if (TMP_CAM_POS.distanceTo(TMP_ANCHOR_POS) > PORTAL.maxRenderDistance) {
        portal.surface.visible = false;
        continue;
      }

      if (!portal.surface.geometry.boundingSphere) {
        portal.surface.geometry.computeBoundingSphere();
      }
      TMP_SPHERE.copy(portal.surface.geometry.boundingSphere!).applyMatrix4(portal.surface.matrixWorld);
      if (!TMP_FRUSTUM.intersectsSphere(TMP_SPHERE)) {
        portal.surface.visible = false;
        continue;
      }

      let rt = this.targets.get(portal);
      if (!rt) {
        rt = this.spareTargets.pop() ?? new THREE.WebGLRenderTarget(this.rtWidth, this.rtHeight, {
          type: THREE.HalfFloatType,
          samples: PORTAL.rtSamples,
        });
        this.targets.set(portal, rt);
      }

      this.syncCameraParams(camera, this.virtualCamera);
      portalMatrix(portal.anchor, linked.farPortal.anchor, TMP_MAT);
      this.virtualCamera.matrixWorld.multiplyMatrices(TMP_MAT, camera.matrixWorld);
      this.virtualCamera.matrixWorld.decompose(
        this.virtualCamera.position,
        this.virtualCamera.quaternion,
        this.virtualCamera.scale,
      );
      this.virtualCamera.matrixWorldInverse.copy(this.virtualCamera.matrixWorld).invert();

      // Far threshold plane: local -Z points into the far scene (the visible side).
      linked.farPortal.anchor.getWorldPosition(TMP_FAR_POS);
      TMP_FAR_NORMAL.set(0, 0, -1).transformDirection(linked.farPortal.anchor.matrixWorld).normalize();
      TMP_PLANE.setFromNormalAndCoplanarPoint(TMP_FAR_NORMAL, TMP_FAR_POS);
      obliqueProjection(this.virtualCamera, TMP_PLANE);

      // Hide far doorway surface so portals never recurse.
      const farWasVisible = linked.farPortal.surface.visible;
      linked.farPortal.surface.visible = false;
      try {
        this.renderer.setRenderTarget(rt);
        this.renderer.render(linked.farScene.scene, this.virtualCamera);
      } finally {
        linked.farPortal.surface.visible = farWasVisible;
        this.renderer.setRenderTarget(prevTarget);
      }

      setPortalTexture(portal.surface, rt.texture, this.drawSize);
      portal.surface.visible = true;
    }
  }

  dispose(): void {
    for (const rt of this.targets.values()) rt.dispose();
    for (const rt of this.spareTargets) rt.dispose();
    this.targets.clear();
    this.spareTargets.length = 0;
  }

  private resolveLink(portal: Portal, resident: Resident): { farScene: GameScene; farPortal: Portal } | null {
    if (portal.openness <= 0) return null;
    const far = this.farPortal(portal, resident);
    return far ? { farScene: far.scene, farPortal: far.portal } : null;
  }

  /** The resident door `portal` links to, whether or not `portal` is open. */
  private farPortal(portal: Portal, resident: Resident): { scene: GameScene; portal: Portal } | null {
    const link = portal.link();
    if (!link) return null;
    const scene = resident(link.sceneId);
    if (!scene) return null;
    const far = scene.portals?.find((p) => p.id === link.portalId);
    return far ? { scene, portal: far } : null;
  }

  private syncCameraParams(src: THREE.PerspectiveCamera, dst: THREE.PerspectiveCamera): void {
    dst.fov = src.fov;
    dst.aspect = src.aspect;
    dst.near = src.near;
    dst.far = src.far;
    dst.updateProjectionMatrix();
  }
}
