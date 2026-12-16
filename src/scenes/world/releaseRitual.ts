import * as THREE from 'three';
import { disposeObject3D } from '../../render/dispose';
import { PieceCollector } from '../../render/meshUtil';

export type ReleaseKind = 'lantern' | 'boat' | 'paper';

export interface ReleaseSpec {
  readonly kind: ReleaseKind;
  readonly prompt: string;
  readonly title: string;
  readonly placeholder: string;
  readonly button: string;
}

export const RELEASE_BY_SCENE: Record<string, ReleaseSpec> = {
  starlake: {
    kind: 'lantern',
    prompt: 'F 放一盏纸灯',
    title: '放一盏纸灯',
    placeholder: '写一句想放下的话，也可以什么都不写…',
    button: '放进湖里',
  },
  seaside: {
    kind: 'boat',
    prompt: 'F 放一只纸船',
    title: '放一只纸船',
    placeholder: '写一句交给海风的话，也可以留白…',
    button: '推向远海',
  },
  snowpeak: {
    kind: 'paper',
    prompt: 'F 把纸交给风',
    title: '把纸交给风',
    placeholder: '写一句想随风散去的话，也可以留白…',
    button: '交给山风',
  },
};

interface ActiveRelease {
  kind: ReleaseKind;
  object: THREE.Group;
  age: number;
  life: number;
  origin: THREE.Vector3;
  dir: THREE.Vector3;
}

function buildLanternObject(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'ritual-paper-lantern';
  const base = new PieceCollector()
    .box(0.34, 0.04, 0.34, 0x8b623f, 0, 0.02, 0)
    .build('ritual-lantern-base', 0x4a311e, false);
  const paperMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xffdfa0).multiplyScalar(1.35),
    transparent: true,
    opacity: 0.92,
  });
  const shade = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.32, 0.26), paperMat);
  shade.position.y = 0.2;
  g.add(base, shade);
  return g;
}

function buildPaperBoatObject(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'ritual-paper-boat';
  const mesh = new PieceCollector()
    .box(0.24, 0.09, 0.48, 0xf6efe0, 0, 0.045, 0)
    .cone(0.14, 0.28, 0xfbf6ea, 0, 0.21, 0, 4)
    .build('ritual-boat-mesh', 0x8c7b66, false);
  g.add(mesh);
  return g;
}

function buildWindPaperObject(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'ritual-wind-paper';
  const mat = new THREE.MeshBasicMaterial({ color: 0xfbf4e4, side: THREE.DoubleSide });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.24), mat);
  sheet.rotation.x = -Math.PI * 0.35;
  g.add(sheet);
  return g;
}

/**
 * Manages quiet "letting go" ritual objects (H2): floating paper lanterns on Starlake, paper boats on Seaside,
 * and folded wind-papers on Snowpeak. Any optional note is never stored or transmitted — once released, the
 * object drifts peacefully into the distance and dissolves.
 */
export class ReleaseRitualSystem {
  readonly group = new THREE.Group();
  private readonly items: ActiveRelease[] = [];

  constructor() {
    this.group.name = 'release-rituals';
  }

  get activeCount(): number {
    return this.items.length;
  }

  spawn(kind: ReleaseKind, origin: THREE.Vector3, dir: THREE.Vector3): void {
    const object =
      kind === 'lantern' ? buildLanternObject() :
      kind === 'boat' ? buildPaperBoatObject() :
      buildWindPaperObject();
    object.position.copy(origin);
    this.group.add(object);
    this.items.push({
      kind,
      object,
      age: 0,
      life: kind === 'paper' ? 22 : 26,
      origin: origin.clone(),
      dir: dir.clone().normalize(),
    });
  }

  update(dt: number, elapsed: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      if (it.age >= it.life) {
        it.object.removeFromParent();
        disposeObject3D(it.object);
        this.items.splice(i, 1);
        continue;
      }
      const t = it.age / it.life;
      const fadeOut = t > 0.72 ? 1 - (t - 0.72) / 0.28 : 1;
      const scale = Math.max(0.02, (1 - t * 0.45) * fadeOut);
      it.object.scale.setScalar(scale);

      if (it.kind === 'lantern') {
        const dist = it.age * 0.72;
        const sway = Math.sin(elapsed * 0.7 + it.origin.x) * 0.45;
        it.object.position.set(
          it.origin.x + it.dir.x * dist + sway * 0.4,
          it.origin.y + Math.sin(elapsed * 1.4) * 0.03,
          it.origin.z + it.dir.z * dist,
        );
        it.object.rotation.y = Math.sin(elapsed * 0.5) * 0.25;
      } else if (it.kind === 'boat') {
        const dist = it.age * 1.1;
        it.object.position.set(
          it.origin.x + it.dir.x * dist + Math.sin(elapsed * 0.8) * 0.35,
          it.origin.y + Math.sin(elapsed * 1.8) * 0.05,
          it.origin.z + it.dir.z * dist,
        );
        it.object.rotation.z = Math.sin(elapsed * 1.6) * 0.14;
        it.object.rotation.y = Math.atan2(-it.dir.x, -it.dir.z) + Math.sin(elapsed * 0.6) * 0.12;
      } else {
        // Folded paper lifts and spirals out on the mountain wind above the cloud sea.
        const dist = it.age * 2.1;
        it.object.position.set(
          it.origin.x + it.dir.x * dist + Math.sin(elapsed * 1.3) * (0.6 + t * 2.2),
          it.origin.y + 0.6 + it.age * 0.42 + Math.sin(elapsed * 2.1) * 0.25,
          it.origin.z + it.dir.z * dist + Math.cos(elapsed * 1.1) * (0.5 + t * 1.6),
        );
        it.object.rotation.set(
          Math.sin(elapsed * 1.9) * 0.35,
          elapsed * 0.85,
          Math.cos(elapsed * 1.6) * 0.3,
        );
      }
    }
  }

  dispose(): void {
    for (const it of this.items) {
      it.object.removeFromParent();
      disposeObject3D(it.object);
    }
    this.items.length = 0;
  }
}
