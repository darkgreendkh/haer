import * as THREE from 'three';
import type { Ambience } from '../../audio/AmbienceDirector';
import type { SoundKit } from '../../audio/kit';
import type { Surface } from '../../audio/sfxLibrary';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { INTERIOR, RENDER } from '../../config';
import type { FrameContext, GameScene, SceneContext, SpawnPoint, StillPose } from '../../core/GameScene';
import type { Interactable } from '../../interact/Interactable';
import { Toggle } from '../../interact/behaviours';
import { PhysicsWorld } from '../../physics/PhysicsWorld';
import type { PlayerController } from '../../player/PlayerController';
import type { Portal } from '../../portal/Portal';
import { disposeObject3D } from '../../render/dispose';
import { addOutline } from '../../render/outline';
import { createPaintedMaterial } from '../../render/painted';
import { precompile } from '../../render/precompile';
import type { RoomBuild } from '../RoomBuild';
import { HORIZON_COLOR } from '../grassland/sky';
import { KeptLightsGroup } from '../world/keptLights';
import { createBackdrop } from './backdrop';
import { createBedroom } from './bedroom';
import { CLOCK_POS, FIREPLACE_POS, createHall } from './hall';
import { INTERIOR_PALETTE, createLayout, type Layout, type RoomId, type ShellBox, type ShellGroup } from './layout';
import { createMagicDoor } from './magicDoor';
import { createInteriorAmbience } from './sound';
import { WORLD_DIAL, magicDoorState } from './magicDoorState';
import { createStudy } from './study';
import { createTerrace } from './terrace';

const OUTLINE_BASE: Record<ShellGroup, number> = {
  hall: 0x5c4330,
  study: 0x544232,
  bedroom: 0x644c38,
  terrace: 0x524034,
  exterior: 0x3f434c,
};

function buildShellGeometry(boxes: ShellBox[]): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const quat = new THREE.Quaternion();
  const mat4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const scale = new THREE.Vector3(1, 1, 1);
  const color = new THREE.Color();

  for (const b of boxes) {
    const raw = new THREE.BoxGeometry(b.size[0], b.size[1], b.size[2]);
    raw.deleteAttribute('uv');
    const g = raw.toNonIndexed();
    raw.dispose();

    euler.set(b.tiltX ?? 0, b.rotY ?? 0, 0, 'YXZ');
    quat.setFromEuler(euler);
    pos.set(b.center[0], b.center[1], b.center[2]);
    mat4.compose(pos, quat, scale);
    g.applyMatrix4(mat4);

    color.setHex(b.color);
    const count = g.getAttribute('position').count;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) color.toArray(arr, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    parts.push(g);
  }

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('Failed to merge interior shell geometry');
  return merged;
}

export class InteriorScene implements GameScene {
  readonly id = 'interior';
  readonly scene = new THREE.Scene();

  private _physics?: PhysicsWorld;
  private _layout?: Layout;
  private backdrop?: ReturnType<typeof createBackdrop>;
  private keptLights?: KeptLightsGroup;
  private readonly _interactables: Interactable[] = [];
  private readonly _portals: Portal[] = [];
  private readonly updaters: Array<(frame: FrameContext) => void> = [];
  private readonly disposers: Array<() => void> = [];
  private fireLevel: () => number = () => 1;

  get physics(): PhysicsWorld {
    if (!this._physics) throw new Error('InteriorScene.physics read before load()');
    return this._physics;
  }

  get interactables(): readonly Interactable[] {
    return this._interactables;
  }

  get portals(): readonly Portal[] {
    return this._portals;
  }

  /** Rooms add their interactables through this during load. */
  addInteractable(item: Interactable): void {
    this._interactables.push(item);
  }

  async load(ctx: SceneContext, _spawnId?: string): Promise<void> {
    const layout = createLayout();
    this._layout = layout;

    this.scene.background = HORIZON_COLOR.clone();
    // Distant haze blends the outer mountain rings without clouding the cosy rooms inside.
    this.scene.fog = new THREE.Fog(HORIZON_COLOR, 65, 420);

    // Warm, dim hemisphere fill so fireplace & lamps feel cosy.
    this.scene.add(new THREE.HemisphereLight(0xffe7c8, 0x6b4f3a, 0.75));

    // Single shadow-casting directional light: afternoon sun slanting in through the windows.
    const sun = new THREE.DirectionalLight(0xffdfb0, 2.3);
    sun.position.set(16, 14, 18);
    sun.target.position.set(0, 3.5, 0);
    sun.castShadow = true;
    sun.shadow.intensity = 0.55;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    sun.shadow.mapSize.set(RENDER.shadowMapSize, RENDER.shadowMapSize);
    Object.assign(sun.shadow.camera, {
      left: -13,
      right: 13,
      top: 15,
      bottom: -9,
      near: 2,
      far: 55,
    });
    sun.shadow.camera.updateProjectionMatrix();
    this.scene.add(sun, sun.target);

    // Painted exterior vista (glides slowly like a train when sitting on the terrace, W6)
    this.backdrop = createBackdrop();
    this.scene.add(this.backdrop.group);

    // H3: small glowing lights left by the player in the hall
    this.keptLights = new KeptLightsGroup('interior');
    this.scene.add(this.keptLights.group);

    // Group static shell pieces by room and merge each group into one vertex-coloured mesh + outline
    const grouped = new Map<ShellGroup, ShellBox[]>();
    for (const box of layout.shell) {
      const key: ShellGroup = box.group ?? 'hall';
      let list = grouped.get(key);
      if (!list) {
        list = [];
        grouped.set(key, list);
      }
      list.push(box);
    }
    for (const [groupKey, boxes] of grouped) {
      const geo = buildShellGeometry(boxes);
      const mat = createPaintedMaterial({ vertexColors: true });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = `shell-${groupKey}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      addOutline(mesh, new THREE.Color(OUTLINE_BASE[groupKey]));
      this.scene.add(mesh);
    }
    await ctx.yieldFrame();

    // Rapier static colliders for floors, walls, stair ramps, window blockers, terrace guards
    const physics = new PhysicsWorld();
    this._physics = physics;
    for (const c of layout.colliders) {
      physics.addBox(
        { x: c.center[0], y: c.center[1], z: c.center[2] },
        { x: c.size[0] / 2, y: c.size[1] / 2, z: c.size[2] / 2 },
        c.rotY ?? 0,
        c.tiltX ?? 0,
      );
    }

    // Inside front door & magic portal door
    this.setupFrontDoor(layout, ctx);
    const magic = createMagicDoor(layout, ctx, physics);
    this.scene.add(magic.door.group);
    this.addInteractable(magic.door.interactable);
    this._portals.push(magic.door);
    this.updaters.push((frame) => magic.update(frame.dt, frame.player));
    this.disposers.push(() => magic.dispose());
    await ctx.yieldFrame();

    // Room furnishings, lights, colliders, and interactables (yield between rooms)
    const hall = createHall(layout, {
      isOpen: () => magic.door.isOpen,
      worldReady: () => {
        const id = WORLD_DIAL[magicDoorState.dial].id;
        return !ctx.has(id) || ctx.isReady(id);
      },
      sit: ctx.sit,
      isSitting: ctx.isSitting,
    });
    this.fireLevel = hall.fireLevel;
    this.mountRoom(hall, physics);
    await ctx.yieldFrame();
    this.mountRoom(createStudy(layout), physics);
    await ctx.yieldFrame();
    this.mountRoom(createBedroom(layout), physics);
    await ctx.yieldFrame();
    this.mountRoom(createTerrace(layout, { sit: ctx.sit, isSitting: ctx.isSitting }), physics);
    await ctx.yieldFrame();

    await precompile(ctx.renderer, this.scene, ctx.camera, ctx.renderTarget);
  }

  private mountRoom(room: RoomBuild, physics: PhysicsWorld): void {
    this.scene.add(room.group);
    for (const light of room.lights) this.scene.add(light);
    for (const item of room.interactables) this.addInteractable(item);
    if (room.colliders) {
      for (const c of room.colliders) {
        physics.addBox(
          { x: c.center[0], y: c.center[1], z: c.center[2] },
          { x: c.size[0] / 2, y: c.size[1] / 2, z: c.size[2] / 2 },
          c.rotY ?? 0,
          c.tiltX ?? 0,
        );
      }
    }
    this.updaters.push((frame) => room.update(frame.dt, frame.elapsed, frame));
    this.disposers.push(() => room.dispose());
  }

  private setupFrontDoor(layout: Layout, ctx: SceneContext): void {
    const doorW = 1.44;
    const doorH = 2.46;
    const doorT = 0.12;
    const [dx, dy, dz] = layout.frontDoor.position;

    const hinge = new THREE.Group();
    hinge.name = 'inside-front-door';
    hinge.position.set(dx - doorW / 2, dy, dz - 0.02);

    const leafMat = createPaintedMaterial({ color: INTERIOR_PALETTE.trimWood });
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(doorW, doorH, doorT), leafMat);
    leaf.position.set(doorW / 2, doorH / 2, 0);
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    addOutline(leaf, new THREE.Color(0x3f2718));
    hinge.add(leaf);

    const handleMat = createPaintedMaterial({ color: 0xd4a44c });
    const handle = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), handleMat);
    handle.position.set(doorW - 0.2, 1.08, -doorT / 2 - 0.05);
    hinge.add(handle);

    this.scene.add(hinge);

    const toggle = new Toggle(INTERIOR.doorSwingTime, false);
    let triggered = false;
    let transitioned = false;

    this.addInteractable({
      object: hinge,
      prompt: () => (triggered ? null : '出门'),
      interact: () => {
        if (triggered) return;
        triggered = true;
        toggle.toggle();
      },
    });

    this.updaters.push((frame) => {
      toggle.update(frame.dt);
      hinge.rotation.y = toggle.t * (Math.PI * 0.5);
      if (triggered && !transitioned && !toggle.moving && toggle.open) {
        transitioned = true;
        ctx.goTo('grassland', 'castle-exit');
      }
    });
  }

  getSpawn(spawnId?: string): SpawnPoint {
    if (spawnId === 'magic-door') {
      const md = this._layout?.magicDoor ?? { position: [7.3, 0, -0.3] as [number, number, number], rotY: Math.PI / 2 };
      return {
        position: new THREE.Vector3(md.position[0] - 1.5, md.position[1], md.position[2]),
        yaw: Math.PI / 2,
      };
    }
    const fd = this._layout?.frontDoor ?? { position: [0, 0, INTERIOR.hall.depth / 2] as [number, number, number], yaw: 0 };
    return {
      position: new THREE.Vector3(fd.position[0], fd.position[1], fd.position[2] - 1.5),
      yaw: fd.yaw,
    };
  }

  createAmbience(kit: SoundKit): Ambience {
    return createInteriorAmbience(kit, {
      fireLevel: () => this.fireLevel(),
      fireplace: FIREPLACE_POS,
      clock: CLOCK_POS,
      upstairsY: INTERIOR.upperFloorY,
      terraceY: INTERIOR.terraceY,
    });
  }

  surfaceAt(): Surface {
    return 'wood';
  }

  stillPose(): StillPose {
    return {
      eye: new THREE.Vector3(1.8, 1.75, 3.8),
      target: new THREE.Vector3(-4.5, 1.4, -0.5),
      feet: new THREE.Vector3(1.8, 0, 3.8),
    };
  }

  debugHooks(player: PlayerController): Record<string, unknown> {
    const layout = this._layout;
    return {
      __player: player,
      __goRoom: (id: RoomId) => {
        const room = layout?.rooms[id];
        if (!room) return null;
        player.teleport(new THREE.Vector3(...room.center), 0);
        return room;
      },
    };
  }

  placeKeptLight(pos: THREE.Vector3): void {
    this.keptLights?.place(pos);
  }

  update(frame: FrameContext): void {
    const riding = frame.seatedId === 'castle-terrace';
    this.backdrop?.update(frame.dt, riding);
    this.keptLights?.update(frame.elapsed);
    for (let i = 0; i < this.updaters.length; i++) {
      this.updaters[i](frame);
    }
  }

  dispose(): void {
    for (const d of this.disposers) d();
    this.disposers.length = 0;
    this.updaters.length = 0;
    this._interactables.length = 0;
    this._portals.length = 0;
    this.keptLights?.dispose();
    this.keptLights = undefined;
    this.backdrop?.dispose();
    this.backdrop = undefined;
    disposeObject3D(this.scene);
    this._physics?.dispose();
  }
}
