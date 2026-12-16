import { Vector2, Vector3 } from 'three';
import { BreathRhythm } from './core/BreathRhythm';
import { Engine } from './core/Engine';
import { DomFader } from './core/Fade';
import type { FrameContext, GameScene, SceneContext } from './core/GameScene';
import { Input } from './core/Input';
import { parseParams } from './core/params';
import { SceneManager } from './core/SceneManager';
import { updateGlobalWind } from './core/WindField';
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
import { IntroCamera } from './ui/introCamera';
import { OnboardingHints } from './ui/Onboarding';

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
  const interaction = new InteractionSystem(hud);
  const debugHooks = new DebugHooks(window as unknown as Record<string, unknown>);
  const intro = new IntroCamera();
  const onboarding = new OnboardingHints();
  const breath = new BreathRhythm();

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
    preload: (id) => { void manager.preload(id); },
    isReady: (id) => manager.isReady(id),
    release: (id) => { manager.release(id); },
    has: (id) => manager.has(id),
    yieldFrame,
    sit: (seat) => {
      if (params.still) return;
      intro.skip();
      interaction.clear();
      player.sit(seat);
    },
    isSitting: () => player.sitting,
  };

  // ?debug=1 console hooks: the scene's own, plus __interact(prompt) to use whatever shows that prompt
  // (handy where pointer lock is unavailable, e.g. automated browsers).
  const sceneDebugHooks = (scene: GameScene): Record<string, unknown> => ({
    __interact: (prompt: string) => {
      const item = scene.interactables?.find((it) => it.prompt() === prompt);
      item?.interact();
      return item !== undefined;
    },
    ...scene.debugHooks?.(player),
  });

  let introPending = !params.still;
  let enteredOnce = false;

  manager = new SceneManager({
    fader,
    context,
    onEnter: (scene, spawn) => {
      hud.setLoading(null); // before fader.in, so the scene fades in unobstructed
      hud.setUiQuiet(false);
      interaction.clear();
      intro.skip();
      breath.reset();
      player.attach(scene.physics, spawn);
      portals.resetCrossing(player.position);
      postfx.setColorScript(scene.id, true);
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
      hud.setUiQuiet(false);
      interaction.clear();
      intro.skip();
      breath.reset();
      player.transfer(scene.physics, at, scene.getSpawn(portalId));
      postfx.setColorScript(scene.id, false);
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
    input.onLockChange((locked) => {
      hud.setPaused(!locked);
      if (locked) {
        if (!enteredOnce) {
          enteredOnce = true;
          hud.markEntered();
          // E2: gentle opening gaze lift on the very first entry into the grassland.
          if (introPending && manager.current?.id === 'grassland') {
            introPending = false;
            intro.start(engine.camera.position, player.yaw);
          } else {
            introPending = false;
          }
        }
      } else {
        intro.skip();
        interaction.clear();
      }
    });
    window.addEventListener('click', () => { if (!input.locked) input.requestLock(); });
  }

  const resident = (id: string) => manager.resident(id);

  engine.start((dt, elapsed) => {
    let cur = manager.current;
    if (!cur) return;

    const breathState = breath.update(dt, !params.still && player.sitting);
    const windFrame = updateGlobalWind(elapsed, breathState);
    postfx.update(dt, elapsed);

    if (!params.still) {
      const move = input.moveInput();
      const look = input.consumeMouseDelta();
      const playing = input.locked && !manager.busy;
      const moved = move.forward !== 0 || move.right !== 0 || move.jump;

      if (intro.active) {
        const skipReq = !playing || moved || Math.hypot(look.dx, look.dy) > 12;
        const res = intro.update(dt, engine.camera, { skipRequested: skipReq });
        if (!res.active) {
          player.setAngles(player.yaw, res.pitch);
        }
        cur.physics.step(dt);
      } else {
        player.update(dt, move, look, playing);
        cur.physics.step(dt);
        if (!player.sitting) {
          const crossing = portals.checkCrossing(cur, player.position, player.yaw, resident);
          if (crossing && manager.swap(crossing.sceneId, crossing.at, crossing.portalId)) {
            portals.resetCrossing(player.position);
            cur = manager.current!;
          }
        }
      }

      hud.setUiQuiet(player.quietSitting);
      const hintText = onboarding.update({
        dt,
        playing,
        moving: moved,
        sitting: player.sitting,
        introActive: intro.active,
      });
      hud.setHint(hintText);
    }

    frame.dt = dt;
    frame.elapsed = elapsed;
    frame.breath = breathState;
    frame.wind = windFrame;
    cur.update(frame);
    portals.updateRemote(cur, frame, resident);

    if (!params.still) {
      interaction.update(
        engine.camera,
        cur.physics,
        cur.interactables ?? NO_INTERACTABLES,
        input.consumeInteract(),
        input.locked && !manager.busy && !intro.active && !player.sitting,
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
