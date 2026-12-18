import { Vector2, Vector3 } from 'three';
import { AmbienceDirector } from './audio/AmbienceDirector';
import { AudioEngine } from './audio/AudioEngine';
import { setCueListener } from './audio/cue';
import { Footsteps } from './audio/Footsteps';
import { Sfx } from './audio/SfxPlayer';
import { AUDIO, RENDER, WORLD } from './config';
import { BreathRhythm } from './core/BreathRhythm';
import {
  SEASONS, SEASON_PLACES, applySeason, dominantSeason, isSeasonName, resolveSeason, seasonLabel, seasonPlaceOf,
  seasonWeightsOf, type SeasonName, type SeasonPlace, type SeasonPreference, type SeasonWeights,
} from './core/season';
import { Engine } from './core/Engine';
import { DomFader } from './core/Fade';
import type { FrameContext, GameScene, SceneContext } from './core/GameScene';
import { Input } from './core/Input';
import { JournalStore } from './core/journalStore';
import { parseParams } from './core/params';
import { SceneManager } from './core/SceneManager';
import {
  activeComfort,
  applyComfortSettings,
  loadComfortSettings,
  loadWorldMemory,
  patchWorldMemory,
  saveComfortSettings,
  type ComfortSettings,
} from './core/settings';
import { updateGlobalWind } from './core/WindField';
import { yieldFrame } from './core/yieldFrame';
import { InteractionSystem } from './interact/InteractionSystem';
import { initPhysics } from './physics/PhysicsWorld';
import { PlayerController } from './player/PlayerController';
import { PortalSystem } from './portal/PortalSystem';
import { AdaptiveQuality } from './render/AdaptiveQuality';
import { PostFX } from './render/PostFX';
import { STYLE_PRESETS, applyStyle } from './render/style';
import type { WeatherMode } from './scenes/grassland/sunshower';
import { registerScenes } from './scenes/registry';
import { keptLightSpot } from './scenes/world/keptLights';
import { RELEASE_BY_SCENE } from './scenes/world/releaseRitual';
import { DebugHooks } from './ui/debugHooks';
import { DebugPanel } from './ui/DebugPanel';
import { Hud, bootWithOverlay } from './ui/Hud';
import { SeasonGreeter, loadingTextFor, seasonLineFor } from './ui/seasonWords';
import { DISPLAY_SECONDS as INSCRIPTION_SECONDS, InscriptionDirector, SETTLE_DELAY as INSCRIPTION_DELAY } from './ui/inscriptions';
import { IntroCamera } from './ui/introCamera';
import { OnboardingHints } from './ui/Onboarding';
import { PhotoJournalUi, type PhotoSettings } from './ui/PhotoJournalUi';
import { composePostcard } from './ui/postcard';
import { WORLD_TITLES, WorldTitleTracker } from './ui/worldTitles';

const NO_INTERACTABLES: readonly never[] = [];
const STAND_STILL = { forward: 0, right: 0, run: false, jump: false } as const;
/** Photo-mode drag-to-frame is gentler than pointer-locked looking, so small hand moves compose finely. */
const PHOTO_DRAG_SCALE = 0.6;

function recordVisitedWorld(sceneId: string): void {
  const mem = loadWorldMemory();
  if (mem.visitedWorlds.includes(sceneId) && mem.lastWorld === sceneId) return;
  const visitedWorlds = mem.visitedWorlds.includes(sceneId) ? mem.visitedWorlds : [...mem.visitedWorlds, sceneId];
  patchWorldMemory({ visitedWorlds, lastWorld: sceneId });
}

/** L6: a season picked in the settings arrives over about this long (seconds), never as a cut. */
const SEASON_TURN_SECONDS = 4;

/** M2: how often the grassland's time of day is quietly written down (also on leaving the page). */
const DAY_PHASE_SAVE_SECONDS = 20;

function seatedRitualCue(sceneId: string, seatId: string | null): string | null {
  if (seatId === 'castle-terrace') return '坐在露台上看远山缓缓退去 · P 拍照';
  if (sceneId === 'grassland') return 'T 等一场晨光或日落 · P 拍照';
  if (sceneId === 'starlake') return 'F 放一盏纸灯 · T 等一场月升 · P 拍照';
  if (sceneId === 'seaside') return 'F 放一只纸船 · P 拍照';
  if (sceneId === 'snowpeak') return 'F 把纸交给风 · P 拍照';
  if (sceneId === 'interior') return '起身漫步时按 L 可以留下一盏小灯';
  return null;
}

/** W5: gentle speed softening near the grassland's distant rim so you never slam into an invisible wall. */
function softBoundaryScale(sceneId: string, pos: Vector3, yaw: number, forward: number, right: number): number {
  if (sceneId !== 'grassland') return 1;
  const r = Math.hypot(pos.x, pos.z);
  const softStart = WORLD.playableRadius - 35;
  if (r <= softStart) return 1;
  // Only cushion outward motion; turning back toward the meadow stays full speed.
  const vx = -Math.sin(yaw) * forward + Math.cos(yaw) * right;
  const vz = -Math.cos(yaw) * forward - Math.sin(yaw) * right;
  const outward = (vx * pos.x + vz * pos.z) / Math.max(r, 1);
  if (outward <= 0) return 1;
  const t = Math.min(1, (r - softStart) / 35);
  return 1 - t * 0.65;
}

async function boot(hud: Hud): Promise<void> {
  await initPhysics();
  const params = parseParams(window.location.search);
  applyStyle(STYLE_PRESETS[params.style]);

  // C1 & M2: restore saved comfort preferences and returning-visitor greeting.
  const comfort = loadComfortSettings();
  const memory = loadWorldMemory();
  hud.syncComfort(comfort);

  // L6: every place keeps its own season (real calendar unless pinned in the settings; ?season=winter previews one
  // everywhere without saving it).
  const seasonParam = new URLSearchParams(window.location.search).get('season');
  const seasonOverride: SeasonPreference | null = isSeasonName(seasonParam) ? seasonParam : null;
  const seasonState = {} as Record<SeasonPlace, { pref: SeasonPreference; now: SeasonWeights; target: SeasonWeights; moving: boolean }>;
  for (const place of SEASON_PLACES) {
    const pref = seasonOverride ?? comfort.seasons[place];
    const now = resolveSeason(pref);
    seasonState[place] = { pref, now, target: now, moving: false };
    applySeason(now, place);
  }
  /** The preference of the place a scene stands in (the hall's is the meadow's); null where there are no seasons. */
  const seasonPrefOf = (sceneId: string): SeasonPreference | null => {
    const place = seasonPlaceOf(sceneId);
    return place ? seasonState[place].pref : null;
  };
  /** The season a scene's place shows right now (follows a settings change as it eases in). */
  const seasonNowOf = (sceneId: string): SeasonName | null => {
    const place = seasonPlaceOf(sceneId);
    return place ? dominantSeason(seasonWeightsOf(place)) : null;
  };
  // The entry page names the place the walk is about to start in.
  const syncSeasonLine = () =>
    hud.setSeasonLine(seasonLineFor(params.scene, seasonPrefOf(params.scene) ?? seasonState.grassland.pref));
  // Once a season, per place: "初冬的辽阔草原". A ?season= preview never counts as the season having turned.
  const greeter = new SeasonGreeter();
  const greetFor = (sceneId: string) => {
    const pref = seasonPrefOf(sceneId);
    return pref && !seasonOverride && !params.still ? greeter.onArrive(sceneId, pref) : null;
  };
  // The first scene loads behind the entry page; its greeting waits until the walk begins.
  let greetOnEnter: string | null = null;
  const applySeasonPrefs = (prefs: Record<SeasonPlace, SeasonPreference>) => {
    for (const place of SEASON_PLACES) {
      const st = seasonState[place];
      const pref = seasonOverride ?? prefs[place];
      if (pref === st.pref) continue;
      // Changing the setting lets the place turn over a few seconds rather than flip (see the frame loop).
      st.pref = pref;
      st.target = resolveSeason(pref);
      st.moving = true;
    }
    syncSeasonLine();
  };
  syncSeasonLine();
  const stepSeason = (dt: number) => {
    const k = 1 - Math.exp(-dt / SEASON_TURN_SECONDS * 3);
    for (const place of SEASON_PLACES) {
      const st = seasonState[place];
      if (!st.moving) continue;
      const next = { ...st.now };
      let remaining = 0;
      for (const sn of SEASONS) {
        next[sn] += (st.target[sn] - next[sn]) * k;
        remaining = Math.max(remaining, Math.abs(st.target[sn] - next[sn]));
      }
      if (remaining < 0.002) {
        st.moving = false;
        st.now = st.target;
      } else {
        st.now = next;
      }
      applySeason(st.now, place);
    }
  };
  const showSeasonPlace = (sceneId: string) => {
    const place = seasonPlaceOf(sceneId);
    hud.setSeasonPlace(place, place ? WORLD_TITLES[place]?.name ?? place : '');
  };
  if (memory.visited) {
    const last = memory.lastWorld ? WORLD_TITLES[memory.lastWorld]?.name ?? null : null;
    // The walk always starts again in the grassland, so only name the last world when it was somewhere else.
    hud.setReturningVisitor(true, memory.lastWorld !== 'grassland' ? last : null);
  }

  const canvas = document.getElementById('app') as HTMLCanvasElement;
  const engine = new Engine(canvas);
  const input = new Input(canvas);
  const fader = new DomFader(document.body);
  const player = new PlayerController(engine.camera);
  const postfx = new PostFX(engine.renderer, engine.camera);
  const portals = new PortalSystem(engine.renderer);
  const adaptive = new AdaptiveQuality();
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
  const debugHooks = new DebugHooks(window as unknown as Record<string, unknown>);
  const intro = new IntroCamera();
  const onboarding = new OnboardingHints();
  const breath = new BreathRhythm();
  const titles = new WorldTitleTracker();
  const inscriptions = new InscriptionDirector();
  const journal = new JournalStore();
  const photoUi = new PhotoJournalUi(document.body);

  const applyCameraFov = (fovDeg: number) => {
    engine.camera.fov = fovDeg;
    engine.camera.updateProjectionMatrix();
  };
  applyCameraFov(comfort.fovDeg);

  const applyQuality = () => {
    const q = adaptive.current;
    const pr = Math.min(window.devicePixelRatio || 1, RENDER.maxPixelRatio) * q.pixelRatioScale;
    engine.renderer.setPixelRatio(pr);
    const sz = engine.renderer.getSize(new Vector2());
    postfx.setSize(sz.x, sz.y);
    portals.setSize(sz.x, sz.y, pr, q.portalRtScale);
  };
  applyQuality();
  engine.onResize(() => applyQuality());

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
      if (item) sfx.interaction(item, prompt);
      return item !== undefined;
    },
    __renderer: engine.renderer,
    ...scene.debugHooks?.(player),
  });

  const syncSceneComfort = (scene: GameScene | null, c: ComfortSettings) => {
    scene?.setReducedMotion?.(c.reducedMotion);
  };
  const searchParams = new URLSearchParams(window.location.search);
  const todRaw = searchParams.get('tod');
  const initialTod = todRaw !== null && Number.isFinite(Number(todRaw)) ? Number(todRaw) : null;
  const weatherRaw = searchParams.get('weather');
  const initialWeather: WeatherMode | null =
    weatherRaw === 'auto' || weatherRaw === 'clear' || weatherRaw === 'sunshower' || weatherRaw === 'rainbow'
      ? weatherRaw
      : null;

  let introPending = !params.still && !comfort.reducedMotion;
  let enteredOnce = false;
  let firstSceneLoaded = false;
  let pendingCapture: ((src: HTMLCanvasElement) => void) | null = null;
  let restoredDayPhase = false;
  let dayPhaseSaveIn = DAY_PHASE_SAVE_SECONDS;
  const saveDayPhase = () => {
    const phase = manager?.resident('grassland')?.getTimeOfDay?.();
    if (phase !== undefined && !params.still) patchWorldMemory({ grasslandDayPhase: phase });
  };
  window.addEventListener('pagehide', saveDayPhase);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') saveDayPhase();
  });

  const releaseLock = () => {
    if (document.pointerLockElement) document.exitPointerLock?.();
  };

  const enterPhotoMode = () => {
    if (params.still || photoUi.photoActive || photoUi.modalOpen) return;
    releaseLock();
    hud.setPaused(false);
    hud.setCrosshairEnabled(false);
    hud.setHint(null);
    hud.setInscription(null);
    photoUi.setPhotoMode(true);
  };

  const exitPhotoMode = (relock: boolean) => {
    photoUi.setPhotoMode(false);
    hud.setCrosshairEnabled(!params.still);
    if (relock) {
      input.requestLock();
      if (!input.locked && !photoUi.modalOpen) hud.setPaused(true);
    } else if (!photoUi.modalOpen && !input.locked) {
      hud.setPaused(true);
    }
  };

  const capturePostcard = (settings: PhotoSettings, farewell = false) => {
    const cur = manager.current;
    if (!cur) return;
    const worldName = WORLD_TITLES[cur.id]?.name ?? cur.id;
    const seasonPref = seasonPrefOf(cur.id);
    const seasonText = seasonPref ? seasonLabel(seasonPref) : undefined;
    pendingCapture = (src) => {
      const card = composePostcard(src, {
        aspect: settings.aspect,
        worldName,
        seasonText,
        note: settings.note,
        extraWatercolour: settings.extraWatercolour,
      });
      photoUi.setPhotoMode(false);
      hud.setPaused(false);
      void journal.add({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        sceneId: cur.id,
        worldName,
        dateText: card.dateText,
        seasonText,
        note: settings.note.trim(),
        thumbUrl: card.thumbUrl,
        createdAt: Date.now(),
      });
      photoUi.showPostcard(card.dataUrl, { worldName, dateText: card.dateText, farewell });
    };
  };

  const openJournal = async () => {
    releaseLock();
    hud.setPaused(false);
    const entries = await journal.list();
    photoUi.showJournal(loadWorldMemory().visitedWorlds, entries);
  };

  // M1: in photo mode the pointer is free for the frame's buttons, so press-and-drag on the view re-frames the shot.
  const photoLook = { dx: 0, dy: 0 };
  let photoDragId: number | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (!photoUi.photoActive || photoUi.modalOpen || e.button !== 0) return;
    photoDragId = e.pointerId;
    canvas.setPointerCapture?.(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (photoDragId !== e.pointerId || !photoUi.photoActive) return;
    // The painting follows the hand (as in a street-view drag): pulling it left turns the view right.
    photoLook.dx -= e.movementX * PHOTO_DRAG_SCALE;
    photoLook.dy -= e.movementY * PHOTO_DRAG_SCALE;
  });
  const endPhotoDrag = (e: PointerEvent) => {
    if (photoDragId === e.pointerId) photoDragId = null;
  };
  canvas.addEventListener('pointerup', endPhotoDrag);
  canvas.addEventListener('pointercancel', endPhotoDrag);
  const consumePhotoLook = (): { dx: number; dy: number } => {
    const d = { dx: photoLook.dx, dy: photoLook.dy };
    photoLook.dx = 0;
    photoLook.dy = 0;
    return d;
  };

  photoUi.onCapture = (settings) => capturePostcard(settings, false);
  photoUi.onExitPhoto = () => exitPhotoMode(true);
  photoUi.onModalClosed = () => {
    hud.setCrosshairEnabled(!params.still);
    if (!photoUi.photoActive && !input.locked) hud.setPaused(true);
  };

  manager = new SceneManager({
    fader,
    context,
    onLeave: () => ambience.leave(AUDIO.sceneFadeOut),
    onEnter: (scene, spawn) => {
      hud.setLoading(null); // before fader.in, so the scene fades in unobstructed
      hud.setUiQuiet(false);
      ambience.enter(scene, AUDIO.sceneFadeIn);
      sfx.preloadScene(scene.id);
      footsteps.reset();
      interaction.clear();
      intro.skip();
      breath.reset();
      inscriptions.reset();
      player.attach(scene.physics, spawn);
      portals.resetCrossing(player.position);
      postfx.setColorScript(scene.id, true);
      syncSceneComfort(scene, loadComfortSettings());
      showSeasonPlace(scene.id);
      if (initialTod !== null) scene.setTimeOfDay?.(initialTod);
      else if (!restoredDayPhase && scene.getTimeOfDay && memory.grasslandDayPhase !== null && !params.still) {
        // M2: the light picks up where the last walk left it (once per visit; later loads keep today's light).
        restoredDayPhase = true;
        scene.setTimeOfDay?.(memory.grasslandDayPhase);
      }
      if (initialWeather !== null) scene.setWeather?.(initialWeather);
      if (!params.still) recordVisitedWorld(scene.id);
      // E4: reveal poetic world title on first arrival (skip silent initial boot screen).
      const silent = !firstSceneLoaded || params.still;
      firstSceneLoaded = true;
      const title = titles.onArrive(scene.id, silent);
      if (title) hud.setWorldTitle(title);
      else if (silent) greetOnEnter = scene.id;
      else hud.setWorldTitle(titles.present(greetFor(scene.id)));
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
      inscriptions.reset();
      ambience.crossfade(scene, AUDIO.portalCrossfade);
      sfx.preloadScene(scene.id);
      footsteps.reset();
      player.transfer(scene.physics, at, scene.getSpawn(portalId));
      postfx.setColorScript(scene.id, false);
      syncSceneComfort(scene, loadComfortSettings());
      showSeasonPlace(scene.id);
      if (!params.still) {
        recordVisitedWorld(scene.id);
        hud.setWorldTitle(titles.onArrive(scene.id, false) ?? titles.present(greetFor(scene.id)));
      }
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
    hud.setCallbacks({
      onResume: () => { if (!input.locked) input.requestLock(); },
      onReturnToDoor: () => {
        const cur = manager.current;
        if (!cur) return;
        const spawn = cur.getSpawn('default');
        player.teleport(spawn.position, spawn.yaw);
        portals.resetCrossing(player.position);
        if (!input.locked) input.requestLock();
      },
      onPhotoMode: () => enterPhotoMode(),
      onOpenJournal: () => { void openJournal(); },
      onFarewell: () => {
        releaseLock();
        hud.setPaused(false);
        capturePostcard({ aspect: 'landscape', extraWatercolour: true, note: '愿归去时，心比来时轻' }, true);
      },
      onComfortChange: (patch) => {
        const next = applyComfortSettings(patch);
        saveComfortSettings(next);
        if (patch.seasons !== undefined) applySeasonPrefs(next.seasons);
        applyCameraFov(next.fovDeg);
        syncSceneComfort(manager.current, next);
      },
    });
    input.onLockChange((locked) => {
      const paused = !locked && !photoUi.photoActive && !photoUi.modalOpen;
      hud.setPaused(paused);
      audio.setPaused(paused);
      if (locked) {
        if (!enteredOnce) {
          enteredOnce = true;
          hud.markEntered();
          patchWorldMemory({ visited: true });
          if (manager.current) recordVisitedWorld(manager.current.id);
          // E2: gentle opening gaze lift on the very first entry into the grassland (unless reducedMotion).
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
    window.addEventListener('click', () => {
      if (!input.locked && !photoUi.photoActive && !photoUi.modalOpen) input.requestLock();
    });
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      if (e.code === 'Escape') {
        if (photoUi.modalOpen) { photoUi.closeModal(); return; }
        if (photoUi.photoActive) { exitPhotoMode(false); return; }
      }
      if (!input.locked || photoUi.photoActive || photoUi.modalOpen) return;
      const cur = manager.current;
      if (!cur) return;

      if (e.code === 'KeyP') {
        enterPhotoMode();
      } else if (e.code === 'KeyF' && player.sitting) {
        const spec = RELEASE_BY_SCENE[cur.id];
        if (!spec || !cur.spawnRelease) return;
        releaseLock();
        hud.setPaused(false);
        photoUi.showReleasePrompt(spec, () => {
          cur.spawnRelease?.();
          input.requestLock();
        });
      } else if (e.code === 'KeyL' && !player.sitting) {
        if (cur.placeKeptLight) {
          cur.placeKeptLight(keptLightSpot(cur.physics, player.position, player.yaw));
        }
      } else if (e.code === 'KeyT' && player.sitting) {
        cur.waitForNextGlow?.();
      }
    });
  }

  const resident = (id: string) => manager.resident(id);

  engine.start((dt, elapsed) => {
    let cur = manager.current;
    if (!cur) return;

    // C4: quietly adapt resolution / portal scale on sustained slow frames (scene loads are not the GPU's fault).
    if (!params.still && !manager.busy && adaptive.update(dt).changed) {
      applyQuality();
    }
    dayPhaseSaveIn -= dt;
    if (dayPhaseSaveIn <= 0) {
      dayPhaseSaveIn = DAY_PHASE_SAVE_SECONDS;
      saveDayPhase();
    }

    stepSeason(dt);
    const breathState = breath.update(dt, !params.still && player.sitting);
    const windFrame = updateGlobalWind(elapsed, breathState);
    postfx.update(dt, elapsed);

    if (!params.still) {
      const move = input.moveInput();
      const framing = photoUi.photoActive && !photoUi.modalOpen && !manager.busy;
      const lockedLook = input.consumeMouseDelta();
      const look = framing ? consumePhotoLook() : lockedLook;
      const playing = input.locked && !manager.busy;
      if (greetOnEnter !== null && playing && !intro.active) {
        // Only for the scene it was meant for: walking through a portal first drops it.
        if (greetOnEnter === cur.id) hud.setWorldTitle(titles.present(greetFor(cur.id)));
        greetOnEnter = null;
      }
      const moved = move.forward !== 0 || move.right !== 0 || move.jump;

      if (intro.active) {
        const hurry = moved || Math.hypot(look.dx, look.dy) > 12;
        const res = intro.update(dt, engine.camera, { skipRequested: !playing, hurry });
        if (!res.active) {
          player.setAngles(player.yaw, res.pitch);
        }
        cur.physics.step(dt);
      } else {
        const speedScale = softBoundaryScale(cur.id, player.position, player.yaw, move.forward, move.right);
        // While framing a photo the feet stay put (typing a caption must not walk you away) but the view turns.
        player.update(dt, framing ? STAND_STILL : move, look, playing || framing, speedScale);
        // W6: subtle slow-train sway while seated on the castle's upper terrace.
        if (player.sitting && player.currentSeatId === 'castle-terrace' && !activeComfort.reducedMotion) {
          engine.camera.position.y += Math.sin(elapsed * 1.15) * 0.022;
        }
        cur.physics.step(dt);
        if (!player.sitting) {
          const crossing = portals.checkCrossing(cur, player.position, player.yaw, resident);
          if (crossing && manager.swap(crossing.sceneId, crossing.at, crossing.portalId)) {
            portals.resetCrossing(player.position);
            cur = manager.current!;
          }
        }
      }

      const overlayActive = photoUi.photoActive || photoUi.modalOpen;
      hud.setUiQuiet(player.quietSitting || overlayActive);
      hud.setWorldTitle(titles.update(dt));
      const hintText = onboarding.update({
        dt,
        playing,
        moving: moved,
        sitting: player.sitting,
        introActive: intro.active,
      });
      // One quiet line at a time while seated: the sit hint, then the inscription, then (briefly) what you could do here.
      const cueFrom = activeComfort.showInscriptions ? INSCRIPTION_DELAY + INSCRIPTION_SECONDS + 1.5 : 6.5;
      const ritualCue =
        hintText === null && playing && player.sitting && !player.quietSitting &&
        player.sitDuration > cueFrom && player.sitDuration < cueFrom + 8
          ? seatedRitualCue(cur.id, player.currentSeatId)
          : null;
      hud.setHint(hintText ?? ritualCue);
      hud.setInscription(
        inscriptions.update(
          dt,
          playing && player.sitting ? player.currentSeatId : null,
          activeComfort.showInscriptions && !overlayActive,
          player.sitting ? seasonNowOf(cur.id) : null,
        ),
      );
    }

    frame.dt = dt;
    frame.elapsed = elapsed;
    frame.breath = breathState;
    frame.wind = windFrame;
    frame.seatedId = !params.still && player.sitting ? player.currentSeatId : null;
    cur.update(frame);
    ambience.update(frame);
    if (!params.still) {
      surfaceScene = cur;
      if (player.sitting) footsteps.reset();
      else footsteps.update(dt, player.position, player.onGround);
    }
    portals.updateRemote(cur, frame, resident);

    if (!params.still) {
      interaction.update(
        engine.camera,
        cur.physics,
        cur.interactables ?? NO_INTERACTABLES,
        input.consumeInteract(),
        input.locked && !manager.busy && !intro.active && !player.sitting && !photoUi.photoActive && !photoUi.modalOpen,
      );
    }

    postfx.setScene(cur.scene);
    if (debug) engine.renderer.info.reset();
    portals.render(cur, engine.camera, resident);
    postfx.render();
    if (pendingCapture) {
      const fn = pendingCapture;
      pendingCapture = null;
      fn(canvas);
    }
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
void bootWithOverlay(hud, () => boot(hud), loadingTextFor(parseParams(window.location.search).scene));
