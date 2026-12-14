import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { PORTAL } from '../config';
import type { Interactable } from '../interact/Interactable';
import { Toggle } from '../interact/behaviours';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { disposeObject3D } from '../render/dispose';
import { PieceCollector } from '../render/meshUtil';
import type { Portal, PortalLink } from './Portal';
import { createPortalSurface } from './surface';

export interface PortalDoorOptions {
  id: string;
  anchor: { position: [number, number, number]; rotY: number };
  physics: PhysicsWorld;
  /** Where it leads; null = leads nowhere (then the prompt is `unavailablePrompt`). */
  target(): PortalLink | null;
  /** True when the far scene is ready (the door opens only then). */
  ready(): boolean;
  preparingPrompt: string;
  unavailablePrompt: string;
  leafColor: number;
  frameColor: number;
}

const MAX_SWING_RAD = THREE.MathUtils.degToRad(95);
const SHUT_OFFSCREEN_Y = -1000;

function darken(hex: number, factor = 0.52): number {
  return new THREE.Color(hex).multiplyScalar(factor).getHex();
}

export class PortalDoor implements Portal {
  readonly id: string;
  readonly anchor: THREE.Group;
  readonly group: THREE.Group;
  readonly surface: THREE.Mesh;
  readonly interactable: Interactable;

  private readonly opts: PortalDoorOptions;
  private readonly leafPivot: THREE.Group;
  private readonly shutBody: RAPIER.RigidBody;
  private readonly vestibuleBody: RAPIER.RigidBody;
  private readonly closedPos: { x: number; y: number; z: number };
  private readonly openPos: { x: number; y: number; z: number };

  private toggle = new Toggle(PORTAL.openTime, false);
  private mirrored: number | null = null;
  private shutColliderActive = true;
  private readonly lastPlayer = new THREE.Vector3();
  private hasPlayer = false;
  private disposed = false;

  constructor(opts: PortalDoorOptions) {
    this.opts = opts;
    this.id = opts.id;

    const W = PORTAL.doorWidth;
    const H = PORTAL.doorHeight;
    const D = PORTAL.wallDepth;
    const V = PORTAL.vestibuleDepth;

    this.anchor = new THREE.Group();
    this.anchor.name = `portal-door-${opts.id}`;
    this.anchor.position.set(...opts.anchor.position);
    this.anchor.rotation.y = opts.anchor.rotY;
    this.group = this.anchor;

    // 1. Door frame lining the wall reveal (strictly in front of threshold z = 0)
    const frameW = 0.12;
    const frameD = D - 0.006;
    const frameZ = -D * 0.5 - 0.002;
    const frame = new PieceCollector()
      .box(frameW, H + frameW, frameD, opts.frameColor, -W / 2 - frameW / 2, (H + frameW) / 2, frameZ)
      .box(frameW, H + frameW, frameD, opts.frameColor, W / 2 + frameW / 2, (H + frameW) / 2, frameZ)
      .box(W + frameW * 2, frameW, frameD, opts.frameColor, 0, H + frameW / 2, frameZ)
      .box(W, 0.025, frameD, opts.frameColor, 0, 0.0125, frameZ)
      .build('portal-door-frame', darken(opts.frameColor));
    this.anchor.add(frame);

    // 2. Hinged door leaf (hinge on +X edge, swings toward -Z into the scene)
    this.leafPivot = new THREE.Group();
    this.leafPivot.name = 'portal-door-leaf-pivot';
    this.leafPivot.position.set(W / 2, 0, -D + 0.06);

    const leafW = W - 0.02;
    const leafH = H - 0.02;
    const leafT = 0.09;
    const leafDark = darken(opts.leafColor, 0.78);
    const leaf = new PieceCollector()
      .box(leafW, leafH, leafT, opts.leafColor, -W / 2, leafH / 2 + 0.01, 0)
      // Raised wood stiles / rails
      .box(leafW - 0.24, 0.84, leafT + 0.02, leafDark, -W / 2, 0.68, 0)
      .box(leafW - 0.24, 0.84, leafT + 0.02, leafDark, -W / 2, 1.72, 0)
      // Brass door knobs on both sides
      .sphere(0.055, opts.frameColor, -W + 0.18, 1.08, -leafT / 2 - 0.05, 8)
      .sphere(0.055, opts.frameColor, -W + 0.18, 1.08, leafT / 2 + 0.05, 8)
      .build('portal-door-leaf', darken(opts.leafColor));
    this.leafPivot.add(leaf);
    this.anchor.add(this.leafPivot);

    // 3. Portal surface box (behind threshold: z in [0, surfaceDepth])
    this.surface = createPortalSurface(W, H, PORTAL.surfaceDepth);
    this.anchor.add(this.surface);

    // 4. Kinematic shut collider (blocks doorway when fully closed; parked at y = -1000 otherwise)
    const rotQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), opts.anchor.rotY);
    const q = { x: rotQ.x, y: rotQ.y, z: rotQ.z, w: rotQ.w };
    const closedLocal = new THREE.Vector3(0, H / 2, -D * 0.5).applyQuaternion(rotQ);
    this.closedPos = {
      x: opts.anchor.position[0] + closedLocal.x,
      y: opts.anchor.position[1] + closedLocal.y,
      z: opts.anchor.position[2] + closedLocal.z,
    };
    this.openPos = { x: this.closedPos.x, y: SHUT_OFFSCREEN_Y, z: this.closedPos.z };
    this.shutBody = opts.physics.addKinematicBody(this.closedPos, q);
    opts.physics.addBoxTo(this.shutBody, { x: 0, y: 0, z: 0 }, { x: W / 2, y: H / 2, z: 0.08 });

    // 5. Vestibule colliders behind the threshold (floor, sides, back wall) so stepping across never clips or falls
    this.vestibuleBody = opts.physics.addKinematicBody(
      { x: opts.anchor.position[0], y: opts.anchor.position[1], z: opts.anchor.position[2] },
      q,
    );
    const sideT = 0.2;
    const floorT = 0.3;
    // Floor
    opts.physics.addBoxTo(
      this.vestibuleBody,
      { x: 0, y: -floorT / 2, z: V / 2 },
      { x: W / 2 + sideT, y: floorT / 2, z: V / 2 + 0.1 },
    );
    // Left and right vestibule side walls
    opts.physics.addBoxTo(
      this.vestibuleBody,
      { x: -W / 2 - sideT / 2, y: H / 2, z: V / 2 },
      { x: sideT / 2, y: H / 2, z: V / 2 },
    );
    opts.physics.addBoxTo(
      this.vestibuleBody,
      { x: W / 2 + sideT / 2, y: H / 2, z: V / 2 },
      { x: sideT / 2, y: H / 2, z: V / 2 },
    );
    // Back stop wall at z = V
    opts.physics.addBoxTo(
      this.vestibuleBody,
      { x: 0, y: H / 2, z: V + sideT / 2 },
      { x: W / 2 + sideT, y: H / 2, z: sideT / 2 },
    );

    // 6. Interactable (aim at the door leaf)
    this.interactable = {
      object: this.leafPivot,
      prompt: () => this.getPrompt(),
      interact: () => this.onInteract(),
    };
  }

  get openness(): number {
    return this.mirrored !== null ? this.mirrored : this.toggle.t;
  }

  /** True while the door is open or in motion away from shut. */
  get isOpen(): boolean {
    return this.openness > 0 || (this.mirrored === null && this.toggle.open);
  }

  link(): PortalLink | null {
    return this.opts.target();
  }

  mirror(openness: number): void {
    this.mirrored = Math.max(0, Math.min(1, openness));
    this.applyVisualAndCollider();
  }

  update(dt: number, player: THREE.Vector3): void {
    this.lastPlayer.copy(player);
    this.hasPlayer = true;
    if (this.mirrored === null) {
      this.toggle.update(dt);
    }
    this.applyVisualAndCollider();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (!this.opts.physics.disposed) {
      this.opts.physics.removeBody(this.shutBody);
      this.opts.physics.removeBody(this.vestibuleBody);
    }
    disposeObject3D(this.group);
  }

  private isDoorOpenState(): boolean {
    return this.mirrored !== null ? this.mirrored > 0 : this.toggle.open;
  }

  private tooCloseToClose(): boolean {
    if (!this.hasPlayer) return false;
    const dx = this.lastPlayer.x - this.anchor.position.x;
    const dz = this.lastPlayer.z - this.anchor.position.z;
    const dy = this.lastPlayer.y - this.anchor.position.y;
    return Math.hypot(dx, dz) < PORTAL.closeClearance && dy >= -0.5 && dy <= PORTAL.doorHeight;
  }

  private getPrompt(): string | null {
    if (this.isDoorOpenState()) {
      return this.tooCloseToClose() ? null : '关上门';
    }
    if (this.opts.target() === null) return this.opts.unavailablePrompt;
    if (!this.opts.ready()) return this.opts.preparingPrompt;
    return '推开门';
  }

  private onInteract(): void {
    if (this.isDoorOpenState()) {
      if (this.tooCloseToClose()) return;
      if (this.mirrored !== null) {
        const cur = this.mirrored;
        const t = new Toggle(PORTAL.openTime, false);
        t.toggle();
        t.update(cur * PORTAL.openTime);
        t.toggle();
        this.toggle = t;
        this.mirrored = null;
      } else {
        this.toggle.toggle();
      }
      this.applyVisualAndCollider();
      return;
    }
    if (this.opts.target() === null || !this.opts.ready()) return;
    if (this.mirrored !== null) {
      const t = new Toggle(PORTAL.openTime, false);
      t.toggle();
      this.toggle = t;
      this.mirrored = null;
    } else {
      this.toggle.toggle();
    }
    this.applyVisualAndCollider();
  }

  private applyVisualAndCollider(): void {
    const o = this.openness;
    this.leafPivot.rotation.y = -o * MAX_SWING_RAD;
    const shouldBlock = o <= 0;
    if (shouldBlock !== this.shutColliderActive && !this.disposed && !this.opts.physics.disposed) {
      this.shutColliderActive = shouldBlock;
      const pos = shouldBlock ? this.closedPos : this.openPos;
      this.shutBody.setTranslation(pos, true);
      this.shutBody.setNextKinematicTranslation(pos);
    }
  }
}
