# 计划 3：城堡内部、互动系统与正门进出 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 玩家站上城堡门廊按 E，正门推开、画面淡出，进入一座温暖杂乱的多层城堡内部（大厅、楼梯、书房、卧室、屋顶平台）；每个房间有 5 到 10 个可以用准星对准、按 E 或左键互动的物件；从内部正门出去，回到草原上城堡停靠的门廊，面朝外。

**Architecture:** 先把场景框架补齐：`update` 改为接收每帧上下文，`load` 能拿到出生点编号，场景可以通过上下文请求切换，静帧姿态和调试钩子由场景自己提供，`main.ts` 不再依赖草原。互动系统是全局的：场景通过 `interactables` 列出可互动物件，`InteractionSystem` 每帧从准星发射线挑选最近、没被挡住的物件，负责高亮和提示，按键时调用物件的 `interact()`。物件动画用几个可测试的小行为类（开合、旋转、摆动、弹一下）。城堡内部是一个新场景 `InteriorScene`：布局写成数据，由数据生成合并网格和 Rapier 碰撞体，窗外是画好的静态远景。

**Tech Stack:** 沿用前两个计划：Vite 8、TypeScript strict、three 0.187、@dimforge/rapier3d-compat 0.21、simplex-noise 4、vitest 5。

**Spec:** `docs/superpowers/specs/2026-12-13-moving-castle-design.md`（§2 目标与反目标，§3 原创性，§5.1 操作，§5.2 场景连接，§5.3 进入城堡，§5.5 城堡内部，§5.7 画风，§5.8 里程碑 4，§6 性能）

**范围说明：** 本计划覆盖里程碑 4，并消化计划 1、计划 2 终审留给计划 3 的事项（见各计划文档末尾“留给后续计划的事项”）。魔法门在本计划里只是一扇关着的门，旁边的颜色转盘可以转动并记住选中的颜色；开门、门户渲染和门后世界是计划 4。环境音属于计划 6。

**执行约定：** 从 `main` 切出分支 `feat/plan3-castle-interior`。每个任务提交后推送到 `origin`（GitHub：darkgreendkh/haer）。合并进 `main` 由用户决定。提交信息结尾加 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。

## Global Constraints

- 原创性（spec §3）：室内布置是原创的，不照搬电影里的室内陈设；壁炉里只是一团普通的魔法火焰，没有脸、眼睛或任何拟人特征；不出现电影角色或类似形象。
- 不导入外部模型和贴图文件，所有几何体由代码生成（spec §3）。
- 画风：用 `createPaintedMaterial` 和 `addOutline`；描边取物体深色，不用纯黑（spec §5.7）。
- 防晕（spec §2）：不加镜头晃动、头部起伏或视野角变化；互动永远不移动相机；进出正门用 400 毫秒淡入淡出（`FADE_MS`）。
- 性能（spec §6）：中端独显 60 帧。城堡内部整个场景（含远景、描边、所有物件）不超过 220 个绘制调用、60 万个三角形。只有一盏方向光投射阴影。开灯关灯、添柴只改灯的 `intensity`，**不能**增删灯或改 `visible`（灯的数量变化会让所有材质重新编译，造成卡顿）。
- 可调数值放进 `src/config.ts` 的 `INTERACT` 和 `INTERIOR` 两个新块。
- 坐标约定不变：y 向上，单位米；`yaw = 0` 朝 −Z，`yaw` 增大向左转。
- 主循环顺序：`player.update` → `physics.step` → `scene.update(frame)` → `interaction.update` → `postfx.render`。
- 可互动物件的网格使用自己创建的材质（不和其他物体共用），因为高亮会修改材质的 `emissive`。
- 会动的物件部件（抽屉、门扇、椅子、书页）没有碰撞体；它们所在的家具主体可以有静态碰撞体。这样物件动起来时不会把玩家卡住。
- 提示文字用本计划给出的中文原文，界面显示为 `E 添柴` 这样的格式。
- 出生点编号：内部 `'front-door'`（也是默认），草原 `'castle-exit'`。计划 4 会给内部加 `'magic-door'`。

## Review Focus

1. **在门口连按 E，或者门刚推开时又按一次** → 只切换一次场景，不重复加载，不卡在淡出状态。由 Task 5 的 `the front door starts exactly one transition` 覆盖。
2. **城堡停在坡上时从内部出门** → 玩家出现在门廊上、面朝外，脚下稳当，不掉下去也不卡住，能沿台阶走到地面。由 Task 5 的 `returning from the interior puts the player on the porch facing out` 和 `dock, dispose, rebuild gives the same porch spawn` 覆盖。
3. **准星对准一个被墙或家具挡住的物件** → 不高亮，不显示提示，按 E 没反应。由 Task 3 的 `occluded items are not picked` 覆盖。
4. **上下楼和屋顶平台** → 楼梯走起来平顺，从出生点能走到每个房间；在平台栏杆边跳也跳不出去。由 Task 4 的 `the player can walk from the front door to every room` 和 `the terrace railing holds a jumping player` 覆盖。
5. **开关台灯、给壁炉添柴** → 不卡顿：场景里灯的数量和可见性不变。由 Task 6 的 `fire levels change only light intensity` 和 Task 7 的 `lamps toggle by intensity only` 覆盖。

---

## 文件结构

```
src/config.ts                          新增 INTERACT、INTERIOR 块
src/core/GameScene.ts                  FrameContext；load(ctx, spawnId)；ctx.goTo；可选 interactables / stillPose / debugHooks
src/core/SceneManager.ts               把 spawnId 传给 load
src/core/params.ts                     新增 ?scene= 参数（调试用）
src/main.ts                            不再依赖草原；调试钩子随场景装卸；接入互动系统
src/ui/debugHooks.ts                   装卸 window 上的调试钩子
src/render/precompile.ts               对准合成器的渲染目标编译；加超时
src/render/PostFX.ts                   暴露场景渲染目标；启动时预热后期通道
src/physics/PhysicsWorld.ts            castRay（任意方向，排除玩家）
src/core/Input.ts                      consumeInteract()：E 键或锁定时左键，每次按下只触发一次
src/ui/Hud.ts                          setPrompt()；暂停提示加“E 互动”
src/interact/Interactable.ts           物件接口
src/interact/InteractionSystem.ts      准星射线挑选、遮挡判断、高亮、提示、触发
src/interact/behaviours.ts             Toggle / Spinner / Swing / Pulse
src/scenes/grassland/castle/model.ts   门扇拆成单独网格（带铰链）
src/scenes/grassland/castle/Castle.ts  porchSpawn()；门的互动物件
src/scenes/grassland/GrasslandScene.ts 适配新框架；'castle-exit' 出生点；围绕出生点预填充草
src/scenes/interior/layout.ts          房间、墙、楼梯、窗洞的布局数据与生成
src/scenes/interior/backdrop.ts        窗外静态远景（天空、远山剪影、地面、云）
src/scenes/interior/InteriorScene.ts   组装内部场景
src/scenes/interior/magicDoorState.ts  转盘选中的世界（跨场景保留）
src/scenes/interior/hall.ts            大厅陈设与互动物件（含壁炉、转盘、正门）
src/scenes/interior/study.ts           书房
src/scenes/interior/bedroom.ts         卧室
src/scenes/interior/terrace.ts         屋顶平台
tests/...                              与上面一一对应
```

新增配置块（Task 3 建 `INTERACT`，Task 4 建 `INTERIOR`；数值是初值，视觉检查时可以调）：

```ts
export const INTERACT = { reach: 2.5, occlusionSlack: 0.3, highlightColor: 0xffe2a8, highlightIntensity: 0.25 };
export const INTERIOR = {
  hall: { width: 14, depth: 10, height: 4.5 },
  upperFloorY: 4.8, slab: 0.3,
  room: { width: 7, depth: 6, height: 3.6 },
  terraceY: 9.0, terrace: { width: 8, depth: 6 }, railingHeight: 1.1,
  stairWidth: 1.6, stairMaxSlopeDeg: 33, doorWidth: 1.2, headroom: 2.3,
  maxDrawCalls: 220, maxTriangles: 600_000,
  doorSwingTime: 0.5,
};
```

---

### Task 1: 场景框架补齐，`main.ts` 与草原解耦

**Files:**
- Modify: `src/core/GameScene.ts`, `src/core/SceneManager.ts`, `src/core/params.ts`, `src/main.ts`, `src/scenes/grassland/GrasslandScene.ts`, `src/ui/still.ts`
- Create: `src/ui/debugHooks.ts`
- Test: `tests/core/sceneManager.test.ts`, `tests/core/params.test.ts`, `tests/scenes/grasslandScene.test.ts`, `tests/ui/debugHooks.test.ts`, `tests/ui/still.test.ts`

**Interfaces:**
- Consumes: `SceneManager`, `GrasslandScene`, `Castle`, `PlayerController.teleport`（都已存在）。
- Produces（后面所有任务都依赖）：

```ts
// src/core/GameScene.ts
export interface FrameContext {
  dt: number; elapsed: number;
  /** Player feet position; owned by the caller, never modify. */
  player: THREE.Vector3;
  camera: THREE.PerspectiveCamera;
}
export interface SceneContext {
  renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera;
  /** Asks the manager to switch scenes (ignored while a switch is running). */
  goTo(id: string, spawnId?: string): void;
}
export interface StillPose { eye: THREE.Vector3; target: THREE.Vector3; feet: THREE.Vector3 }
export interface GameScene {
  readonly id: string; readonly scene: THREE.Scene; readonly physics: PhysicsWorld;
  load(ctx: SceneContext, spawnId?: string): Promise<void>;
  getSpawn(spawnId?: string): SpawnPoint;
  update(frame: FrameContext): void;
  dispose(): void;
  /** Things the crosshair can pick (Task 3 defines Interactable). */
  readonly interactables?: readonly Interactable[];
  /** Fixed camera for ?still=1. */
  stillPose?(): StillPose;
  /** Console hooks for ?debug=1; installed on enter, removed when the scene is left. */
  debugHooks?(player: PlayerController): Record<string, unknown>;
}
// src/ui/debugHooks.ts
export class DebugHooks { constructor(target: Record<string, unknown>); install(hooks: Record<string, unknown>): void; clear(): void }
// src/core/params.ts  —  parseParams 结果新增 scene: string（缺省 'grassland'）
```

`GameScene.playerPosition` 删除，场景从 `frame.player` 读取玩家位置。`Interactable` 类型在 Task 3 才有：本任务先在 `src/interact/Interactable.ts` 里建好接口（内容见 Task 3 的 Interfaces），Task 3 再实现系统。

- [ ] **Step 1: 写失败的测试**

```ts
// tests/core/sceneManager.test.ts
test('goTo passes the spawn id to load and to getSpawn', async () => {
  // 假场景记录 load(ctx, spawnId) 和 getSpawn(spawnId) 收到的参数
  await manager.goTo('a', 'castle-exit');
  expect(loadSpawnIds).toEqual(['castle-exit']);
  expect(getSpawnIds).toEqual(['castle-exit']);
});
// tests/core/params.test.ts
test('scene param defaults to grassland and passes other ids through', () => {
  expect(parseParams('').scene).toBe('grassland');
  expect(parseParams('?scene=interior').scene).toBe('interior');
});
// tests/ui/debugHooks.test.ts
test('installing a new set removes the previous keys', () => {
  const target: Record<string, unknown> = {};
  const hooks = new DebugHooks(target);
  hooks.install({ __castle: 1, __teleport: 2 });
  hooks.install({ __goRoom: 3 });
  expect(Object.keys(target)).toEqual(['__goRoom']);
  hooks.clear();
  expect(Object.keys(target)).toEqual([]);
});
// tests/scenes/grasslandScene.test.ts
test('update reads the player position from the frame context', async () => {
  // load 后调用 update({ dt, elapsed, player: new Vector3(40, h, 10), camera })，
  // 断言阴影中心跟到 (40, 10) 附近（沿用原测试 'update re-centres the shadow on the player' 的断言，改成新签名）
});
test('stillPose returns the castle view used by ?still=1', async () => {
  const pose = scene.stillPose!();
  expect(pose.feet.y).toBeCloseTo(heightAt(pose.feet.x, pose.feet.z), 5);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/core tests/ui/debugHooks.test.ts tests/scenes/grasslandScene.test.ts`
Expected: FAIL（`load` 没收到 spawnId；`scene` 参数、`DebugHooks`、`stillPose` 不存在）

- [ ] **Step 3: 实现**

- `SceneManager.goTo(id, spawnId)` 调用 `next.load(context, spawnId)`。
- `parseParams` 增加 `scene`（原样返回字符串，空则 `'grassland'`）。`main.ts` 启动时 `goTo(params.scene)`；未注册的编号回退到 `'grassland'` 并 `console.warn`。
- `main.ts`：
  - 构造 `SceneContext` 时加 `goTo: (id, spawnId) => { void manager.goTo(id, spawnId).catch(console.error); }`。
  - 每帧复用一个 `FrameContext` 对象。普通模式下 `player` 指向 `player.position`；静帧模式下指向 `stillPose().feet`。
  - `manager.busy` 期间传给 `player.update` 的 `enabled` 为 `false`。
  - `onEnter` 里静帧模式用 `scene.stillPose?.()` 设相机；调试模式用 `DebugHooks.install(scene.debugHooks?.(player) ?? {})`，所以离开草原后旧钩子会被移除。
  - 删除 `main.ts` 对 `heightAt` 和 `GrasslandScene` 的引用。
- `GrasslandScene`：
  - `update(frame)` 用 `frame.player` 替代 `playerPosition`。
  - `stillPose()` 用 `stillCameraPose(heightAt)`，`feet` 是相机脚下的地面点。
  - `debugHooks(player)` 返回原来 `main.ts` 里的 `__castle`、`__player`、`__teleport`、`__toCastle`。
  - `load(ctx, spawnId)` 在建好城堡之后，围绕 `getSpawn(spawnId).position` 预填充草，并把阴影跟随到那里。
- `still.ts` 的 `stillCameraPose` 增加返回 `feet`。

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过（旧测试改成新签名后仍然覆盖原来的行为）

- [ ] **Step 5: 浏览器检查（控制者做）**

`http://localhost:5173/?debug=1`：草原正常，城堡照常走，`__toCastle()` 和 `__teleport` 可用。`?still=1`：静帧画面和以前一样。

- [ ] **Step 6: 提交并推送**

```bash
git add src/core src/main.ts src/ui src/interact/Interactable.ts src/scenes/grassland/GrasslandScene.ts tests
git commit -m "refactor: frame context, spawn ids into load, scene-owned still pose and debug hooks"
git push -u origin feat/plan3-castle-interior
```

---

### Task 2: 预编译对准合成器的渲染目标，加超时，预热后期通道

**Files:**
- Modify: `src/render/precompile.ts`, `src/render/PostFX.ts`, `src/core/GameScene.ts`（`SceneContext` 加一个字段）, `src/main.ts`, 各场景 `load` 里的 `precompile` 调用
- Test: `tests/render/precompile.test.ts`（新建）, `tests/render/postfx.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `SceneContext`。
- Produces:

```ts
// src/render/precompile.ts
export const PRECOMPILE_TIMEOUT_MS = 4000;
export function precompile(renderer, scene: THREE.Scene, camera: THREE.Camera,
  target?: THREE.WebGLRenderTarget | null): Promise<void>;
// src/core/GameScene.ts  SceneContext 新增：
//   /** The composer's scene target: shaders compiled against it match what is actually rendered. */
//   renderTarget: THREE.WebGLRenderTarget | null;
// src/render/PostFX.ts
//   get sceneTarget(): THREE.WebGLRenderTarget;   // composer.renderTarget1
//   warmUp(): void;   // renders one frame of an empty scene so the bloom/grade/output programs compile
```

原因：场景实际渲染进合成器的线性 HalfFloat 目标，而 `compileAsync` 在没有设置渲染目标时编译的是画布用的 sRGB + ACES 版本，所以第一帧仍会现场编译。

- [ ] **Step 1: 写失败的测试**

```ts
test('precompile compiles against the given target and restores the previous one', async () => {
  // 假 renderer：记录 setRenderTarget 调用顺序，以及 compileAsync 调用时 getRenderTarget() 的值
  await precompile(fake, scene, camera, target);
  expect(targetDuringCompile).toBe(target);
  expect(fake.getRenderTarget()).toBe(previous);
});
test('precompile gives up after the timeout when compileAsync never resolves', async () => {
  vi.useFakeTimers();
  const p = precompile(neverResolves, scene, camera, target);
  await vi.advanceTimersByTimeAsync(PRECOMPILE_TIMEOUT_MS + 1);
  await expect(p).resolves.toBeUndefined();
  expect(neverResolves.getRenderTarget()).toBe(previous);
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/render/precompile.test.ts`
Expected: FAIL（`target` 参数不存在，没有超时）

- [ ] **Step 3: 实现**

`precompile` 先 `setRenderTarget(target)`，再在 `compileAsync` 和超时之间用 `Promise.race` 等待，最后在 `finally` 里恢复原来的渲染目标。它不抛错，超时就打印 `console.warn`。`main.ts` 把 `postfx.sceneTarget` 放进 `SceneContext`，并在第一次 `goTo` 之前调用 `postfx.warmUp()`（这时淡出层不透明，看不到）。

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过

- [ ] **Step 5: 浏览器检查（控制者做）**

`?debug=1` 刷新几次：调试面板上的 “Worst frame” 不比 Task 1 时差；控制台没有新的警告。

- [ ] **Step 6: 提交并推送**

```bash
git add src/render src/core/GameScene.ts src/main.ts src/scenes tests/render
git commit -m "perf: precompile against the composer target with a timeout; warm up post passes at boot"
git push
```

---

### Task 3: 互动系统

**Files:**
- Create: `src/interact/InteractionSystem.ts`, `src/interact/behaviours.ts`
- Modify: `src/interact/Interactable.ts`, `src/core/Input.ts`, `src/ui/Hud.ts`, `src/physics/PhysicsWorld.ts`, `src/config.ts`（`INTERACT`）, `src/main.ts`
- Test: `tests/interact/interactionSystem.test.ts`, `tests/interact/behaviours.test.ts`, `tests/core/input.test.ts`, `tests/ui/prompt.test.ts`, `tests/physics/physicsWorld.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `GameScene.interactables`、`FrameContext`。
- Produces:

```ts
// src/interact/Interactable.ts
export interface Interactable {
  /** Meshes under this object are hit-tested (recursive). They must own their materials. */
  readonly object: THREE.Object3D;
  /** Prompt text without the key, e.g. '添柴'; null = not interactable now (no highlight, no prompt). */
  prompt(): string | null;
  interact(): void;
  /** Overrides INTERACT.reach (metres from the camera). */
  readonly reach?: number;
}
// src/interact/InteractionSystem.ts
export class InteractionSystem {
  constructor(hud: { setPrompt(text: string | null): void });
  /** Picks, highlights, prompts; calls interact() when `pressed`. Returns the picked item. */
  update(camera: THREE.Camera, physics: PhysicsWorld | null, items: readonly Interactable[],
    pressed: boolean, enabled: boolean): Interactable | null;
  /** Drops the highlight and the prompt (scene switch, pause). */
  clear(): void;
}
// src/interact/behaviours.ts
export class Toggle { constructor(duration: number, open?: boolean); readonly open: boolean;
  /** Eased progress 0 (closed) .. 1 (open). */ readonly t: number; readonly moving: boolean;
  toggle(): void; update(dt: number): void }
export class Spinner { constructor(damping: number); angle: number; velocity: number;
  kick(velocity: number): void; update(dt: number): void }
export class Swing { constructor(frequencyHz: number, damping: number); angle: number;
  kick(angularVelocity: number): void; update(dt: number): void }
export class Pulse { constructor(duration: number); /** 0 -> 1 -> 0 over duration */ readonly t: number;
  trigger(): void; update(dt: number): void }
// src/core/Input.ts
//   consumeInteract(): boolean   // true once per E keydown (repeats ignored) or left mousedown while locked
// src/ui/Hud.ts
//   setPrompt(text: string | null): void   // shows 'E ' + text just below the crosshair
// src/physics/PhysicsWorld.ts
//   castRay(origin: Vector3Like, dir: Vector3Like, maxDist: number): number | null   // excludes the player collider
```

挑选规则：
- 从相机中心沿视线发射线，只考虑 `prompt() !== null` 的物件，取命中距离最近、且距离不超过 `reach ?? INTERACT.reach` 的那个。
- 遮挡判断：如果 `physics.castRay` 在比物件命中距离近 `INTERACT.occlusionSlack` 以上的地方先撞到东西，算作被挡住。
- 高亮：把被选中物件所有 `MeshToonMaterial` 的 `emissive` 设为 `INTERACT.highlightColor`，`emissiveIntensity` 设为 `INTERACT.highlightIntensity`；取消高亮时恢复原值。
- 暂停时（`enabled === false`）不高亮、不提示，按键也不触发。

- [ ] **Step 1: 写失败的测试**

```ts
// tests/interact/interactionSystem.test.ts（jsdom 不需要；用真实 Rapier，参照 tests/physics 的 initPhysics 用法）
test('picks the nearest item within reach and calls interact when pressed', () => {
  // 相机在原点朝 -Z；A 在 z=-1.5，B 在 z=-2.0，C 在 z=-3.0（超出 2.5）
  expect(sys.update(camera, physics, [B, A, C], false, true)).toBe(A);
  expect(prompts.at(-1)).toBe('翻开书');
  sys.update(camera, physics, [B, A, C], true, true);
  expect(A.calls).toBe(1);
});
test('occluded items are not picked', () => {
  physics.addBox({ x: 0, y: 0, z: -1 }, { x: 1, y: 1, z: 0.05 }); // 墙挡在物件前面
  expect(sys.update(camera, physics, [A], true, true)).toBeNull();
  expect(A.calls).toBe(0);
  expect(prompts.at(-1)).toBeNull();
});
test('an item whose own collider sits at the hit point is still picked', () => {
  physics.addBox({ x: 0, y: 0, z: -1.6 }, { x: 0.3, y: 0.3, z: 0.1 }); // 物件自己的碰撞体
  expect(sys.update(camera, physics, [A], false, true)).toBe(A);
});
test('highlight is applied to the picked item and restored when it is left', () => {
  sys.update(camera, physics, [A], false, true);
  expect(matOf(A).emissiveIntensity).toBeCloseTo(INTERACT.highlightIntensity);
  sys.update(camera, physics, [], false, true);
  expect(matOf(A).emissiveIntensity).toBe(originalIntensity);
});
test('nothing happens while disabled', () => {
  expect(sys.update(camera, physics, [A], true, false)).toBeNull();
  expect(A.calls).toBe(0);
});
test('items whose prompt is null are skipped', () => {
  A.promptText = null; // A 更近但暂时不能互动
  expect(sys.update(camera, physics, [A, B], true, true)).toBe(B);
  expect(A.calls).toBe(0);
});

// tests/interact/behaviours.test.ts
test('Toggle eases from 0 to 1 in its duration and reverses mid-way without a jump', () => {
  const t = new Toggle(0.5); t.toggle();
  for (let i = 0; i < 15; i++) t.update(1 / 60);
  const mid = t.t; t.toggle(); t.update(1 / 60);
  expect(Math.abs(t.t - mid)).toBeLessThan(0.1);
  for (let i = 0; i < 60; i++) t.update(1 / 60);
  expect(t.t).toBe(0);
});
test('Spinner slows down to rest', () => { /* kick(6)，10 秒后 |velocity| < 0.01 */ });
test('Swing returns to rest and never gains energy, even at dt = 0.1', () => { /* 振幅单调不增 */ });
test('Pulse goes up and back to zero', () => { /* 峰值约 1，结束后 t = 0 */ });

// tests/core/input.test.ts
test('consumeInteract fires once per E press and ignores key repeat', () => { /* keydown E, keydown E(repeat), consume x2 → true,false */ });
test('a left click counts only while the pointer is locked', () => { /* 未锁定 mousedown → false */ });

// tests/ui/prompt.test.ts  (jsdom)
test('setPrompt shows the key and text, null hides it', () => { /* 'E 添柴' */ });
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/interact tests/core/input.test.ts tests/ui/prompt.test.ts`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现**

- `InteractionSystem` 复用一个 `THREE.Raycaster` 和临时向量，每帧不分配新对象。
- `Swing` 用半隐式欧拉积分阻尼谐振子，保证 dt = 0.1 时也稳定。
- `Input` 在 `keydown` 里用 `e.repeat` 过滤重复，在 `mousedown`（`button === 0` 且已锁定）里置位。
- `Hud` 的暂停文字改为 `点击继续 · WASD 移动 · Shift 奔跑 · 空格 跳跃 · E 互动 · Esc 暂停`。
- `main.ts`：在 `scene.update` 之后调用 `interaction.update(camera, cur.physics, cur.interactables ?? [], input.consumeInteract(), input.locked && !manager.busy)`；`onEnter` 和暂停时调用 `interaction.clear()`。

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过

- [ ] **Step 5: 提交并推送**

```bash
git add src/interact src/core/Input.ts src/ui/Hud.ts src/physics/PhysicsWorld.ts src/config.ts src/main.ts tests
git commit -m "feat: crosshair interaction system with highlight, prompt and occlusion"
git push
```

---

### Task 4: 城堡内部骨架

**Files:**
- Create: `src/scenes/interior/layout.ts`, `src/scenes/interior/backdrop.ts`, `src/scenes/interior/InteriorScene.ts`
- Modify: `src/config.ts`（`INTERIOR`）, `src/main.ts`（注册 `'interior'`）
- Test: `tests/scenes/interior/layout.test.ts`, `tests/scenes/interior/interiorScene.test.ts`

**Interfaces:**
- Consumes: Task 1 的框架，Task 2 的 `precompile(…, ctx.renderTarget)`，Task 3 的 `Interactable` 与 `Toggle`。
- Produces:

```ts
// src/scenes/interior/layout.ts
export type RoomId = 'hall' | 'study' | 'bedroom' | 'terrace';
export interface Box { center: [number, number, number]; size: [number, number, number]; rotY?: number; tiltX?: number }
export interface Layout {
  /** Visible shell pieces (floors, walls with openings, ceilings, stairs) with a palette colour each. */
  shell: Array<Box & { color: number }>;
  /** Physics boxes: shell, stair ramps (tilted, under the visible steps), window blockers, railing guards. */
  colliders: Box[];
  rooms: Record<RoomId, { center: [number, number, number]; floorY: number }>;
  /** Waypoints from the front-door spawn to each room centre (used by the walk test and __goRoom). */
  paths: Record<RoomId, Array<[number, number, number]>>;
  frontDoor: { position: [number, number, number]; yaw: number }; // inside face of the front door
  windows: Array<Box>;   // openings that look out at the backdrop
}
export function createLayout(): Layout;
// src/scenes/interior/backdrop.ts
export function createBackdrop(): { group: THREE.Group; dispose(): void };
// src/scenes/interior/InteriorScene.ts
export class InteriorScene implements GameScene {
  readonly id = 'interior';
  getSpawn(spawnId?: string): SpawnPoint;   // 'front-door'（默认）：门内 1.5 米，面朝大厅
  /** Rooms add their interactables through this during load (Tasks 6–7). */
  addInteractable(item: Interactable): void;
}
```

布局要求（具体坐标由实现者在 `layout.ts` 里定，数值取 `INTERIOR`）：
- **大厅**：一楼，宽 14 米、深 10 米、高 4.5 米。正门在 +Z 墙正中，玩家进门面朝 −Z。
- **二楼**：楼面高 `upperFloorY` 4.8 米，有书房和卧室（各宽 7 米、深 6 米、高 3.6 米），以及连接两者和楼梯的走廊。
- **屋顶平台**：楼面高 `terraceY` 9.0 米，宽 8 米、深 6 米，四周栏杆高 1.1 米。从二楼走廊再上一段楼梯到达。
- **楼梯**：
  - 看得见的是一级级台阶，脚下实际是一块倾斜的碰撞板，坡度不超过 `stairMaxSlopeDeg` 33°，走起来不颠。
  - 楼梯宽度至少 `stairWidth` 1.6 米。
  - 楼梯上方净空至少 `headroom` 2.3 米，楼板在楼梯上方开洞。
- **门洞**：宽度至少 `doorWidth` 1.2 米，高度至少 `headroom`。
- **窗户**：开洞看出去是远景，洞里有看不见的碰撞体挡住玩家。
- **屋顶平台的护栏**：栏杆碰撞体之上再加一层看不见的碰撞体，总高 3 米，玩家跳不出去。
- **外观**：屋顶平台周围要能看到这座房子自己的屋顶、烟囱和小塔（简单的上色几何体），不能是悬空的一块平板。

渲染要求：
- 所有静态外壳按房间合并成带顶点色的网格，每个房间一个，各加一层描边。
- 灯光：
  - 半球光，暖色、偏暗。
  - 一盏下午阳光方向光，从窗户斜照进来；它是唯一投射阴影的灯，阴影视锥只罩住这座房子。
  - 壁炉、台灯、床头灯的点光源由 Task 6、7 的房间模块创建并在 `load` 里加入场景，`castShadow = false`；之后只改 `intensity`。
- 远景：
  - 复用草原的 `createSky()`，外加两三圈远山剪影环和一块草绿色地面圆盘（在楼面以下约 20 米）。
  - 再加几朵 `createClouds` 生成的云，不调用 `update`，窗外是静止的（spec §5.5）。
- 雾：用远山的颜色收边，近处不受影响。
- 正门（室内一侧）：本任务先做成门扇加 `Toggle` 动画的互动物件，提示 `出门`。按下后门扇用 `INTERIOR.doorSwingTime` 打开，开到底时调用 `ctx.goTo('grassland', 'castle-exit')`；门在打开过程中 `prompt()` 返回 `null`，所以只会触发一次。
- 调试钩子：`__goRoom(id)` 把玩家传送到房间中心。
- 静帧姿态：站在大厅门口看向壁炉一侧。

- [ ] **Step 1: 写失败的测试**

```ts
// tests/scenes/interior/layout.test.ts
test('stair ramps are walkable', () => {
  for (const c of createLayout().colliders.filter((c) => c.tiltX))
    expect(Math.abs(c.tiltX!) * 180 / Math.PI).toBeLessThanOrEqual(INTERIOR.stairMaxSlopeDeg);
});
test('every room path starts at the front-door spawn and ends inside its room', () => { /* ... */ });

// tests/scenes/interior/interiorScene.test.ts（真实 Rapier + 真实 PlayerController）
test('the player can walk from the front door to every room', async () => {
  // 从 getSpawn('front-door') 出发，按 layout.paths[room] 逐个路点：每帧把 yaw 转向下一个路点、前进，
  // 每个路点限时 (距离 / walkSpeed) * 2 + 2 秒；到达距离 < 0.6 米算通过。
  for (const room of ['hall', 'study', 'bedroom', 'terrace'] as const) {
    const end = walkPath(scene, player, layout.paths[room]);
    expect(end.distanceTo(vec(layout.rooms[room].center))).toBeLessThan(1.0);
    expect(Math.abs(end.y - layout.rooms[room].floorY)).toBeLessThan(0.1);
  }
});
test('the terrace railing holds a jumping player', async () => {
  // 在平台上贴着栏杆朝外，一直按前进 + 跳跃 5 秒：脚始终在平台楼面附近，水平位置不越过栏杆
});
test('the spawn is on the floor and not inside a collider', async () => {
  // attach 到 'front-door' 后站 2 秒：脚的高度在 0 ± 0.05，水平位移 < 0.05
});
test('the inside front door starts exactly one transition', async () => {
  // 用记录型 ctx.goTo；interact() 连按三次，更新 doorSwingTime + 0.2 秒
  expect(goToCalls).toEqual([['grassland', 'castle-exit']]);
});
test('stays within the draw-call and triangle budget', async () => {
  // 统计 scene 里可见网格（加描边）的数量 <= INTERIOR.maxDrawCalls；三角形总数 <= INTERIOR.maxTriangles
});
test('dispose frees geometries, materials and the physics world', async () => { /* 参照 grasslandScene.test.ts 的同名测试 */ });
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/scenes/interior`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `layout.ts`、`backdrop.ts`、`InteriorScene.ts`，在 `main.ts` 注册 `'interior'`**

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过

- [ ] **Step 5: 浏览器检查（控制者做）**

打开 `http://localhost:5173/?scene=interior&debug=1`：
- 大厅、楼梯、二楼、屋顶平台都在。
- 窗外看到天空、远山和草地，屋顶平台能俯瞰草原。
- 色阶、描边和纸纹与草原一致。
- 用 `__goRoom` 逐个房间看；绘制调用 ≤ 220；没有阴影瑕疵；控制台干净。

- [ ] **Step 6: 提交并推送**

```bash
git add src/scenes/interior src/config.ts src/main.ts tests/scenes/interior
git commit -m "feat: castle interior shell with stairs, terrace, painted backdrop and exit door"
git push
```

---

### Task 5: 草原正门进出

**Files:**
- Modify: `src/scenes/grassland/castle/model.ts`, `src/scenes/grassland/castle/Castle.ts`, `src/scenes/grassland/GrasslandScene.ts`
- Test: `tests/scenes/castle/castle.test.ts`, `tests/scenes/castle/model.test.ts`, `tests/scenes/grasslandScene.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `ctx.goTo` 和 `load(ctx, spawnId)`，Task 3 的 `Interactable` 和 `Toggle`，Task 4 注册的 `'interior'`。
- Produces:

```ts
// model.ts：门扇从合并网格里拆出来，铰链在门的左边缘（局部 -X），挂在 root 下
//   doorLeaf: THREE.Object3D   // 绕局部 y 轴转开；带自己的材质和描边
// Castle.ts
//   porchSpawn(): SpawnPoint | null   // 停靠时：门廊上、门前 1.2 米，面朝外（yaw = 城堡 yaw）；否则 null
//   readonly door: Interactable        // 停靠时 prompt 为 '进入城堡'，否则 null
//   onEnter?: () => void               // 门开到底时调用（GrasslandScene 接到 ctx.goTo('interior', 'front-door')）
// GrasslandScene
//   getSpawn('castle-exit') → castle.porchSpawn()，城堡没停靠时回退到默认出生点
//   interactables → [castle.door]
```

决定（来自计划 2 终审第 3 条）：从内部出来时，玩家站在**门廊上、面朝外**，而不是站在台阶下面朝门。门是按键互动的，不是走进去就触发，所以出生在门前不会被立刻送回去。

- [ ] **Step 1: 写失败的测试**

```ts
// tests/scenes/castle/castle.test.ts
test('dock, dispose, rebuild gives the same porch spawn and stair flight', () => {
  // 斜坡地形上：玩家靠近 → 城堡停靠；记下 porchSpawn() 和 stairFlight；dispose；
  // 用同一个 state 对象重建：porchSpawn 位置误差 < 1e-6、yaw 相同；台阶级数和级高相同
});
test('returning from the interior puts the player on the porch facing out', () => {
  // 重建后的城堡 + 真实 PlayerController 从 porchSpawn 出发：站 3 秒，脚离门廊楼面 < 0.1 米且没有掉下；
  // 再按前进 8 秒：玩家沿台阶走到地面，最后脚离地面 < 一级台阶高度；整个过程朝向一直是离开城堡的方向
});
test('the front door is offered only while docked', () => {
  // 行走时 door.prompt() === null；停靠后 === '进入城堡'
});
test('the front door starts exactly one transition', () => {
  // 停靠后连按三次 interact()，推进 INTERIOR.doorSwingTime + 0.2 秒：onEnter 只被调用一次
});
// tests/scenes/castle/model.test.ts
test('the door leaf is separate, hinged at its edge, and the castle stays within budget', () => {
  // doorLeaf 绕 y 转 90° 后门扇中心移到铰链一侧；castle.drawCalls() <= CASTLE.maxDrawCalls
});
// tests/scenes/grasslandScene.test.ts
test('castle-exit spawn falls back to the default spawn when the castle is not docked', async () => { /* ... */ });
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/scenes/castle tests/scenes/grasslandScene.test.ts`
Expected: FAIL（`porchSpawn`、`door`、`doorLeaf` 不存在）

- [ ] **Step 3: 实现**

门扇的局部变换在城堡停靠时由 `Toggle.t` 驱动，转 90°；城堡行走时门保持关闭。`GrasslandScene.load` 里把 `castle.onEnter` 接到 `ctx.goTo('interior', 'front-door')`。

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过

- [ ] **Step 5: 浏览器检查（控制者做）**

`?debug=1`，用 `__toCastle()` 走上台阶：
- 门高亮，提示 `E 进入城堡`。
- 按 E：门推开，画面淡出，进入大厅，面朝大厅。
- 回到正门按 E：淡出后回到草原，站在门廊上面朝外，城堡还停着。
- 走下台阶，离开 45 米：城堡收起台阶继续走。

- [ ] **Step 6: 提交并推送**

```bash
git add src/scenes/grassland tests/scenes
git commit -m "feat: enter the castle through its front door and come back out onto the porch"
git push
```

---

### Task 6: 大厅陈设与互动

**Files:**
- Create: `src/scenes/interior/hall.ts`, `src/scenes/interior/magicDoorState.ts`
- Modify: `src/scenes/interior/InteriorScene.ts`
- Test: `tests/scenes/interior/hall.test.ts`

**Interfaces:**
- Consumes: Task 3 的行为类，Task 4 的 `InteriorScene.addInteractable` 和布局。
- Produces:

```ts
// src/scenes/interior/magicDoorState.ts（计划 4 读取它来预加载世界）
export const WORLD_DIAL = [
  { id: 'seaside', name: '海边小镇', color: 0x3fa7a0 },
  { id: 'starlake', name: '星空下的湖', color: 0x4b4a9e },
  { id: 'raingarden', name: '雨中花园', color: 0x5f9e4f },
  { id: 'snowpeak', name: '雪山山顶', color: 0xe8eef2 },
] as const;
export const magicDoorState: { dial: number } = { dial: 0 };
// src/scenes/interior/hall.ts
export function createHall(layout: Layout): { group: THREE.Group; interactables: Interactable[];
  lights: THREE.Light[]; update(dt: number, elapsed: number): void; dispose(): void };
export const FIRE = { maxLevel: 3, decaySeconds: 40, intensityPerLevel: [0, 6, 10, 15] };
```

大厅物件清单。下表“提示文字”一列的写法：`A / B` 表示物件关着时显示 A，开着时显示 B；只有一项的始终显示这一项。

| 物件 | 行为 | 提示文字 |
|---|---|---|
| 壁炉（魔法火焰） | 火力 +1，最多 3 级；每过 `FIRE.decaySeconds` 降一级，最低 1 级；火焰变大、火光变亮 | `添柴`（3 级时 `火很旺了`，仍可按但不再加） |
| 正门 | Task 4 已完成 | `出门` |
| 颜色转盘（魔法门旁） | 转到下一格（`Toggle` 风格缓动 90°），`magicDoorState.dial` 加 1 并取模；门楣上的小宝石换成选中世界的颜色 | `转动转盘` |
| 桌上的书 | 封面翻开 160° | `翻开书` / `合上书` |
| 挂着的铜锅（三只） | 被碰的那只摆起来，相邻的轻轻跟着晃 | `碰一下铜锅` |
| 炉边的锅 | 锅盖抬起并倾斜，冒出几团热气 | `掀开锅盖` / `盖上锅盖` |
| 椅子 | 往外拉 0.5 米（没有碰撞体） | `拉开椅子` / `推回椅子` |
| 墙上的挂钟 | 钟摆被拨动后摆动，慢慢停下 | `拨一下钟摆` |

此外再放一批不能互动的杂物，让大厅看起来有人住：锅碗、成摞的书、篮子、挂着的干草药、地毯。魔法门本身做成一扇关着的木门，带黄铜框和门楣宝石，在本计划里不能互动。火焰用几片叠加混合的火焰面片，加闪烁着色器，是一团普通的魔法火，没有脸。

- [ ] **Step 1: 写失败的测试**

```ts
test('the hall has between 5 and 10 interactables', () => {
  expect(hall.interactables.length).toBeGreaterThanOrEqual(5);
  expect(hall.interactables.length).toBeLessThanOrEqual(10);
});
test('fire levels change only light intensity', () => {
  const before = lightSnapshot(scene); // [type, visible] 列表
  fire.interact(); hall.update(0.1, 0.1);
  expect(lightSnapshot(scene)).toEqual(before);
  expect(fireLight.intensity).toBeGreaterThan(FIRE.intensityPerLevel[1]);
});
test('the fire burns down one level per decay period but never goes out', () => { /* 推进 3*decaySeconds → level 1 */ });
test('the dial cycles through the four worlds', () => {
  for (let i = 0; i < 4; i++) dial.interact();
  expect(magicDoorState.dial).toBe(0);
});
test('toggle prompts flip after interacting', () => { /* 书：'翻开书' → interact + 推进 → '合上书' */ });
test('every interactable mesh owns its material', () => {
  // 每个互动物件下的网格材质，不出现在其他任何物件或静态网格上
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/scenes/interior/hall.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 `hall.ts` 和 `magicDoorState.ts`，在 `InteriorScene.load` 里接入**

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过（内部场景的绘制调用预算测试仍然通过）

- [ ] **Step 5: 浏览器检查（控制者做）**

`?scene=interior&debug=1`：
- 每个物件都能对准、高亮、出提示，按 E 有对应动画。
- 添柴后火变大、屋里变亮，慢慢回落；添柴时没有卡顿（看 Worst frame）。
- 转盘转动、宝石变色。
- 大厅看起来温暖杂乱、有人住。

- [ ] **Step 6: 提交并推送**

```bash
git add src/scenes/interior tests/scenes/interior
git commit -m "feat: hall furnishings with fireplace, colour dial and interactable objects"
git push
```

---

### Task 7: 书房、卧室、屋顶平台

**Files:**
- Create: `src/scenes/interior/study.ts`, `src/scenes/interior/bedroom.ts`, `src/scenes/interior/terrace.ts`
- Modify: `src/scenes/interior/InteriorScene.ts`
- Test: `tests/scenes/interior/rooms.test.ts`

**Interfaces:**
- Consumes: 同 Task 6。
- Produces: `createStudy(layout)`、`createBedroom(layout)`、`createTerrace(layout)`，返回结构与 `createHall` 相同。

物件清单（提示文字的写法同 Task 6）：

| 房间 | 物件 | 行为 | 提示文字 |
|---|---|---|---|
| 书房 | 地球仪 | `Spinner` | `转动地球仪` |
| 书房 | 书架上的一本书 | 抽出 0.25 米并略倾斜 | `抽出书` / `放回书` |
| 书房 | 墙上的星图 | 卷轴展开（沿 y 缩放） | `展开星图` / `卷起星图` |
| 书房 | 书桌抽屉 | 滑出 0.35 米 | `打开抽屉` / `关上抽屉` |
| 书房 | 台灯 | 点光源 `intensity` 在 0 和亮度之间切换，灯泡发光 | `开灯` / `关灯` |
| 书房 | 黄铜天球仪 | 几层圆环各自 `Spinner`，转速不同 | `拨动天球仪` |
| 卧室 | 窗帘（两片） | 向两边收拢 | `拉开窗帘` / `拉上窗帘` |
| 卧室 | 床头灯 | 同台灯 | `开灯` / `关灯` |
| 卧室 | 窗边的风铃 | 几片挂件各自 `Swing`，相位错开 | `碰一下风铃` |
| 卧室 | 衣柜门 | 门扇转开 100° | `打开衣柜` / `关上衣柜` |
| 卧室 | 床头柜抽屉 | 滑出 0.3 米 | `打开抽屉` / `关上抽屉` |
| 卧室 | 枕头 | `Pulse` 压扁再弹回 | `拍拍枕头` |
| 平台 | 黄铜望远镜 | 绕竖轴 `Spinner` | `转动望远镜` |
| 平台 | 风向标 | `Spinner` | `拨动风向标` |
| 平台 | 盆栽 | `Swing` | `碰一下盆栽` |
| 平台 | 小旗 | `Swing` | `摇一摇小旗` |
| 平台 | 挂着的铜铃 | `Swing` | `敲一下铜铃` |

卧室的窗户要能看到草原远景。每个房间再放一些不能互动的杂物：书房里的成摞书、卷轴、墨水瓶，卧室里的地毯、挂饰、衣帽架，平台上的木箱、长椅。

- [ ] **Step 1: 写失败的测试**

```ts
test.each(['study', 'bedroom', 'terrace'])('%s has between 5 and 10 interactables', (room) => { /* ... */ });
test('lamps toggle by intensity only', () => {
  const before = lightSnapshot(scene);
  lamp.interact(); step(0.5);
  expect(lightSnapshot(scene)).toEqual(before);
  expect(lampLight.intensity).toBe(0); // 初始为开，按一次关
});
test('every interactable is reachable: some floor point within reach sees it unoccluded', () => {
  // 对每个物件，在所在房间地面上采样站位（眼高 1.6），至少有一个站位用 InteractionSystem 能挑中它
});
test('the whole interior stays within the draw-call and triangle budget', () => { /* 同 Task 4，在加满物件之后 */ });
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/scenes/interior/rooms.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现三个房间，在 `InteriorScene.load` 里接入**

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过

- [ ] **Step 5: 浏览器检查（控制者做，整条路线）**

从 `http://localhost:5173/?debug=1` 出发：
- 草原 → 走上门廊 → 按 E 进城堡 → 逐个房间试每个物件 → 上屋顶平台看草原 → 回大厅转转盘 → 出门回到门廊 → 走开，城堡继续走。
- 记录每个房间的绘制调用和 Worst frame。
- 控制台干净。
- 静帧模式 `?scene=interior&still=1` 正常。

- [ ] **Step 6: 提交并推送**

```bash
git add src/scenes/interior tests/scenes/interior
git commit -m "feat: study, bedroom and roof terrace with their interactable objects"
git push
```

---

## 留给后续计划的事项

- **计划 4（魔法门）**：读 `magicDoorState.dial` 和 `WORLD_DIAL` 决定预加载哪个世界；给内部加 `'magic-door'` 出生点；魔法门做成互动物件；`SceneManager` 需要同时常驻两个场景（见计划 2 文档里记下的计划 4 事项）。
- **计划 6（打磨）**：互动物件的音效、壁炉的噼啪声；计划 1、2 留下的打磨事项仍然有效。
