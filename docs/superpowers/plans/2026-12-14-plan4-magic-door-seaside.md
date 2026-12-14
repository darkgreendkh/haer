# 计划 4：魔法门、门户渲染与海边小镇 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 玩家在大厅把颜色转盘转到海边小镇，转盘停稳后这个世界在后台加载好；推开魔法门，门框里实时看到午后的海边小镇，走过门槛就到了那里，中间没有淡出和黑屏；小镇里有 5 到 10 个能互动的物件，回程那扇门推开时，门框里能看到温暖的大厅，走回去同样无缝。

**Architecture:**
- `SceneManager` 改成可以同时常驻多个场景：新增后台 `preload`、`release`，以及在门槛处不经过淡入淡出的 `swap`。
- 门户是一套独立的小系统（`src/portal/`）：
  - 纯数学函数负责两扇门之间的坐标换算、斜近裁剪面和穿门判断。
  - `PortalSystem` 每帧把门对面的场景渲染进一张离屏纹理，贴到门洞里一个按屏幕坐标采样的盒子上。玩家走过门槛时，它通知管理器 `swap`。
  - `PortalDoor` 是可复用的门组件：门框、门扇、关门时的碰撞体、门后的小门厅碰撞体、门户表面和互动物件。大厅的魔法门和小镇的回程门都用它。
- 海边小镇是一个新场景 `SeasideScene`，用动态 `import()` 单独打包；`load` 分阶段让出主线程，这样后台预加载时不卡帧。

**Tech Stack:** 沿用前三个计划：Vite 8、TypeScript strict、three 0.187、@dimforge/rapier3d-compat 0.21、simplex-noise 4、vitest 5。

**Spec:** `docs/superpowers/specs/2026-12-13-moving-castle-design.md`（§2 目标与反目标，§3 原创性，§5.1 操作，§5.2 场景连接，§5.4 魔法门，§5.6 门后世界，§5.7 画风，§5.8 里程碑 5，§6 性能）

**范围说明：**
- 本计划覆盖里程碑 5，并消化计划 1、2、3 终审留给计划 4 的事项（见各计划文档末尾“留给后续计划的事项”）。
- 四个世界里只做海边小镇。另外三个世界的转盘格子能选，但门推不开，提示 `这扇门后还什么都没有`；计划 5 补上这三个世界并删掉这句提示。
- 环境音（海浪、海鸥）和互动音效属于计划 6。

**执行约定：** 从 `main` 切出分支 `feat/plan4-magic-door-seaside`。每个任务提交后推送到 `origin`（GitHub：darkgreendkh/haer）。合并进 `main` 由用户决定。提交信息结尾加 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。

## Global Constraints

- **原创性**（spec §3）：
  - 海边小镇是原创的。可以是常见的港口小镇（石板路、彩色房子、小船），但不照搬电影里港口小镇的街道布局、建筑轮廓和标志性场景。
  - 不出现电影角色或类似形象。
  - 魔法门沿用计划 3 的木门、黄铜框和门楣宝石。
- **不导入外部文件**（spec §3）：不导入外部模型和贴图文件，所有几何体由代码生成。
- **画风**（spec §5.7）：沿用计划 3 的做法。
  - 用 `createPaintedMaterial` 和 `addOutline`，描边取物体深色，不用纯黑。
  - 静态物件用 `PieceCollector` 合并成带顶点色的网格。这个类从 `src/scenes/interior/meshUtil.ts` 移到 `src/render/meshUtil.ts`，原路径不再保留。
- **防晕**（spec §2）：
  - 穿过门户时不淡出、不黑屏，相机位置、朝向（yaw 和 pitch）和视野角都连续，不加任何过渡动画。
  - 门户渲染用的虚拟相机和主相机的视野角、长宽比完全相同。
- **内存**（spec §5.4）：
  - 城堡内部在玩家位于城堡或门后世界时一直常驻。
  - 门后世界同一时间最多常驻一个：转盘换格就释放旧世界。
  - 从正门回草原时，内部和常驻的世界都释放。
  - 草原在进入城堡时释放（现状不变）。
- **性能**（spec §6）：
  - 中端独显 60 帧。
  - 海边小镇自身不超过 220 个绘制调用、60 万个三角形。
  - 门开着时，两边场景（含门户那一遍渲染）合计不超过 440 个绘制调用。
  - 后台预加载期间，`load` 每一段同步执行不超过约 8 毫秒（在浏览器里用调试面板的 Worst frame 检查）。
  - 每个场景只有一盏投射阴影的方向光。
  - 开关灯类互动只改 `intensity` 或材质颜色，不增删灯、不改灯的 `visible`。
- **门户渲染约定**：
  - 渲染目标和合成器一样用线性 HalfFloat 格式，这样已经预编译过的着色器可以直接用，不会现编译。
  - 门户表面只在门开着、在视野里、并且离相机不超过 `PORTAL.maxRenderDistance` 时才渲染。
  - 门户不递归：渲染对面场景时，对面那扇门的门户表面隐藏。
- **门的几何约定**：
  - 所有门户门洞尺寸相同：宽 `PORTAL.doorWidth`，高 `PORTAL.doorHeight`。
  - 门的锚点（`anchor`）只绕 y 轴旋转。锚点在门槛中心、地面高度，局部 +Z 穿过门洞、指向离开本场景的方向。
- **可调数值**：放进 `src/config.ts` 的 `PORTAL` 和 `SEASIDE` 两个新块。
- **坐标约定不变**：y 向上，单位米；`yaw = 0` 朝 −Z，`yaw` 增大向左转。
- **主循环顺序**：`player.update` → `physics.step` → `portals.checkCrossing`（可能 `swap`）→ `scene.update(frame)` → `portals.updateRemote` → `interaction.update` → `portals.render` → `postfx.render`。
- **出生点编号**：内部新增 `'magic-door'`（魔法门内侧 1.5 米，面朝大厅）；小镇 `'magic-door'`（回程门外 1.5 米，面朝小镇），也是小镇的默认出生点。
- **提示文字**：用本计划给出的中文原文。

## Review Focus

1. **转盘连转、刚转完就去推门、或者转盘停在某个世界还没加载完时离开城堡** → 同一时间最多一个世界在加载或常驻；被释放时还在加载的世界，加载完立刻销毁，永远不会变成就绪；门在世界就绪前推不开，提示 `门后的世界正在准备…`。由 Task 1 的 `a scene released while loading is disposed when its load ends and never becomes ready` 和 Task 4 的 `turning the dial releases the old world and preloads the new one only after the dial rests` 覆盖。
2. **斜着、倒退、跳着穿过门，在门槛上来回走，或者贴着门框侧面走过** → 只有从门洞矩形里由近侧走到远侧才切换，一帧最多切换一次；来回走每次都无缝切换，不重生，pitch 不归零。由 Task 2 的 `crossedThreshold` 测试、Task 3 的 `walking back and forth swaps once per crossing and never twice in one frame` 和 Task 5 的 `walking from the hall through the magic door to the seaside and back keeps the view continuous` 覆盖。
3. **贴近门框、或从很斜的角度看门里** → 门里的画面不会被近裁剪面切掉；对面门背后的东西（墙、门厅、房子内部）不出现在门里；透视和门框严丝合缝。由 Task 2 的 `obliqueProjection clips what lies behind the far door and keeps what lies in front` 和 Task 3 Step 5 的浏览器检查覆盖。
4. **门开着时站在门槛上点关门** → 不能关（提示消失），关门的碰撞体不会出现在玩家身上把人卡住。由 Task 4 的 `the door cannot be closed while the player stands in the doorway` 覆盖。
5. **后台加载某个世界失败** → 控制台只报一次错，画面上不出现淡出层或“加载失败”字样，门保持关着，游戏照常能玩，再次转到这个世界会重新尝试。由 Task 1 的 `a failed preload logs once, keeps nothing resident and shows no fader message` 覆盖。

---

## 文件结构

```
src/config.ts                          新增 PORTAL、SEASIDE 块
src/core/GameScene.ts                  SceneContext 增加 preload / isReady / release / has / yieldFrame；GameScene 增加可选 portals；SceneFactory 可返回 Promise
src/core/SceneManager.ts               多场景常驻：preload / isReady / resident / release / swap；goTo 释放其他常驻场景
src/core/yieldFrame.ts                 让出主线程一帧
src/player/PlayerController.ts         transfer()：换物理世界但保持视角和竖直速度
src/render/meshUtil.ts                 PieceCollector、ownedMesh（从 scenes/interior 移来）
src/portal/Portal.ts                   Portal / PortalLink 接口
src/portal/portalMath.ts               两门变换、出生点换算、斜近裁剪面、穿门判断
src/portal/surface.ts                  门洞里的屏幕空间采样盒子
src/portal/PortalSystem.ts             渲染门户、驱动对面场景、检测穿门
src/portal/PortalDoor.ts               可复用的门：门框、门扇、关门碰撞体、门厅碰撞体、门户、互动物件
src/main.ts                            接入 PortalSystem 和 swap；注册 seaside（动态 import）
src/scenes/interior/layout.ts          东墙开门洞；magicDoor 锚点；门厅碰撞体
src/scenes/interior/magicDoor.ts       魔法门：PortalDoor + 按转盘预加载和释放
src/scenes/interior/hall.ts            门扇从静态网格里移出；转盘在门开着时锁住；宝石在准备中时闪烁
src/scenes/interior/InteriorScene.ts   接入魔法门；'magic-door' 出生点；load 分段让出
src/scenes/seaside/layout.ts           小镇地形高度函数、街道、码头、房子位置、边界、路线路点
src/scenes/seaside/sea.ts              海面着色器
src/scenes/seaside/town.ts             房子、街道、码头、远景（静态合并网格）
src/scenes/seaside/props.ts            互动物件与海鸥
src/scenes/seaside/SeasideScene.ts     组装小镇
tests/...                              与上面一一对应
```

新增配置块（Task 2 建 `PORTAL`，Task 5 建 `SEASIDE`；数值是初值，视觉检查时可以调）：

```ts
export const PORTAL = {
  doorWidth: 1.32, doorHeight: 2.4, wallDepth: 0.3,
  openTime: 0.8,            // 门从关到全开的秒数
  preloadDelay: 0.8,        // 转盘停稳多少秒后开始预加载
  surfaceDepth: 0.3,        // 门户盒子伸到门槛后面的深度
  vestibuleDepth: 1.2,      // 门后门厅碰撞体的深度
  closeClearance: 0.8,      // 玩家离门槛不到这个距离时不能关门
  maxRenderDistance: 40,
  rtScale: 0.75, rtSamples: 4,
};
export const SEASIDE = {
  seed: 2024, playableHalfX: 60, playableHalfZ: 45, maxWalkSlopeDeg: 25,
  waveAmplitude: 0.12, gulls: 8,
  maxDrawCalls: 220, maxTriangles: 600_000,
};
```

---

### Task 1: 场景管理器支持多场景常驻和后台预加载

**Files:**
- Modify: `src/core/GameScene.ts`, `src/core/SceneManager.ts`, `src/main.ts`（构造新的 `SceneContext` 字段和 `onSwap`）
- Create: `src/core/yieldFrame.ts`
- Test: `tests/core/sceneManager.test.ts`, `tests/core/yieldFrame.test.ts`

**Interfaces:**
- Consumes: 现有 `SceneManager`、`Fader`、`GameScene`。
- Produces（后面所有任务都依赖）：

```ts
// src/core/GameScene.ts
export type SceneFactory = () => GameScene | Promise<GameScene>;
export interface SceneContext {
  /* 现有：renderer, camera, renderTarget, goTo */
  /** Starts loading `id` in the background (no fade). No-op if it is resident or already loading. */
  preload(id: string): void;
  /** True once `id` has finished loading and is resident. */
  isReady(id: string): boolean;
  /** Disposes `id` if it is resident and not current; cancels a pending load. */
  release(id: string): void;
  has(id: string): boolean;
  /** Resolves on a later macrotask; scenes that may load in the background await it between build stages. */
  yieldFrame(): Promise<void>;
}
export interface GameScene { /* 现有字段 */ readonly portals?: readonly Portal[] }   // Portal 见 Task 2

// src/core/SceneManager.ts
constructor(deps: { fader: Fader; context: SceneContext;
  onEnter(scene: GameScene, spawn: SpawnPoint): void;
  onSwap(scene: GameScene, at: SpawnPoint, portalId: string): void });
preload(id: string): Promise<boolean>;   // true when ready; false if released before ready or failed. Concurrent calls share one load.
isReady(id: string): boolean;
resident(id: string): GameScene | null;  // ready scenes only (current included)
release(id: string): void;
swap(id: string, at: SpawnPoint, portalId: string): boolean;  // false while busy or if id is not ready; old current stays resident
goTo(id: string, spawnId?: string): Promise<boolean>;         // fades; disposes every other resident; enters `id` without reloading if it is already ready

// src/core/yieldFrame.ts
export function yieldFrame(): Promise<void>;   // MessageChannel 宏任务，后台标签页里也会继续
```

`Portal` 类型在 Task 2 才有：本任务先在 `src/portal/Portal.ts` 里建好接口（内容见 Task 2 的 Interfaces），Task 2 再写数学函数。

- [ ] **Step 1: 写失败的测试**

```ts
// tests/core/sceneManager.test.ts（沿用现有的假场景和假 fader）
test('preload loads in the background without fading and shares one load', async () => {
  const [a, b] = [manager.preload('w'), manager.preload('w')];
  expect(await a).toBe(true); expect(await b).toBe(true);
  expect(factoryCalls('w')).toBe(1);
  expect(fader.calls).toEqual([]);           // 没有淡入淡出
  expect(manager.isReady('w')).toBe(true);
  expect(manager.current?.id).not.toBe('w');
});
test('swap enters a ready scene without fading and keeps the old one resident', async () => {
  await manager.goTo('room'); await manager.preload('w');
  expect(manager.swap('w', at, 'magic-door')).toBe(true);
  expect(manager.current?.id).toBe('w');
  expect(manager.resident('room')).not.toBeNull();
  expect(onSwapCalls).toEqual([['w', at, 'magic-door']]);
  expect(fader.calls).toEqual([]);
});
test('swap refuses a scene that is not ready, and refuses while busy', async () => { /* 未 preload → false；goTo 进行中 → false */ });
test('a scene released while loading is disposed when its load ends and never becomes ready', async () => {
  const p = manager.preload('w'); manager.release('w');
  resolveLoad('w');
  expect(await p).toBe(false);
  expect(disposed('w')).toBe(1);
  expect(manager.isReady('w')).toBe(false);
});
test('release never disposes the current scene', async () => { /* goTo('room'); release('room') → 仍是 current，未 dispose */ });
test('goTo disposes every other resident scene, including one still loading', async () => {
  await manager.goTo('room'); await manager.preload('w'); manager.preload('x');
  await manager.goTo('field');
  expect(disposed('room')).toBe(1); expect(disposed('w')).toBe(1);
  resolveLoad('x'); await flush();
  expect(disposed('x')).toBe(1);
});
test('goTo enters a ready resident scene without loading it again', async () => { /* preload('w'); goTo('w') → factoryCalls('w') === 1 */ });
test('a failed preload logs once, keeps nothing resident and shows no fader message', async () => {
  rejectLoad('w', new Error('boom'));
  expect(await manager.preload('w')).toBe(false);
  expect(consoleError).toHaveBeenCalledTimes(1);
  expect(fader.messages).toEqual([]);
  expect(manager.isReady('w')).toBe(false);
  expect(await manager.preload('w')).toBe(true);  // 再试一次会重新加载
});
test('async factories are awaited', async () => { /* register('w', async () => scene) */ });

// tests/core/yieldFrame.test.ts
test('yieldFrame resolves after pending microtasks', async () => { /* 先排一个 Promise.resolve().then 记录 'micro'，await yieldFrame() 后记录 'yield'：顺序为 ['micro', 'yield'] */ });
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/core/sceneManager.test.ts tests/core/yieldFrame.test.ts`
Expected: FAIL（`preload`、`swap`、`release`、`yieldFrame` 不存在）

- [ ] **Step 3: 实现**

- `SceneManager` 用一张表记录每个编号的状态：`loading`（带取消标记和共享的 Promise）或 `ready`。
- `preload` 失败时 `console.error` 一次，把条目删掉，不碰 `fader`。
- `goTo` 原有的淡出、加载失败提示逻辑不变。在淡出之后、加载之前，释放除目标以外的所有常驻和正在加载的场景。
- `main.ts`：`SceneContext` 的新字段直接转给 `manager`（`preload` 的 Promise 用 `void` 丢掉），`yieldFrame` 用 `src/core/yieldFrame.ts`。`onSwap` 本任务先留空实现，Task 3 接上。

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过（现有的 `goTo` 测试不变）

- [ ] **Step 5: 提交并推送**

```bash
git add src/core src/main.ts src/portal/Portal.ts tests/core
git commit -m "feat: scene manager keeps several scenes resident with background preload and swap"
git push -u origin feat/plan4-magic-door-seaside
```

---

### Task 2: 门户数学与玩家换世界

**Files:**
- Create: `src/portal/portalMath.ts`
- Modify: `src/portal/Portal.ts`, `src/player/PlayerController.ts`, `src/config.ts`（`PORTAL`）
- Test: `tests/portal/portalMath.test.ts`, `tests/player/transfer.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `SpawnPoint`。
- Produces:

```ts
// src/portal/Portal.ts
export interface PortalLink { sceneId: string; portalId: string }
export interface Portal {
  readonly id: string;                 // 'magic-door'
  /** Threshold centre on the floor; local +Z points through the doorway, away from this scene. Rotated about Y only. */
  readonly anchor: THREE.Object3D;
  /** Screen-space box filling the doorway (Task 3). PortalSystem sets its texture and visibility. */
  readonly surface: THREE.Mesh;
  /** 0 = shut (nothing to render or cross) .. 1 = fully open. */
  readonly openness: number;
  /** Where the doorway leads right now, or null. */
  link(): PortalLink | null;
  /** Called each frame on the far door while the near one is active: snaps it to the same openness. */
  mirror(openness: number): void;
}

// src/portal/portalMath.ts
/** out = to.matrixWorld · Ry(π) · from.matrixWorld⁻¹: maps points near `from` to the matching points behind `to`. */
export function portalMatrix(from: THREE.Object3D, to: THREE.Object3D, out: THREE.Matrix4): THREE.Matrix4;
export function mapSpawn(feet: THREE.Vector3, yaw: number, from: THREE.Object3D, to: THREE.Object3D): SpawnPoint;
/** Replaces camera.projectionMatrix (and its inverse) with an oblique one whose near plane is `plane` (world space). */
export function obliqueProjection(camera: THREE.PerspectiveCamera, plane: THREE.Plane): void;
/** True when the segment prev→next goes from local z ≤ 0 to z > 0 of `anchor` inside the doorway rectangle. */
export function crossedThreshold(prev: THREE.Vector3, next: THREE.Vector3, anchor: THREE.Object3D,
  width: number, height: number): boolean;

// src/player/PlayerController.ts
/** Moves to another physics world at `at`, keeping pitch and vertical speed; `respawn` becomes the fall-reset point. */
transfer(physics: PhysicsWorld, at: SpawnPoint, respawn: SpawnPoint): void;
get pitch(): number;
```

- [ ] **Step 1: 写失败的测试**

```ts
// tests/portal/portalMath.test.ts
// 两扇测试门：大厅门 A 在 (7.3, 0, -0.3)、rotation.y = π/2（+Z 指向 +X）；小镇门 B 在 (5, 3, 40)、rotation.y = 0
test('portalMatrix maps the near threshold onto the far threshold', () => {
  // A 的原点映射到 B 的原点；A 前方 1 米（门的近侧，局部 z = -1）映射到 B 背后 1 米（局部 z = +1）
});
test('mapSpawn keeps the offset and turns yaw by the doors\' difference', () => {
  // 玩家在 A 局部 (0.2, 0, 0.05)，yaw = -π/2（面朝 +X，正在穿门）
  const s = mapSpawn(feetAt(A, 0.2, 0, 0.05), -Math.PI / 2, A, B);
  expectClose(s.position, worldOf(B, -0.2, 0, -0.05));  // 左右镜像到对面、站在门外侧
  expect(wrap(s.yaw)).toBeCloseTo(0, 6);               // 走出 B，面朝 -Z
});
test('obliqueProjection clips what lies behind the far door and keeps what lies in front', () => {
  // 虚拟相机在 B 后方 2 米看向门；平面 = B 的门槛平面，法线指向小镇一侧
  // 门槛后 0.5 米的点：NDC z < -1（被裁掉）；门槛前 0.5 米和 30 米的点：-1 ≤ NDC z ≤ 1
});
test('crossedThreshold', () => {
  // 直着穿过：true；从远侧回到近侧：false；在门洞外 0.1 米处穿过平面：false；
  // 平行于门走：false；脚高于门洞：false；一帧走 0.7 米（7 m/s × 0.1 s）穿过：true
});

// tests/player/transfer.test.ts（真实 Rapier）
test('transfer keeps pitch and vertical speed, moves worlds, and uses the new respawn point', () => {
  // attach 到世界 1，抬头（look dy），起跳；transfer 到世界 2 的 at：
  // pitch 不变，相机位置 = at + 眼高；下一帧 vy 延续；世界 1 里没有玩家的刚体；
  // 掉出世界 2 后重生在 respawn，不是 at
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/portal tests/player/transfer.test.ts`
Expected: FAIL（模块和 `transfer` 不存在）

- [ ] **Step 3: 实现**

- `obliqueProjection` 用 Lengyel 的斜近裁剪面做法：
  - 把平面变换到相机空间。
  - 用投影矩阵逆算出裁剪空间角点 `q`。
  - 替换投影矩阵的第三行。
  - 同步更新 `projectionMatrixInverse`。
- `crossedThreshold` 只比较锚点局部坐标：
  - x 在 ±width/2 以内；
  - 脚的 y 在 [−0.5, height] 以内；
  - z 由 ≤ 0 变为 > 0。
- `transfer` 复用 `attach` 里建刚体和控制器的代码（抽成私有方法），但不调用 `respawn()`，也不清零 `pitch` 和 `vy`。

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过

- [ ] **Step 5: 提交并推送**

```bash
git add src/portal src/player src/config.ts tests/portal tests/player
git commit -m "feat: portal maths (door-to-door transform, oblique near plane, threshold test) and player transfer"
git push
```

---

### Task 3: 门户渲染与无缝穿门

**Files:**
- Create: `src/portal/surface.ts`, `src/portal/PortalSystem.ts`
- Modify: `src/main.ts`
- Test: `tests/portal/portalSystem.test.ts`, `tests/portal/surface.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `SceneManager.swap / resident`、`GameScene.portals`；Task 2 的 `Portal`、数学函数、`PlayerController.transfer`。
- Produces:

```ts
// src/portal/surface.ts
/** Closed box from the threshold to PORTAL.surfaceDepth behind it, drawn BackSide, sampling `tPortal` at gl_FragCoord / uResolution.
 *  ShaderMaterial: toneMapped false, fog false, no lights; owns its material. Hidden by default. */
export function createPortalSurface(width: number, height: number, depth: number): THREE.Mesh;
export function setPortalTexture(surface: THREE.Mesh, texture: THREE.Texture | null, resolution: THREE.Vector2): void;

// src/portal/PortalSystem.ts
export interface PortalRenderer { setRenderTarget(t: THREE.WebGLRenderTarget | null): void;
  getRenderTarget(): THREE.WebGLRenderTarget | null; render(scene: THREE.Scene, camera: THREE.Camera): void }
export interface Crossing { sceneId: string; portalId: string; at: SpawnPoint }
type Resident = (id: string) => GameScene | null;
export class PortalSystem {
  constructor(renderer: PortalRenderer);
  setSize(width: number, height: number, pixelRatio: number): void;   // render targets: drawing-buffer size × PORTAL.rtScale
  /** After physics.step. Returns the crossing to perform if the player walked through an active doorway since the last call. */
  checkCrossing(current: GameScene, feet: THREE.Vector3, yaw: number, resident: Resident): Crossing | null;
  /** Call after a successful swap so the next check starts from the mapped position. */
  resetCrossing(feet: THREE.Vector3): void;
  /** Mirrors far doors and updates each scene seen through an active doorway with a remote frame (mapped feet and camera). */
  updateRemote(current: GameScene, frame: FrameContext, resident: Resident): void;
  /** Renders every active, visible portal of `current` into its target. Call right before postfx.render(). */
  render(current: GameScene, camera: THREE.PerspectiveCamera, resident: Resident): void;
  dispose(): void;
}
```

“活动”的门户：`openness > 0`，`link()` 不为空，对面场景常驻且就绪，对面场景里有同编号的门户。

- [ ] **Step 1: 写失败的测试**

```ts
// tests/portal/portalSystem.test.ts（两个假场景各带一扇门；假 renderer 记录 render 调用和当时的渲染目标）
test('an open, visible portal renders the far scene once, through the mapped camera, then restores the target', () => {
  // 相机在近门前 3 米看向门：render 被调用一次，场景是对面的 scene；
  // 虚拟相机世界坐标 = mapSpawn 的换算结果 + 眼高；fov、aspect 与主相机相同；
  // 结束后 getRenderTarget() 回到调用前的值；近门 surface.visible === true
});
test('nothing renders when the door is shut, the far scene is not ready, the doorway is off-screen or too far', () => { /* 四种情况 render 调用次数都是 0，surface 隐藏 */ });
test('the far portal surface is hidden while rendering it (no recursion)', () => { /* 记录 render 时对面 surface.visible === false，结束后恢复 */ });
test('updateRemote mirrors the far door and updates the far scene with mapped feet', () => {
  // 近门 openness 0.4 → 对面 mirror(0.4)；对面 update 收到的 frame.player ≈ mapSpawn(feet).position，frame.dt 与主帧相同
});
test('walking back and forth swaps once per crossing and never twice in one frame', () => {
  // 真实 SceneManager + 真实 PlayerController：沿门的 +Z 走过门槛 → checkCrossing 返回 Crossing，swap 后 resetCrossing；
  // 同一帧再调用 checkCrossing → null；从对面的门往回走 → 回到原场景；来回三次共 6 次 swap，pitch 始终不变
});

// tests/portal/surface.test.ts
test('the surface box lies behind the threshold and covers the doorway', () => {
  // 包围盒 x ∈ [-w/2, w/2]，y ∈ [0, h]，z ∈ [0, depth]；material.side === BackSide；toneMapped === false
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/portal`
Expected: FAIL

- [ ] **Step 3: 实现**

- 每扇门一张渲染目标，按需创建。
  - `HalfFloatType`，`samples: PORTAL.rtSamples`，尺寸随 `setSize` 改。
  - 当前场景换了以后，不再用的渲染目标释放掉。
- 虚拟相机：`PerspectiveCamera` 复制主相机参数；`matrixWorld = portalMatrix(近门, 远门) · camera.matrixWorld`；然后用远门的门槛平面（法线指向远门场景一侧）做 `obliqueProjection`。
- 可见性判断：用主相机的视锥体测 `surface` 的包围球，再加上距离判断。
- `main.ts`：
  - 按主循环顺序接入。
  - `onSwap` 里调用 `player.transfer(scene.physics, at, scene.getSpawn(portalId))`、`interaction.clear()`，调试模式下重新装场景的调试钩子。
  - `swap` 成功后调用 `portals.resetCrossing(player.position)`。
  - `engine.onResize` 里调用 `portals.setSize`。
  - `resident` 回调用 `(id) => manager.resident(id)`。
- 斜投影会让 three 的视锥剔除用到歪掉的远平面。如果浏览器里看到门里远处的东西缺块，就把对面场景的远景组（天空、远山、海面）设为 `frustumCulled = false`；别的东西不要为此改动。

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过

- [ ] **Step 5: 浏览器检查（控制者做，在 Task 4 完成后补做一次）**

本任务没有真实的门可看。Task 4 完成后用大厅魔法门和一个临时假世界检查：
- 门里透视正确；贴近门框、从很斜的角度看，画面都不缺。
- 门里看不到对面门背后的东西。
- 门关上后 Draw calls 回到原来的数值。

- [ ] **Step 6: 提交并推送**

```bash
git add src/portal src/main.ts tests/portal
git commit -m "feat: portal rendering through screen-space doorway surfaces and seamless threshold swaps"
git push
```

---

### Task 4: 可复用的门户门，大厅魔法门开起来

**Files:**
- Create: `src/portal/PortalDoor.ts`, `src/scenes/interior/magicDoor.ts`, `src/render/meshUtil.ts`（从 `src/scenes/interior/meshUtil.ts` 移过来，更新所有引用）
- Modify: `src/scenes/interior/layout.ts`, `src/scenes/interior/hall.ts`, `src/scenes/interior/InteriorScene.ts`
- Test: `tests/portal/portalDoor.test.ts`, `tests/scenes/interior/magicDoor.test.ts`, `tests/scenes/interior/layout.test.ts`, `tests/scenes/interior/interiorScene.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `SceneContext`，Task 2 的 `Portal`，Task 3 的 `createPortalSurface`，计划 3 的 `Toggle`、`WORLD_DIAL`、`magicDoorState`。
- Produces:

```ts
// src/portal/PortalDoor.ts
export interface PortalDoorOptions {
  id: string;                                         // 'magic-door'
  anchor: { position: [number, number, number]; rotY: number };
  physics: PhysicsWorld;
  /** Where it leads; null = leads nowhere (then the prompt is `unavailablePrompt`). */
  target(): PortalLink | null;
  /** True when the far scene is ready (the door opens only then). */
  ready(): boolean;
  preparingPrompt: string;                            // 未就绪时的提示
  unavailablePrompt: string;
  leafColor: number; frameColor: number;
}
export class PortalDoor implements Portal {
  constructor(opts: PortalDoorOptions);
  readonly group: THREE.Group;                        // 门框、门扇、surface，挂在 anchor 下
  readonly interactable: Interactable;                // 提示：'推开门' / '关上门' / 准备中 / 无处可去 / 站在门槛上时 null
  /** Per frame: animates the leaf, enables the shut collider only when fully closed, remembers the player for the close check. */
  update(dt: number, player: THREE.Vector3): void;
  dispose(): void;
}

// src/scenes/interior/layout.ts —— Layout 新增
//   magicDoor: { position: [7.3, 0, -0.3]; rotY: Math.PI / 2 }   // 东墙外侧面门槛中心
// 东墙开门洞（z -0.96..0.36，y 0..PORTAL.doorHeight），门洞后加门厅碰撞体（地面、两侧、尽头，深 PORTAL.vestibuleDepth）

// src/scenes/interior/magicDoor.ts
export function createMagicDoor(layout: Layout, ctx: SceneContext, physics: PhysicsWorld): {
  door: PortalDoor; update(dt: number, player: THREE.Vector3): void; dispose(): void };

// src/scenes/interior/hall.ts
export function createHall(layout: Layout, door: { isOpen(): boolean; worldReady(): boolean }): RoomBuild;
```

魔法门的行为：
- **门扇**：铰链在门洞北侧边缘，向大厅里转开 95°，用 `Toggle(PORTAL.openTime)`。
- **关门碰撞体**：用一个运动学刚体。门完全关上时放在门洞里，其他时候移到 y = −1000。这样不需要新的物理接口，也符合计划 3“会动的部件没有碰撞体”的规则。
- **提示**：

| 状态 | 提示 |
|---|---|
| 目标世界没注册 | `这扇门后还什么都没有` |
| 正在加载 | `门后的世界正在准备…` |
| 就绪、门关着 | `推开门` |
| 门开着 | `关上门` |
| 门开着、玩家离门槛不到 `PORTAL.closeClearance` | `null` |

- **预加载**（在 `magicDoor.update` 里）：
  - 每帧读 `magicDoorState.dial`。换格后立刻 `release` 旧世界，计时清零。
  - 转盘停稳 `PORTAL.preloadDelay` 秒，并且 `ctx.has(id)`，就调用 `ctx.preload(id)`。
  - 新建内部场景时也走同一条逻辑：进城堡 0.8 秒后开始预加载。
- **`link()`**：返回 `{ sceneId: WORLD_DIAL[dial].id, portalId: 'magic-door' }`，世界没注册时返回 `null`。
- **转盘**：门开着时提示 `先关上门`，按了不转。
- **门楣宝石**：世界加载期间亮度按 1.5 秒周期在 60% 到 100% 之间起伏（只改 `MeshBasicMaterial.color`），就绪后恒亮。
- **门里透进来的光**（spec §5.4）：
  - 门槛内侧 0.6 米、离地 1.6 米处放一盏点光源，`castShadow = false`，在 `load` 里就加进场景，初始 `intensity = 0`。
  - 颜色取目标世界的转盘颜色和暖白各半。
  - `intensity = openness × 3`（初值，视觉检查时调）。
  - 只改 `intensity`，符合“不增删灯”的约束。
- **门扇**：原来合并在大厅静态网格里的门扇删掉，门框留着。
- **出生点**：`getSpawn('magic-door')` 在门槛内侧 1.5 米，`yaw = π/2`（面朝 −X，看着大厅）。
- **分段加载**：`InteriorScene.load` 在外壳、每个房间、物理、预编译之间 `await ctx.yieldFrame()`。

- [ ] **Step 1: 写失败的测试**

```ts
// tests/portal/portalDoor.test.ts（真实 Rapier）
test('the door opens only when the far side is ready', () => {
  // ready=false：prompt '门后的世界正在准备…'，interact 后 openness 仍为 0；ready=true：prompt '推开门'，interact + 推进 openTime → openness 1
});
test('the shut collider blocks only a fully closed door', () => {
  // castRay 穿过门洞中心：关着 → 命中；开到一半 → 不命中；全开 → 不命中
});
test('the door cannot be closed while the player stands in the doorway', () => {
  // 全开；update(dt, 门槛外 0.3 米的点) → prompt null，interact 无效；离开 1 米后 → '关上门'
});
test('mirror snaps the door without starting a transition', () => { /* mirror(0.6) → openness 0.6；update 后不继续动 */ });
test('every mesh of the door owns its material', () => { /* 同计划 3 hall 测试的写法 */ });

// tests/scenes/interior/magicDoor.test.ts（记录型 ctx：preload/release/has/isReady 都记下来）
test('turning the dial releases the old world and preloads the new one only after the dial rests', () => {
  // dial=0 停 0.9 秒 → preload('seaside') 一次；转到 1 → release('seaside')；
  // 0.5 秒内再转到 2 → release 不重复、preload 未调用；停 0.9 秒 → 只有 has() 为 true 的编号才 preload
});
test('the magic door links to the dial\'s world only when that world is registered', () => { /* has=false → link() null，提示 '这扇门后还什么都没有' */ });
test('the dial is locked while the magic door is open', () => { /* 门开着：dial 提示 '先关上门'，interact 后 magicDoorState.dial 不变 */ });
test('light from the doorway follows the door by intensity only', () => {
  // lightSnapshot 在开门前后相同；门关着 intensity 0，全开 intensity 3
});

// tests/scenes/interior/interiorScene.test.ts（补充）
test('the magic-door spawn faces into the hall and stands on the floor', () => { /* 站 2 秒，脚高 0±0.05，yaw = π/2 */ });
test('load yields between stages', async () => { /* 记录型 yieldFrame 被调用 ≥ 6 次 */ });
// 现有的走路测试、预算测试、灯光测试保持通过（预算里多了门户表面这一个网格）
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/portal/portalDoor.test.ts tests/scenes/interior`
Expected: FAIL

- [ ] **Step 3: 实现 `PortalDoor`、`magicDoor`、布局改动，在 `InteriorScene` 里接入，把 `meshUtil` 移到 `src/render/`**

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过

- [ ] **Step 5: 浏览器检查（控制者做）**

临时在 `main.ts` 里把 `'seaside'` 注册成一个只有地面、天空和一扇回程门的假场景（检查完删掉，不提交），然后打开 `?scene=interior&debug=1`：
- 转盘停在海边小镇约 1 秒后，宝石停止闪烁，门提示 `推开门`。
- 推开门：门里是假世界，透视正确（补做 Task 3 Step 5 的检查）。
- 走过去没有黑屏；回头能看到大厅；走回来也无缝。
- 预加载那一刻 Worst frame 不明显变差。

- [ ] **Step 6: 提交并推送**

```bash
git add src/portal src/render/meshUtil.ts src/scenes/interior tests
git commit -m "feat: reusable portal door; the hall's magic door opens onto the dial's preloaded world"
git push
```

---

### Task 5: 海边小镇：地形、海、房子和回程门

**Files:**
- Create: `src/scenes/seaside/layout.ts`, `src/scenes/seaside/sea.ts`, `src/scenes/seaside/town.ts`, `src/scenes/seaside/SeasideScene.ts`
- Modify: `src/config.ts`（`SEASIDE`）, `src/main.ts`（注册 `'seaside'`，用动态 `import()`）
- Test: `tests/scenes/seaside/layout.test.ts`, `tests/scenes/seaside/seasideScene.test.ts`, `tests/portal/route.test.ts`

**Interfaces:**
- Consumes: Task 1–4 的全部接口；草原的 `createSky`、`createClouds`、`followShadow`；`src/render/meshUtil.ts`。
- Produces:

```ts
// src/scenes/seaside/layout.ts
export interface SeasideLayout {
  heightAt(x: number, z: number): number;           // 小镇地面（街道、广场、码头）
  returnDoor: { position: [number, number, number]; rotY: 0 };   // 街道顶端蓝房子的正门，面朝南（-Z）
  /** Waypoints from the 'magic-door' spawn: down the lane to the plaza, the quay end and the pier tip. */
  paths: Record<'plaza' | 'quay' | 'pier', Array<[number, number, number]>>;
  houses: Array<{ center: [number, number, number]; size: [number, number, number]; rotY: number; color: number; roof: number }>;
  colliders: Box[];                                  // 房子、码头边护栏（3 米高，看不见）、悬崖、门厅
  seaLevel: number;
}
export function createSeasideLayout(seed: number): SeasideLayout;
// src/scenes/seaside/sea.ts
export function createSea(seaLevel: number): { mesh: THREE.Mesh; update(elapsed: number): void; dispose(): void };
// src/scenes/seaside/SeasideScene.ts
export class SeasideScene implements GameScene {
  readonly id = 'seaside';
  getSpawn(spawnId?: string): SpawnPoint;   // 'magic-door'（默认）：回程门外 1.5 米，yaw = 0（面朝 -Z，看着下坡的街道和海）
  addInteractable(item: Interactable): void;
}
```

布局要求（具体坐标由实现者在 `layout.ts` 里定）：
- **地形与边界**：
  - 可走范围约 120 × 90 米（`SEASIDE.playableHalfX/Z`），在 spec 的 100–200 米之内。
  - 北高南低：回程门在北端街道顶上，石板街一路下坡到南边的港口广场和码头，一条石栈桥伸进港湾。
  - 可走地面的坡度不超过 `SEASIDE.maxWalkSlopeDeg` 25°；陡的地方做成台阶，下面放倾斜碰撞板，做法和计划 3 的楼梯一样。
  - 东西两侧是悬崖岬角。北边是更高的山坡，房子挡住去路。
  - 码头边和栈桥边有 3 米高的看不见的护栏。
  - 外加一圈边界墙兜底（`addBoundaryWall`）。
- **房子**：
  - 10 到 14 栋彩色房子沿街排列，屋顶、烟囱、窗户、窗台花箱。
  - 按街段合并成三四个网格，每个加描边。
  - 回程门是街道顶端一栋蓝房子的正门，门后有门厅碰撞体，房子的碰撞体不能占住这块。
  - 回程门的门框和门扇颜色与大厅魔法门相同，门楣上的宝石用海边小镇的颜色 `0x3fa7a0`。
- **海**：
  - 一大片海面铺到地平线，着色器做缓慢的起伏（振幅 `SEASIDE.waveAmplitude`）和卡通色阶。
  - 码头和岸边有一圈会动的白色浪花带。
  - 海面 `frustumCulled = false`。
- **远景**：
  - 复用 `createSky()`；`createClouds` 生成几朵云，缓慢飘动，要调用 `update`。
  - 远处两三座小岛剪影；一个岬角上有座灯塔（不能互动）。
  - 雾用地平线颜色收边。
- **光**：
  - 午后暖色阳光，偏低偏西，唯一投射阴影的灯。
  - 阴影跟着玩家（`followShadow(sun, frame.player)`）。
  - 半球光补光。
- **回程门**：
  - `PortalDoor`，`target` 永远是 `{ sceneId: 'interior', portalId: 'magic-door' }`。
  - `ready = ctx.isReady('interior')`，未就绪时提示 `城堡那边正在准备…`。
  - 小镇进入时（第一次 `update`）调用 `ctx.preload('interior')`：从城堡走进来时内部已经常驻，这一步什么也不做；用 `?scene=seaside` 直接打开时，这一步会把内部加载好。
- **分段加载**：`load` 在布局、地形、房子、海、远景、物理、预编译之间 `await ctx.yieldFrame()`，每段控制在约 8 毫秒以内。
- **注册**：`main.ts` 用 `manager.register('seaside', async () => new (await import('./scenes/seaside/SeasideScene')).SeasideScene())`，打包时小镇单独成块。
- **调试与静帧**：
  - 调试钩子 `__goPlace('plaza' | 'quay' | 'pier')`，把玩家传送到对应路线的终点。
  - 静帧姿态：站在回程门外，看向下坡的街道和港湾。

- [ ] **Step 1: 写失败的测试**

```ts
// tests/scenes/seaside/layout.test.ts
test('walkable ground is never steeper than the limit', () => {
  // 在每条路线的路点之间每 0.5 米采样 heightAt 的坡度：≤ SEASIDE.maxWalkSlopeDeg（台阶段用碰撞板坡度判断，≤ INTERIOR.stairMaxSlopeDeg）
});
test('the return door has the same doorway as the magic door', () => { /* 门洞宽高 = PORTAL.doorWidth / doorHeight；rotY === 0 */ });
test('every path starts at the magic-door spawn and stays inside the playable area', () => { /* ... */ });

// tests/scenes/seaside/seasideScene.test.ts（真实 Rapier + 真实 PlayerController，假 renderer）
test('the player can walk from the return door to the plaza, the quay and the pier tip', async () => {
  // 沿用计划 3 interiorScene.test.ts 的 walkPath 写法（把它提到 tests/helpers/walkPath.ts 共用）
});
test('the quay railing holds a running, jumping player', async () => { /* 在码头边朝海一直按前进 + 跳 5 秒：不越过护栏，脚不低于码头面 */ });
test('the spawn is on the ground and not inside a collider', async () => { /* 站 2 秒，竖直和水平位移 < 0.05 */ });
test('stays within the draw-call and triangle budget', async () => { /* ≤ SEASIDE.maxDrawCalls / maxTriangles */ });
test('load yields between stages and no stage runs longer than 30 ms in tests', async () => {
  // 记录型 yieldFrame：调用 ≥ 6 次；相邻两次之间的 performance.now() 差值最大 < 30（测试环境放宽，真实目标 8 ms 在浏览器检查）
});
test('dispose frees geometries, materials and the physics world', async () => { /* 同计划 3 */ });
test('entering asks for the interior to be preloaded', async () => { /* 第一次 update 后记录型 ctx.preload 收到 'interior' 一次 */ });

// tests/portal/route.test.ts（端到端：真实 SceneManager、InteriorScene、SeasideScene、PortalSystem、PlayerController；假 renderer、假 fader）
test('walking from the hall through the magic door to the seaside and back keeps the view continuous', async () => {
  // goTo('interior') → 推进 PORTAL.preloadDelay + 0.2 秒并等 preload 完成 → 走到魔法门前、interact、推进 openTime；
  // 朝门走：某一帧 swap 到 'seaside'；swap 前后相机世界坐标经 portalMatrix 换算后误差 < 1e-4，pitch 不变，
  // swap 后 yaw 与 mapSpawn 一致，脚踩在小镇地面上（castRayDown 误差 < 0.1）；
  // 掉头走回门：swap 回 'interior'，站在门槛内侧；整个过程 fader 没有被调用，interior 只加载过一次
});
test('leaving the castle by the front door releases the interior and the preloaded world', async () => {
  // 在 interior、seaside 已预加载时走正门回草原：两者都被 dispose；再进城堡：interior 重新加载，dial 不变，0.8 秒后重新预加载 seaside
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/scenes/seaside tests/portal/route.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 `layout.ts`、`sea.ts`、`town.ts`、`SeasideScene.ts`，在 `main.ts` 注册**

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过；`npm run build` 的输出里有单独的 seaside 代码块

- [ ] **Step 5: 浏览器检查（控制者做）**

- `?scene=seaside&debug=1`：
  - 小镇明亮温暖，画风（色阶、描边、纸纹）与草原和城堡一致。
  - 海在动、浪花在动、云在飘，看起来不像电影里的港口。
  - 用 `__goPlace` 逐处看，Draw calls ≤ 220。
- 从 `?scene=interior&debug=1` 出发：
  - 转盘停在海边小镇，推开门，门里是真实的小镇。
  - 走过去，回头推开回程门，门里是大厅（壁炉的火在跳）。走回大厅。
  - 门开着时两边合计 Draw calls ≤ 440。
- 控制台干净。

- [ ] **Step 6: 提交并推送**

```bash
git add src/scenes/seaside src/config.ts src/main.ts tests
git commit -m "feat: seaside town with sea, terraced lane, harbour and a return door to the hall"
git push
```

---

### Task 6: 小镇里的互动物件和海鸥

**Files:**
- Create: `src/scenes/seaside/props.ts`
- Modify: `src/scenes/seaside/SeasideScene.ts`
- Test: `tests/scenes/seaside/props.test.ts`

**Interfaces:**
- Consumes: 计划 3 的 `Toggle / Spinner / Swing / Pulse`；Task 5 的 `SeasideLayout` 和 `addInteractable`。
- Produces: `createSeasideProps(layout: SeasideLayout): RoomBuild`（`RoomBuild` 沿用 `src/scenes/interior/hall.ts` 的定义；本任务把它移到 `src/scenes/RoomBuild.ts`，两边都从那里引用）。

物件清单（提示文字的写法同计划 3：`A / B` 表示关着时 A、开着时 B）：

| 物件 | 位置 | 行为 | 提示文字 |
|---|---|---|---|
| 小店门铃 | 广场边的面包店门口 | `Swing`，铃舌相位错开 | `摇响门铃` |
| 晾衣绳上的衣服（4 件） | 两栋房子之间 | 平时随风轻摆；按下后每件 `Swing` 相位错开地多摆一阵 | `拨一下晾着的衣服` |
| 石子 | 栈桥尽头的一小堆 | 扔出一颗（3 颗轮流用）：抛物线落进海里，落点溅起一圈涟漪并扩散消失 | `往海里扔石子` |
| 系着的小船 | 码头边 | `Swing` 绕前后轴摇晃，平时也随海面轻轻起伏 | `推一下小船` |
| 海鸥（`SEASIDE.gulls` 只） | 系船桩和屋顶上 | 惊飞：一起飞起、在港湾上空盘旋，8 秒后陆续落回原处；飞着时不能再惊动 | `惊动海鸥`（飞着时 `null`） |
| 广场灯笼（一串） | 广场上方 | 点亮：灯笼材质颜色在暗和亮之间切换，不加灯 | `点亮灯笼` / `熄灭灯笼` |
| 百叶窗 | 一栋房子二楼 | 两扇向外转开 | `推开百叶窗` / `关上百叶窗` |

另外：
- **海鸥**：一个 `InstancedMesh`，翅膀用顶点着色器拍动，占 1 个绘制调用；另有两三只一直在远处高空盘旋。
- **不能互动的杂物**：渔网、木箱、木桶、花盆、长椅、码头上的缆绳，让小镇看起来有人住。

- [ ] **Step 1: 写失败的测试**

```ts
test('the seaside has between 5 and 10 interactables (the return door not counted)', () => { /* ... */ });
test('gulls cannot be startled again while they are flying, and land back where they were', () => {
  // interact → prompt null；推进 12 秒 → prompt '惊动海鸥'，每只海鸥回到原位误差 < 0.05
});
test('a thrown pebble lands in the sea and its ripple fades out', () => {
  // interact；推进直到落水：落点 y ≈ seaLevel，水平落点在栈桥之外；涟漪 2 秒内消失；连按 4 次只占用 3 颗石子
});
test('lanterns toggle without adding or hiding lights', () => { /* lightSnapshot 前后相同，灯笼材质颜色变化 */ });
test('every interactable is reachable: some standing point within reach sees it unoccluded', () => { /* 同计划 3 rooms.test.ts 的写法 */ });
test('every interactable mesh owns its material', () => { /* 同计划 3 */ });
test('the whole seaside stays within budget after adding props', () => { /* 同 Task 5 */ });
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/scenes/seaside/props.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 `props.ts`，在 `SeasideScene.load` 里接入（单独一段，前后 `yieldFrame`）**

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过

- [ ] **Step 5: 浏览器检查（控制者做，整条路线，第一个试玩节点）**

从 `http://localhost:5173/?debug=1` 出发：
- 完整路线：
  - 草原 → 走上门廊 → 按 E 进城堡。
  - 在大厅把转盘转到海边小镇，等宝石停止闪烁 → 推开魔法门，看着门里的小镇走过去。
  - 在小镇逐个试互动物件 → 走到栈桥尽头扔石子。
  - 回到蓝房子，推开回程门，看着大厅走回去。
  - 转盘转到别的颜色（门推不开，提示 `这扇门后还什么都没有`）→ 再转回海边小镇。
  - 从正门出去回到门廊 → 走开，城堡继续走。
- 记录：大厅、小镇、门开着时各自的 Draw calls 和 Worst frame。
- 控制台干净。
- 静帧模式 `?scene=seaside&still=1` 正常。

- [ ] **Step 6: 提交并推送**

```bash
git add src/scenes tests/scenes
git commit -m "feat: seaside interactables — door bell, washing line, pebbles, boat, gulls, lanterns, shutters"
git push
```

---

## 留给后续计划的事项

- **计划 5（其余三个世界）**：
  - 星空下的湖、雨中花园、雪山山顶各自实现一个场景，带编号为 `'magic-door'` 的 `PortalDoor`（门洞尺寸用 `PORTAL`），在 `main.ts` 里用动态 `import()` 注册。
  - 全部注册后删掉 `这扇门后还什么都没有` 这条提示和对应分支。
  - 夜晚场景透过门户看大厅、大厅看夜晚场景时，两边的色调映射和泛光是同一套参数，要在视觉检查时确认亮度过渡不突兀。
- **计划 6（打磨）**：
  - 海浪声、海鸥叫和各物件的音效；穿过门户时环境音的交叉淡化。
  - 门户渲染目标的分辨率按帧耗时自动调整。
  - 计划 1–3 留下的打磨事项仍然有效。
