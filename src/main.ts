import { Engine } from './core/Engine';
import { DomFader } from './core/Fade';
import { Input } from './core/Input';
import { SceneManager } from './core/SceneManager';
import { initPhysics } from './physics/PhysicsWorld';
import { PlayerController } from './player/PlayerController';
import { GrasslandScene } from './scenes/grassland/GrasslandScene';
import { Hud } from './ui/Hud';

async function main(): Promise<void> {
  await initPhysics();

  const canvas = document.getElementById('app') as HTMLCanvasElement;
  const engine = new Engine(canvas);
  const input = new Input(canvas);
  const hud = new Hud(document.body);
  const fader = new DomFader(document.body);
  const player = new PlayerController(engine.camera);

  const manager = new SceneManager({
    fader,
    context: { renderer: engine.renderer, camera: engine.camera },
    onEnter: (scene, spawn) => player.attach(scene.physics, spawn),
  });
  manager.register('grassland', () => new GrasslandScene());

  hud.setPaused(true);
  input.onLockChange((locked) => hud.setPaused(!locked));
  window.addEventListener('click', () => { if (!input.locked) input.requestLock(); });

  engine.start((dt, elapsed) => {
    const cur = manager.current;
    if (!cur) return;
    player.update(dt, input.moveInput(), input.consumeMouseDelta(), input.locked);
    cur.physics.step(dt);
    cur.update(dt, elapsed);
    engine.renderer.render(cur.scene, engine.camera);
  });

  hud.setLoading('加载中…');
  try {
    await manager.goTo('grassland');
  } finally {
    hud.setLoading(null);
  }
}

void main();
