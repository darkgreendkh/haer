import { Vector3 } from 'three';
import { Engine } from './core/Engine';
import { DomFader } from './core/Fade';
import { Input } from './core/Input';
import { parseParams } from './core/params';
import { SceneManager } from './core/SceneManager';
import { initPhysics } from './physics/PhysicsWorld';
import { PlayerController } from './player/PlayerController';
import { PostFX } from './render/PostFX';
import { STYLE_PRESETS, applyStyle } from './render/style';
import { GrasslandScene, heightAt } from './scenes/grassland/GrasslandScene';
import { DebugPanel } from './ui/DebugPanel';
import { Hud, bootWithOverlay } from './ui/Hud';
import { stillCameraPose } from './ui/still';

async function boot(hud: Hud): Promise<void> {
  await initPhysics();
  const params = parseParams(window.location.search);
  applyStyle(STYLE_PRESETS[params.style]);

  const canvas = document.getElementById('app') as HTMLCanvasElement;
  const engine = new Engine(canvas);
  const input = new Input(canvas);
  const fader = new DomFader(document.body);
  const player = new PlayerController(engine.camera);
  const postfx = new PostFX(engine.renderer, engine.camera);
  engine.onResize((w, h) => postfx.setSize(w, h));

  const manager = new SceneManager({
    fader,
    context: { renderer: engine.renderer, camera: engine.camera },
    onEnter: (scene, spawn) => {
      hud.setLoading(null); // before fader.in, so the scene fades in unobstructed
      player.attach(scene.physics, spawn);
      if (params.debug && scene instanceof GrasslandScene) {
        // Console hooks: __castle.mode / .position / .exitSpawn(); __teleport(x, z, yaw) puts the player on the
        // ground there; __toCastle() puts the player at the docked castle's exit spawn (facing the door). Both
        // keep the respawn point.
        const castle = scene.castle;
        Object.assign(window, {
          __castle: castle,
          __player: player,
          __teleport: (x: number, z: number, yaw = 0) => player.teleport(new Vector3(x, heightAt(x, z), z), yaw),
          __toCastle: () => {
            const exit = castle?.exitSpawn();
            if (exit) player.teleport(exit.position, exit.yaw);
            return exit ?? null;
          },
        });
      }
      if (params.still) {
        // Fixed pose; player.update is skipped in still mode so nothing overrides it.
        const pose = stillCameraPose(heightAt);
        engine.camera.position.copy(pose.position);
        engine.camera.lookAt(pose.target);
        scene.playerPosition?.set(pose.position.x, heightAt(pose.position.x, pose.position.z), pose.position.z);
      }
    },
  });
  void fader.out(0); // opaque while the first scene loads; the loading text sits above it
  manager.register('grassland', () => new GrasslandScene());

  const debug = params.debug ? new DebugPanel(document.body) : null;
  if (debug) engine.renderer.info.autoReset = false; // composer renders several passes per frame

  if (params.still) {
    hud.setCrosshairEnabled(false);
  } else {
    hud.setPaused(true);
    input.onLockChange((locked) => hud.setPaused(!locked));
    window.addEventListener('click', () => { if (!input.locked) input.requestLock(); });
  }

  engine.start((dt, elapsed) => {
    const cur = manager.current;
    if (!cur) return;
    if (!params.still) {
      player.update(dt, input.moveInput(), input.consumeMouseDelta(), input.locked);
      cur.physics.step(dt);
      cur.playerPosition?.copy(player.position);
    }
    cur.update(dt, elapsed);
    postfx.setScene(cur.scene);
    if (debug) engine.renderer.info.reset();
    postfx.render();
    if (debug) debug.frame(dt, engine.renderer.info.render.calls, engine.renderer.info.render.triangles);
  });

  await manager.goTo('grassland');
}

const hud = new Hud(document.body);
void bootWithOverlay(hud, () => boot(hud));
