import * as THREE from 'three';
import { PORTAL } from '../config';
import type { Interactable } from '../interact/Interactable';
import { Toggle } from '../interact/behaviours';
import { DoorShut, inDoorClearance } from '../interact/doorShut';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { disposeObject3D } from '../render/dispose';
import { PieceCollector } from '../render/meshUtil';
import type { Portal, PortalLink } from './Portal';
import { createPortalSurface } from './surface';

export interface PortalDoorOptions {
  id: string;
  anchor: { position: [number, number, number]; rotY: number };
  physics: PhysicsWorld;
  /** Where it leads; null = leads nowhere (then the door has no prompt, no highlight and will not open). */
  target(): PortalLink | null;
  /** True when the far scene is ready (the door opens only then). */
  ready(): boolean;
  preparingPrompt: string;
  leafColor: number;
  frameColor: number;
  /**
   * Show the leaf only while the door is shut. For the side of a linked pair whose leaf should never be seen open:
   * the hall's magic door, so that opening it you see a single leaf, the far world's, swinging away from you.
   */
  hideLeafWhenOpen?: boolean;
}

/** Leaf centre plane, just in front of the threshold (z = 0) so both twins' shut leaves sit where the other's would. */
const LEAF_Z = -0.1;

const MAX_SWING_RAD = THREE.MathUtils.degToRad(95);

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
  private readonly leafMesh: THREE.Mesh;
  private readonly shut: DoorShut;

  private toggle = new Toggle(PORTAL.openTime, false);
  private mirrored: number | null = null;
  private readonly lastPlayer = new THREE.Vector3();
  private hasPlayer = false;
  private disposed = false;

  constructor(opts: PortalDoorOptions) {
    this.opts = opts;
    this.id = opts.id;

    const W = PORTAL.doorWidth;
    const H = PORTAL.doorHeight;
    const D = PORTAL.wallDepth;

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

    // 2. Hinged door leaf at the threshold (hinge on +X edge, swings toward -Z into the scene)
    this.leafPivot = new THREE.Group();
    this.leafPivot.name = 'portal-door-leaf-pivot';
    this.leafPivot.position.set(W / 2, 0, LEAF_Z);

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
    this.leafMesh = leaf;
    this.anchor.add(this.leafPivot);

    // 3. Portal surface box (behind threshold: z in [0, surfaceDepth])
    this.surface = createPortalSurface(W, H, PORTAL.surfaceDepth);
    this.anchor.add(this.surface);

    // 4. Kinematic shut collider (blocks doorway when fully closed; parked at y = -1000 otherwise)
    const closedLocal = new THREE.Vector3(0, H / 2, -D * 0.5).applyAxisAngle(new THREE.Vector3(0, 1, 0), opts.anchor.rotY);
    const [ax, ay, az] = opts.anchor.position;
    this.shut = new DoorShut(opts.physics, { x: ax + closedLocal.x, y: ay + closedLocal.y, z: az + closedLocal.z },
      opts.anchor.rotY, { x: W / 2, y: H / 2, z: 0.08 });

    // 5. Interactable: the whole doorway (frame, leaf, opening), so a hidden or swung-away leaf is never the target
    this.interactable = {
      object: this.anchor,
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
      // Closing on the player: swing back open (a mirrored door follows its twin, and sync keeps its box parked).
      this.shut.bounce(this.toggle, this.tooCloseToClose());
    }
    this.applyVisualAndCollider();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.shut.dispose();
    disposeObject3D(this.group);
  }

  private isDoorOpenState(): boolean {
    return this.mirrored !== null ? this.mirrored > 0 : this.toggle.open;
  }

  private tooCloseToClose(): boolean {
    return inDoorClearance(this.hasPlayer ? this.lastPlayer : null, this.anchor.position, PORTAL.doorHeight);
  }

  private getPrompt(): string | null {
    if (this.isDoorOpenState()) {
      return this.tooCloseToClose() ? null : '关上门';
    }
    if (this.opts.target() === null) return null;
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
    if (this.opts.hideLeafWhenOpen) {
      const show = o <= 0;
      this.leafPivot.visible = show;
      // Raycasts ignore visibility: a hidden leaf must not be picked either.
      this.leafMesh.traverse((m) => {
        if (m instanceof THREE.Mesh) m.raycast = show ? THREE.Mesh.prototype.raycast : () => {};
      });
    }
    if (!this.disposed) this.shut.sync(o <= 0, this.tooCloseToClose());
  }
}
