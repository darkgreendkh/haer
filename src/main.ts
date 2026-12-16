import { Vector2, Vector3 } from 'three';
import { AmbienceDirector } from './audio/AmbienceDirector';
import { AudioEngine } from './audio/AudioEngine';
import { setCueListener } from './audio/cue';
import { Footsteps } from './audio/Footsteps';
import { Sfx } from './audio/SfxPlayer';
import { AUDIO } from './config';
import { Engine } from './core/Engine';
import { DomFader } from './core/Fade';
import type { FrameContext, GameScene, SceneContext } from './core/GameScene';
import { Input } from './core/Input';
import { parseParams } from './core/params';
import { SceneManager } from './core/SceneManager';
import { yieldFrame } from './core/yieldFrame';
import { InteractionSystem } from './interact/InteractionSystem';
import { initPhysics } from './physics/PhysicsWorld';
import { PlayerController } from './player/PlayerController';
import { PortalSystem } from './portal/PortalSystem';
import { PostFX } from './render/PostFX';
import { STYLE_PRESETS, applyStyle } from './render/style';
import { registerScenes } from './scenes/registry';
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
  const portals = new PortalSystem(engine.renderer);
  const initSize = engine.renderer.getSize(new Vector2());
  portals.setSize(initSize.x, initSize.y, engine.renderer.getPixelRatio());
  const debugHooks = new DebugHooks(window as unknown as Record<string, unknown>);
  const audio = new AudioEngine({ meter: params.debug });
  const ambience = new AmbienceDirector(audio);
  const sfx = new Sfx(audio);
  setCueListener((name) => sfx.play(name));
  const interaction = new InteractionSystem(hud, (item, prompt) => sfx.interaction(item, prompt));
  const SCENE_STEP_SCALE: Record<string, number> = {
    starlake: 0.42,
    interior: 0.82,
  };
  let surfaceScene: GameScene | null = null;
  const footsteps = new Footsteps((weight) => {
    if (!surfaceScene) return;
    const surface = surfaceScene.surfaceAt ? surfaceScene.surfaceAt(player.position) : 'earth';
    if (surface === null) return;
    sfx.step(surface, weight * (SCENE_STEP_SCALE[surfaceScene.id] ?? 1));
  });
  // Browsers only allow sound after a user gesture: the first click or key press lets it rise.
  const unlockAudio = (): void => audio.unlock();
  window.addEventListener('pointerdown', unlockAudio, true);
  window.addEventListener('keydown', unlockAudio, true);
  audio.onUnlock(() => {
    if (manager?.current) sfx.preloadScene(manager.current.id);
  });
  if (params.debug) {
    (window as unknown as Record<string, unknown>).__audio = {
      state: () => audio.ctx?.state ?? 'locked',
      scene: () => ambience.currentId,
      space: () => audio.space,
      fading: () => ambience.fadingCount,
      level: () => audio.level(),
      peak: () => audio.peak(),
    };
  }
  engine.onResize((w, h) => {
    postfx.setSize(w, h);
    portals.setSize(w, h, engine.renderer.getPixelRatio());
  });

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
    preload: (id) => {
      sfx.preloadScene(id);
      void manager.preload(id);
    },
    isReady: (id) => manager.isReady(id),
    release: (id) => { manager.release(id); },
    has: (id) => manager.has(id),
    yieldFrame,
  };

  // ?debug=1 console hooks: the scene's own, plus __interact(prompt) to use whatever shows that prompt
  // (handy where pointer lock is unavailable, e.g. automated browsers).
  const sceneDebugHooks = (scene: GameScene): Record<string, unknown> => ({
    __interact: (prompt: string) => {
      const item = scene.interactables?.find((it) => it.prompt() === prompt);
      item?.interact();
      if (item) sfx.interaction(item, prompt);
      return item !== undefined;
    },
    ...scene.debugHooks?.(player),
  });

  manager = new SceneManager({
    fader,
    context,
    onLeave: () => ambience.leave(AUDIO.sceneFadeOut),
    onEnter: (scene, spawn) => {
      hud.setLoading(null); // before fader.in, so the scene fades in unobstructed
      ambience.enter(scene, AUDIO.sceneFadeIn);
      sfx.preloadScene(scene.id);
      footsteps.reset();
      interaction.clear();
      player.attach(scene.physics, spawn);
      portals.resetCrossing(player.position);
      if (params.debug) debugHooks.install(sceneDebugHooks(scene));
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
    onSwap: (scene, at, portalId) => {
      interaction.clear();
      ambience.crossfade(scene, AUDIO.portalCrossfade);
      sfx.preloadScene(scene.id);
      footsteps.reset();
      player.transfer(scene.physics, at, scene.getSpawn(portalId));
      if (params.debug) debugHooks.install(sceneDebugHooks(scene));
    },
  });
  void fader.out(0); // opaque while the first scene loads; the loading text sits above it
  postfx.warmUp();
  registerScenes(manager);

  const debug = params.debug ? new DebugPanel(document.body) : null;
  if (debug) engine.renderer.info.autoReset = false; // composer renders several passes per frame

  if (params.still) {
    hud.setCrosshairEnabled(false);
  } else {
    hud.setPaused(true);
    audio.setPaused(true);
    input.onLockChange((locked) => {
      hud.setPaused(!locked);
      audio.setPaused(!locked);
      if (!locked) interaction.clear();
    });
    window.addEventListener('click', () => { if (!input.locked) input.requestLock(); });
  }

  const resident = (id: string) => manager.resident(id);

  engine.start((dt, elapsed) => {
    let cur = manager.current;
    if (!cur) return;
    if (!params.still) {
      player.update(dt, input.moveInput(), input.consumeMouseDelta(), input.locked && !manager.busy);
      cur.physics.step(dt);
      const crossing = portals.checkCrossing(cur, player.position, player.yaw, resident);
      if (crossing && manager.swap(crossing.sceneId, crossing.at, crossing.portalId)) {
        portals.resetCrossing(player.position);
        cur = manager.current!;
      }
    }
    frame.dt = dt;
    frame.elapsed = elapsed;
    cur.update(frame);
    ambience.update(frame);
    if (!params.still) {
      surfaceScene = cur;
      footsteps.update(dt, player.position, player.onGround);
    }
    portals.updateRemote(cur, frame, resident);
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
    portals.render(cur, engine.camera, resident);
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
