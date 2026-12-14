import { Vector3 } from 'three';
import { Engine } from './core/Engine';
import { DomFader } from './core/Fade';
import type { FrameContext, SceneContext } from './core/GameScene';
import { Input } from './core/Input';
import { parseParams } from './core/params';
import { SceneManager } from './core/SceneManager';
import { yieldFrame } from './core/yieldFrame';
import { InteractionSystem } from './interact/InteractionSystem';
import { initPhysics } from './physics/PhysicsWorld';
import { PlayerController } from './player/PlayerController';
import { PostFX } from './render/PostFX';
import { STYLE_PRESETS, applyStyle } from './render/style';
import { GrasslandScene } from './scenes/grassland/GrasslandScene';
import { InteriorScene } from './scenes/interior/InteriorScene';
import { DebugHooks } from './ui/debugHooks';
import { DebugPanel } from './ui/DebugPanel';
import { Hud, bootWithOverlay } from './ui/Hud';

const NO_INTERACTABLES: readonly never[] = [];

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
  const interaction = new InteractionSystem(hud);
  const debugHooks = new DebugHooks(window as unknown as Record<string, unknown>);
  engine.onResize((w, h) => postfx.setSize(w, h));

  const stillFeet = new Vector3();
  const frame: FrameContext = {
    dt: 0,
    elapsed: 0,
    player: params.still ? stillFeet : player.position,
    camera: engine.camera,
  };

  let manager!: SceneManager;
  const context: SceneContext = {
    renderer: engine.renderer,
    camera: engine.camera,
    renderTarget: postfx.sceneTarget,
    goTo: (id, spawnId) => { void manager.goTo(id, spawnId).catch(console.error); },
    preload: (id) => { void manager.preload(id); },
    isReady: (id) => manager.isReady(id),
    release: (id) => { manager.release(id); },
    has: (id) => manager.has(id),
    yieldFrame,
  };

  manager = new SceneManager({
    fader,
    context,
    onEnter: (scene, spawn) => {
      hud.setLoading(null); // before fader.in, so the scene fades in unobstructed
      interaction.clear();
      player.attach(scene.physics, spawn);
      if (params.debug) debugHooks.install(scene.debugHooks?.(player) ?? {});
      if (params.still) {
        // Fixed pose; player.update is skipped in still mode so nothing overrides it.
        const pose = scene.stillPose?.();
        if (pose) {
          engine.camera.position.copy(pose.eye);
          engine.camera.lookAt(pose.target);
          stillFeet.copy(pose.feet);
        } else {
          stillFeet.copy(spawn.position);
        }
      }
    },
    onSwap: () => {},
  });
  void fader.out(0); // opaque while the first scene loads; the loading text sits above it
  postfx.warmUp();
  manager.register('grassland', () => new GrasslandScene());
  manager.register('interior', () => new InteriorScene());

  const debug = params.debug ? new DebugPanel(document.body) : null;
  if (debug) engine.renderer.info.autoReset = false; // composer renders several passes per frame

  if (params.still) {
    hud.setCrosshairEnabled(false);
  } else {
    hud.setPaused(true);
    input.onLockChange((locked) => {
      hud.setPaused(!locked);
      if (!locked) interaction.clear();
    });
    window.addEventListener('click', () => { if (!input.locked) input.requestLock(); });
  }

  engine.start((dt, elapsed) => {
    const cur = manager.current;
    if (!cur) return;
    if (!params.still) {
      player.update(dt, input.moveInput(), input.consumeMouseDelta(), input.locked && !manager.busy);
      cur.physics.step(dt);
    }
    frame.dt = dt;
    frame.elapsed = elapsed;
    cur.update(frame);
    if (!params.still) {
      interaction.update(
        engine.camera,
        cur.physics,
        cur.interactables ?? NO_INTERACTABLES,
        input.consumeInteract(),
        input.locked && !manager.busy,
      );
    }
    postfx.setScene(cur.scene);
    if (debug) engine.renderer.info.reset();
    postfx.render();
    if (debug) debug.frame(dt, engine.renderer.info.render.calls, engine.renderer.info.render.triangles);
  });

  let startScene = params.scene;
  if (!manager.has(startScene)) {
    console.warn(`Unknown scene "${startScene}", falling back to "grassland"`);
    startScene = 'grassland';
  }
  await manager.goTo(startScene);
}

const hud = new Hud(document.body);
void bootWithOverlay(hud, () => boot(hud));
