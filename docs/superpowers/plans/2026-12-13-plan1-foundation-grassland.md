# 计划 1：引擎底座 + 草原 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 做出一片可以第一人称自由漫步的水彩绘本风草原（城堡先用方块代替），并提供画风并排对比页，供用户确认画风。

**Architecture:** 原生 Three.js + TypeScript + Vite。`SceneManager` 管理多个 `GameScene` 模块的加载、释放和淡入淡出；每个场景有自己的 Rapier 物理世界；`PlayerController` 用 Rapier 角色控制器驱动胶囊体。所有模型和贴图都由代码生成。着色走一条共用管线：MeshToonMaterial 加柔和渐变色阶和纸张噪声，外加反向外壳描边，最后经过 EffectComposer 后期。

**Tech Stack:** Node 24、Vite ^8、TypeScript（用 Vite 模板自带的版本）、three ^0.187、@dimforge/rapier3d-compat ^0.21、simplex-noise ^4、vitest ^5（jsdom 环境用于 DOM 测试）。

**Spec:** `docs/superpowers/specs/2026-12-13-moving-castle-design.md`

**范围说明：** 设计文档共 7 个里程碑。本计划只覆盖**里程碑 1（手感原型）和 2（草原）**，到画风确认结束，因为后面所有场景都依赖用户选定的画风。后续计划按设计文档 5.8 的顺序依次编写：计划 2 城堡外观与行走；计划 3 城堡内部、互动系统和正门；计划 4 魔法门门户和海边小镇（第一个试玩节点）；计划 5 其余三个世界；计划 6 打磨。

## Global Constraints

- 原创性：不复刻电影城堡造型，不出现电影角色或类似形象，不使用电影配乐（spec §3）。
- 不导入外部模型文件（glTF 等）；贴图优先程序生成（spec §3）。
- 第一人称：WASD 移动，鼠标视角（Pointer Lock），Shift 奔跑，空格跳跃，Esc 暂停（spec §5.1）。
- 防晕：无镜头晃动（head bob），无景深和运动模糊，后期只用柔和泛光、色调映射和轻微暗角（spec §2、§5.7）。
- 画风：柔和水彩绘本。2 到 3 个柔和色阶，带纸张噪声，描边细而淡，取物体的深色而不是纯黑（spec §5.7）。
- 性能：桌面 Chrome/Edge，中端独显 60 帧，较新集显 30 帧以上；只做一档画质；密度、阴影分辨率等写成 `src/config.ts` 里的常量（spec §6）。
- 首次打开到可以操作 ≤ 5 秒（spec §6）。
- 坐标约定：y 轴向上，单位为米；`yaw = 0` 时朝向 −Z，`yaw` 增大时向左转（右手系，绕 +Y 旋转）。

## Review Focus

1. **切窗口（Alt+Tab）时按着 W 不放** → 回来后角色不应该一直往前走。由 Task 3 的测试 `clears held keys on window blur` 覆盖。
2. **标签页在后台挂了很久再切回来** → 帧间隔非常大，角色不应该穿过地面或墙。由 Task 1 的 `clampDt` 测试覆盖。
3. **一直往草原边缘走，或者从高处掉下去** → 应该被边界挡住，掉出世界时回到出生点。由 Task 4 的测试 `blocked by boundary wall` 和 `respawns when falling below -50` 覆盖。
4. **按 Esc 暂停后，或者丢失鼠标锁定时** → 视角不应该跳动，角色不应该移动。由 Task 3 的 `ignores mouse delta when unlocked` 和 Task 4 的 `does not move when disabled` 覆盖。
5. **改变窗口大小，或者在 4K / 高 DPI 屏幕上** → 画面不应该被拉伸，像素比要有上限。由 Task 1 的 `computeViewport` 测试覆盖。

---

## 文件结构

```
index.html                    主页面
compare.html                  画风并排对比页（Task 10）
vite.config.ts                多页面入口 + vitest 配置
src/main.ts                   组装与主循环
src/config.ts                 所有可调常量
src/core/Engine.ts            渲染器/相机/循环/resize，clampDt，computeViewport
src/core/params.ts            URL 参数解析
src/core/random.ts            可复现随机数
src/core/GameScene.ts         场景接口与类型
src/core/SceneManager.ts      场景注册/切换/淡入淡出
src/core/Fade.ts              DOM 淡入淡出遮罩（实现 Fader）
src/core/Input.ts             键鼠与 Pointer Lock
src/physics/PhysicsWorld.ts   Rapier 封装
src/player/movement.ts        纯函数：移动/视角/竖直速度
src/player/PlayerController.ts 角色控制器
src/render/style.ts           画风参数、预设、共享 uniforms
src/render/textures.ts        渐变色阶贴图、纸张噪声贴图
src/render/painted.ts         水彩绘本材质
src/render/outline.ts         反向外壳描边
src/render/PostFX.ts          后期管线
src/ui/Hud.ts                 准星/暂停/加载提示
src/scenes/grassland/GrasslandScene.ts
src/scenes/grassland/terrain.ts
src/scenes/grassland/sky.ts
src/scenes/grassland/clouds.ts
src/scenes/grassland/grass.ts
src/scenes/grassland/props.ts
src/scenes/grassland/castlePlaceholder.ts
tests/**/*.test.ts            与 src 路径一一对应
```

---

### Task 1: 工程脚手架、Engine 与基础工具

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`, `src/main.ts`, `src/config.ts`, `src/core/Engine.ts`, `src/core/params.ts`, `src/core/random.ts`
- Test: `tests/core/engine.test.ts`, `tests/core/params.test.ts`, `tests/core/random.test.ts`

**Interfaces:**
- Produces:
  - `src/config.ts` 导出以下常量（数值照抄）：
    ```ts
    export const PLAYER = { walkSpeed: 4, runSpeed: 7, jumpSpeed: 5, gravity: -18, eyeHeight: 1.6,
      capsuleRadius: 0.35, capsuleHalfHeight: 0.55, stepHeight: 0.4, maxSlopeDeg: 40,
      mouseSensitivity: 0.002, pitchLimitDeg: 85, fovDeg: 70, fallResetY: -50 };
    export const WORLD = { seed: 1213, terrainSize: 1000, terrainSegments: 256, playableRadius: 300, wallRadius: 320, spawnFlatRadius: 15 };
    export const GRASS = { nearRadius: 50, bladesPerM2: 24, chunkSize: 16 };
    export const RENDER = { maxPixelRatio: 2, shadowMapSize: 2048, fogNear: 80, fogFar: 600 };
    export const FRAME = { maxDt: 0.1 };
    export const FADE_MS = 400;
    ```
  - `clampDt(rawSeconds: number): number`：结果夹在 [0, FRAME.maxDt] 之间。
  - `computeViewport(cssW: number, cssH: number, dpr: number): { width: number; height: number; pixelRatio: number; aspect: number }`：pixelRatio = min(dpr, RENDER.maxPixelRatio)；宽高最小为 1。
  - `class Engine { constructor(canvas: HTMLCanvasElement); readonly renderer: THREE.WebGLRenderer; readonly camera: THREE.PerspectiveCamera; onResize(cb: (w: number, h: number) => void): void; start(frame: (dt: number, elapsed: number) => void): void }`：在 window resize 时调用 computeViewport；renderer 开启阴影（PCFSoft）；相机 fov 取 PLAYER.fovDeg，near 0.05，far 2000。Engine 本身**不调用** render，渲染由 frame 回调负责。
  - `parseParams(search: string): { style: 'A' | 'B' | 'C'; still: boolean; debug: boolean }`：`?style=b` 不区分大小写；非法值回退为 'A'。
  - `mulberry32(seed: number): () => number`：返回 [0, 1) 的可复现随机数；`hash2(i: number, j: number, seed: number): number` 返回 32 位无符号整数（用作区块种子）。

- [ ] **Step 1: 初始化 git 和工程**

在 `D:\haer` 运行：`git init`，然后 `npm create vite@latest . -- --template vanilla-ts`（目录里已有 docs/，提示时选择保留已有文件），然后 `npm i three @dimforge/rapier3d-compat simplex-noise`，再运行 `npm i -D vitest jsdom @types/three`。删掉模板自带的示例文件（counter.ts、样式里的示例内容）。`.gitignore` 包含 `node_modules`、`dist`。在 `package.json` 的 scripts 里加上 `"test": "vitest run"`。`vite.config.ts` 设置 `test.environment = 'node'`，需要 DOM 的测试文件在顶部用 `// @vitest-environment jsdom` 单独切换。

- [ ] **Step 2: 写失败测试**

```ts
// tests/core/engine.test.ts
test('clampDt clamps huge and negative gaps', () => {
  expect(clampDt(5)).toBe(0.1); expect(clampDt(-1)).toBe(0); expect(clampDt(0.016)).toBeCloseTo(0.016);
});
test('computeViewport caps pixel ratio and keeps aspect', () => {
  expect(computeViewport(3840, 2160, 3)).toEqual({ width: 3840, height: 2160, pixelRatio: 2, aspect: 3840 / 2160 });
  expect(computeViewport(0, 0, 1)).toEqual({ width: 1, height: 1, pixelRatio: 1, aspect: 1 });
});
// tests/core/params.test.ts
test('parseParams', () => {
  expect(parseParams('')).toEqual({ style: 'A', still: false, debug: false });
  expect(parseParams('?style=b&still=1&debug=1')).toEqual({ style: 'B', still: true, debug: true });
  expect(parseParams('?style=zz').style).toBe('A');
});
// tests/core/random.test.ts
test('mulberry32 is deterministic and in range', () => {
  const a = mulberry32(7), b = mulberry32(7);
  for (let k = 0; k < 100; k++) { const x = a(); expect(x).toBe(b()); expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1); }
});
test('hash2 differs for neighbours', () => { expect(hash2(0, 0, 1)).not.toBe(hash2(1, 0, 1)); expect(hash2(3, 4, 1)).toBe(hash2(3, 4, 1)); });
```

- [ ] **Step 3: 运行测试，确认失败**

运行 `npm test`，预期 FAIL（模块不存在）。

- [ ] **Step 4: 实现 config、Engine、params、random**

`src/main.ts` 这一步只需要创建 Engine，渲染一个空场景加一个旋转的立方体，用来确认画面能出来。

- [ ] **Step 5: 测试通过，浏览器能出画面**

运行 `npm test`，预期 PASS。再运行 `npm run dev`，在浏览器打开，预期看到旋转的立方体，改变窗口大小时画面不变形。

- [ ] **Step 6: Commit**

`git add -A`，然后 `git commit -m "chore: scaffold vite+three project with engine core"`（把设计文档和本计划一起提交）。

---

### Task 2: 场景接口、SceneManager 与淡入淡出

**Files:**
- Create: `src/core/GameScene.ts`, `src/core/SceneManager.ts`, `src/core/Fade.ts`
- Test: `tests/core/sceneManager.test.ts`

**Interfaces:**
- Consumes: `FADE_MS`（Task 1）；`PhysicsWorld` 类型（Task 4 才实现，这里只 `import type`。为了让编译通过，Task 2 先在 `src/physics/PhysicsWorld.ts` 写一个空的 `export class PhysicsWorld {}` 占位）。
- Produces:
  ```ts
  // src/core/GameScene.ts
  export interface SpawnPoint { position: THREE.Vector3; yaw: number }
  export interface SceneContext { renderer: THREE.WebGLRenderer; camera: THREE.PerspectiveCamera }
  export interface GameScene {
    readonly id: string;
    readonly scene: THREE.Scene;
    readonly physics: PhysicsWorld;          // 在 load() 内创建
    load(ctx: SceneContext): Promise<void>;
    getSpawn(spawnId?: string): SpawnPoint;  // 未知 id 回退到 'default'
    update(dt: number, elapsed: number): void;
    dispose(): void;                         // 释放几何体/材质/贴图/物理世界
  }
  export type SceneFactory = () => GameScene;
  // src/core/SceneManager.ts
  export interface Fader { out(ms: number): Promise<void>; in(ms: number): Promise<void>; showMessage(text: string | null): void }
  export class SceneManager {
    constructor(deps: { fader: Fader; context: SceneContext; onEnter: (scene: GameScene, spawn: SpawnPoint) => void });
    register(id: string, factory: SceneFactory): void;
    get current(): GameScene | null;
    get busy(): boolean;
    goTo(id: string, spawnId?: string): Promise<boolean>;
  }
  // src/core/Fade.ts
  export class DomFader implements Fader { constructor(root: HTMLElement) }
  ```
- goTo 的执行顺序固定为：`fader.out` → 旧场景 `dispose` → 新场景 `load` → `onEnter(scene, scene.getSpawn(spawnId))` → `fader.in`。切换进行中再次调用直接返回 `false`；id 未注册时抛出 `Error('Unknown scene: <id>')`；load 抛错时调用 `fader.showMessage('场景加载失败，请刷新页面重试')`，current 置为 null，busy 复位，然后把错误继续向外抛出。

- [ ] **Step 1: 写失败测试**（用假的 Fader 和假的场景记录调用顺序）

```ts
test('goTo runs fade-out, dispose, load, enter, fade-in in order', async () => { /* log 等于 ['out','dispose:a','load:b','enter:b','in'] */ });
test('second goTo while busy returns false and does not load twice', async () => { /* 两次调用分别得到 [true,false]，load:b 只出现一次 */ });
test('unknown id throws', async () => { await expect(mgr.goTo('nope')).rejects.toThrow('Unknown scene: nope'); });
test('load failure shows message and resets state', async () => {
  /* rejects；fader 收到 '场景加载失败，请刷新页面重试'；current 为 null；busy 为 false */ });
test('first goTo with no current scene skips dispose', async () => { /* log 里没有 dispose */ });
```

- [ ] **Step 2: 运行测试，确认失败**

运行 `npm test -- sceneManager`，预期 FAIL。

- [ ] **Step 3: 实现 GameScene 类型、SceneManager、DomFader**

DomFader 是一个全屏、颜色 `#f4ecd8`（纸张米色）的 div，用 CSS `transition: opacity` 实现，Promise 在 `transitionend` 时 resolve，同时加一个 ms+50 的超时兜底，因为后台标签页里 transitionend 可能不触发。

- [ ] **Step 4: 运行测试，确认通过**

运行 `npm test`，预期全部 PASS。

- [ ] **Step 5: Commit**

`git commit -am "feat: scene manager with fade transitions"`

---

### Task 3: 输入与移动纯函数

**Files:**
- Create: `src/core/Input.ts`, `src/player/movement.ts`
- Test: `tests/core/input.test.ts`（jsdom）, `tests/player/movement.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // src/player/movement.ts
  export interface MoveInput { forward: number; right: number; run: boolean; jump: boolean } // forward/right ∈ {-1,0,1}
  export function desiredHorizontalVelocity(input: MoveInput, yaw: number): { x: number; z: number };
  export function applyLook(yaw: number, pitch: number, dx: number, dy: number): { yaw: number; pitch: number };
  export function integrateVertical(vy: number, grounded: boolean, jump: boolean, dt: number): number;
  // src/core/Input.ts
  export class Input {
    constructor(lockTarget: HTMLElement, win?: Window);
    get locked(): boolean;
    requestLock(): void;
    moveInput(): MoveInput;                     // KeyW/S → forward, KeyD/A → right, ShiftLeft|ShiftRight → run, Space → jump（按住即为 true）
    consumeMouseDelta(): { dx: number; dy: number }; // 返回累计值后清零
    onLockChange(cb: (locked: boolean) => void): void;
    dispose(): void;
  }
  ```
- 规则：斜向移动要归一化，不能比直走快；速度取 run ? PLAYER.runSpeed : walkSpeed。`applyLook` 中 yaw −= dx·sensitivity，pitch −= dy·sensitivity，pitch 夹在 ±pitchLimitDeg 之内。`integrateVertical`：着地且 jump 为 true 时返回 jumpSpeed；着地但没跳时返回 0；空中时返回 vy + gravity·dt。

- [ ] **Step 1: 写失败测试**

```ts
test('forward at yaw 0 moves -Z at walk speed', () => {
  const v = desiredHorizontalVelocity({ forward: 1, right: 0, run: false, jump: false }, 0);
  expect(v.x).toBeCloseTo(0); expect(v.z).toBeCloseTo(-4);
});
test('right at yaw 0 moves +X; yaw +90° turns forward to -X', () => {
  expect(desiredHorizontalVelocity({ forward: 0, right: 1, run: false, jump: false }, 0).x).toBeCloseTo(4);
  expect(desiredHorizontalVelocity({ forward: 1, right: 0, run: false, jump: false }, Math.PI / 2).x).toBeCloseTo(-4);
});
test('diagonal is normalized; run uses 7', () => {
  const v = desiredHorizontalVelocity({ forward: 1, right: 1, run: true, jump: false }, 0);
  expect(Math.hypot(v.x, v.z)).toBeCloseTo(7);
});
test('pitch clamps to ±85°', () => { expect(applyLook(0, 0, 0, -1e6).pitch).toBeCloseTo(85 * Math.PI / 180); });
test('vertical: jump when grounded, gravity in air', () => {
  expect(integrateVertical(0, true, true, 0.016)).toBe(5);
  expect(integrateVertical(0, true, false, 0.016)).toBe(0);
  expect(integrateVertical(2, false, false, 0.5)).toBeCloseTo(-7);
});
// input.test.ts (jsdom)
test('clears held keys on window blur', () => { /* 派发 keydown KeyW → forward 为 1；派发 blur → forward 为 0 */ });
test('ignores mouse delta when unlocked', () => { /* 未锁定时派发 mousemove(movementX 50) → consumeMouseDelta 返回 {0,0} */ });
test('accumulates and clears mouse delta when locked', () => { /* 把 document.pointerLockElement 替换为 target 并派发 pointerlockchange；两次 mousemove 后 dx=30，再调用一次得到 0 */ });
```

- [ ] **Step 2: 运行测试，确认失败**

运行 `npm test`，预期 FAIL。

- [ ] **Step 3: 实现 movement.ts 与 Input.ts**

Input 在 `visibilitychange` 变为 hidden 时也要清空按键。

- [ ] **Step 4: 运行测试，确认通过**

运行 `npm test`，预期 PASS。

- [ ] **Step 5: Commit**

`git commit -am "feat: input handling and movement math"`

---

### Task 4: 物理、角色控制器与可走的原型场景（里程碑 1）

**Files:**
- Create/Replace: `src/physics/PhysicsWorld.ts`, `src/player/PlayerController.ts`, `src/scenes/grassland/castlePlaceholder.ts`, `src/scenes/grassland/GrasslandScene.ts`, `src/ui/Hud.ts`
- Modify: `src/main.ts`
- Test: `tests/physics/physicsWorld.test.ts`, `tests/player/playerController.test.ts`

**Interfaces:**
- Consumes: `PLAYER`、`WORLD`（Task 1）；`GameScene`、`SceneManager`、`DomFader`（Task 2）；`Input`、`movement`（Task 3）。
- Produces:
  ```ts
  // src/physics/PhysicsWorld.ts
  export function initPhysics(): Promise<void>;           // 全局只执行一次 RAPIER.init()，重复调用直接返回同一个 Promise
  export class PhysicsWorld {
    constructor();
    readonly world: RAPIER.World;
    addHeightfield(heights: Float32Array, samples: number, size: number): void; // samples×samples 个高度点，地形以原点为中心、边长为 size
    addBox(center: THREE.Vector3Like, halfExtents: THREE.Vector3Like, rotationY?: number): void;
    addCylinder(center: THREE.Vector3Like, radius: number, halfHeight: number): void;
    addBoundaryWall(radius: number, height: number, segments?: number): void; // 默认 64 段，由薄盒子围成一圈
    castRayDown(x: number, z: number, fromY?: number): number | null;        // 返回命中点的 y 值
    step(dt: number): void;
    dispose(): void;
  }
  // src/player/PlayerController.ts
  export class PlayerController {
    constructor(camera: THREE.PerspectiveCamera);
    attach(physics: PhysicsWorld, spawn: SpawnPoint): void; // 如果已经挂在别的世界上，先 detach；同时记下这个 spawn，掉出世界时用来重生
    detach(): void;
    update(dt: number, input: MoveInput, look: { dx: number; dy: number }, enabled: boolean): void;
    get position(): THREE.Vector3;   // 脚底位置
    get yaw(): number;
  }
  // src/ui/Hud.ts
  export class Hud { constructor(root: HTMLElement); setPaused(paused: boolean): void; setLoading(text: string | null): void; }
  ```
- PlayerController 用 Rapier 的 KinematicCharacterController：offset 0.01，`enableAutostep(PLAYER.stepHeight, 0.2, true)`，`setMaxSlopeClimbAngle(maxSlopeDeg)`，`enableSnapToGround(0.3)`。相机放在脚底上方 eyeHeight 处，旋转顺序为 YXZ。enabled 为 false 时不处理位移和视角，但仍然受重力下落，不能悬在空中。脚底 y 低于 `fallResetY` 时回到 spawn。update 内部不调用 `physics.step`，由主循环调用。
- castlePlaceholder：`createCastlePlaceholder(heightAt: (x: number, z: number) => number): { group: THREE.Group; colliders: Array<{ center: THREE.Vector3; halfExtents: THREE.Vector3 }> }`。在 (0, *, −60) 堆几个大小不一的盒子，总高约 20 米；正面放一段 6 级台阶，每级高 0.3 米、深 0.4 米，通到一个 1.8 米高的平台；旁边放一条 20° 的坡道。
- GrasslandScene 在这一步用平地（heightAt ≡ 0，物理上用一个大盒子当地面），加上半球光和带阴影的平行光，再用 `addBoundaryWall(WORLD.wallRadius, 30)` 围出边界。它的 id 是 `'grassland'`，`'default'` 出生点在 (0, 0, 0)，yaw 为 0，正对城堡。
- main.ts：调用 `initPhysics()`，再依次创建 Engine、Input、Hud、DomFader 和 SceneManager，然后 `register('grassland')` 并 `goTo('grassland')`；`onEnter` 时调用 `player.attach`。主循环每帧依次执行：`player.update(dt, input.moveInput(), input.consumeMouseDelta(), input.locked)` → `current.physics.step(dt)` → `current.update(dt, elapsed)` → `renderer.render`。点击画面时请求鼠标锁定，失去锁定时显示暂停层，内容为：「点击继续 · WASD 移动 · Shift 奔跑 · 空格 跳跃 · Esc 暂停」。

- [ ] **Step 1: 写失败测试**（node 环境，在 beforeAll 里 `await initPhysics()`）

```ts
test('heightfield ray hits match input heights', () => {
  /* samples=33，size=64，heights[k] = 0.1 * (k % 33)；在 (x,z) 网格点上调用 castRayDown，结果与对应高度相差在 0.05 以内。
     这个测试用来确认行列顺序和缩放跟 Rapier 的约定一致：Rapier 的 heightfield 是按列优先存储的，
     nrows 对应 z 方向、ncols 对应 x 方向，实现时以测试结果为准。 */ });
test('walks forward on a box floor', () => {
  /* addBox 一个 200×1×200 的地面；从 (0,1,0) 出发，按住 forward 跑 2 秒（120 帧，每帧 1/60 秒），每帧调用 physics.step；
     结果：z 在 -8±0.5 之内，y 在 0.5±0.1 之内（地面顶面在 y=0.5） */ });
test('climbs 0.3 m stairs', () => { /* 6 级台阶，往前走 3 秒，脚底 y 升到 1.8 以上 */ });
test('blocked by boundary wall', () => { /* 先放地面盒子，再 addBoundaryWall(20, 10)；往外跑 10 秒，到原点的水平距离始终 < 20 */ });
test('does not move when disabled', () => { /* enabled=false 加上 forward=1 和 dx=100：水平位置不变，yaw 不变 */ });
test('respawns when falling below -50', () => {
  /* 没有地面，spawn 为 (0,10,0)，逐帧记录 y：曾经低于 -40，并且之后某一帧 y > 5（说明回到了 spawn）；
     重生后水平位置与 spawn 相差 < 0.1 */ });
```

- [ ] **Step 2: 运行测试，确认失败**

运行 `npm test`，预期 FAIL。

- [ ] **Step 3: 实现 PhysicsWorld、PlayerController**

- [ ] **Step 4: 运行测试，确认通过**

运行 `npm test`，预期 PASS。

- [ ] **Step 5: 实现 castlePlaceholder、GrasslandScene（平地版）、Hud 和 main.ts 的组装**

- [ ] **Step 6: 浏览器手动验证（里程碑 1 手感检查）**

运行 `npm run dev`，逐项确认：点击后锁定鼠标；WASD 和视角都正常；能走上台阶和坡道；撞到方块会停下；Esc 后出现暂停层，此时角色和视角都不动；往外走会被边界挡住；切出窗口再回来，角色不会自己往前走。

- [ ] **Step 7: Commit**

`git commit -am "feat: first-person controller with rapier and prototype grassland"`

---

### Task 5: 程序化地形

**Files:**
- Create: `src/scenes/grassland/terrain.ts`
- Modify: `src/scenes/grassland/GrasslandScene.ts`（用真实地形替换平地）
- Test: `tests/scenes/terrain.test.ts`

**Interfaces:**
- Consumes: `mulberry32`（Task 1）、`PhysicsWorld.addHeightfield`（Task 4）。
- Produces:
  ```ts
  export type HeightFn = (x: number, z: number) => number;
  export function createHeightFn(seed: number): HeightFn;
  export function sampleHeightGrid(heightAt: HeightFn, size: number, samples: number): Float32Array; // 布局与 addHeightfield 一致
  export function buildTerrainMesh(heightAt: HeightFn, size: number, segments: number, material: THREE.Material): THREE.Mesh; // 带顶点色
  ```
- 地形形状分三部分：可走区内是平缓丘陵，起伏约 ±6 米，由两层 simplex 噪声叠加，用 `simplex-noise` 的 `createNoise2D(mulberry32(seed))`；出生点 `spawnFlatRadius` 以内平滑压平到接近 0；城堡占位位置 (0, −60) 半径 25 米以内也压平；超过 `playableRadius` 后高度平滑抬升，到 r=480 时比可走区高 40 米以上，形成远山收边。
- 顶点色：草绿色加上噪声扰动和少量黄绿色斑块，具体色值由构建者在画风任务里调。Task 6 完成之前先用 `MeshLambertMaterial`。
- 物理用 `sampleHeightGrid(heightAt, WORLD.terrainSize, WORLD.terrainSegments + 1)`；城堡占位的 y 坐标改为取 heightAt。

- [ ] **Step 1: 写失败测试**

```ts
const h = createHeightFn(1213);
test('deterministic', () => { expect(createHeightFn(1213)(12.3, -45.6)).toBe(h(12.3, -45.6)); });
test('spawn and castle pads are flat', () => {
  for (const [x, z] of [[0,0],[5,5],[-10,3]]) expect(Math.abs(h(x, z))).toBeLessThan(0.5);
  expect(Math.abs(h(0, -60) - h(10, -60))).toBeLessThan(0.5);
});
test('distant hills rise above playable area', () => { expect(h(480, 0) - h(200, 0)).toBeGreaterThan(20); });
test('walkable slopes inside playable area', () => {
  /* 在 r<300 内用 mulberry32(1) 取 2000 个点，|h(x+1,z)-h(x,z)| 和 |h(x,z+1)-h(x,z)| 都 < tan(40°) ≈ 0.84 */ });
test('grid layout matches heightFn', () => {
  /* samples=5，size=8：用 grid 中计算出的索引对应的坐标（与 Task 4 heightfield 测试确定的顺序一致）调用 h，结果与 grid 中的值相等 */ });
```

- [ ] **Step 2: 运行测试，确认失败**

运行 `npm test -- terrain`，预期 FAIL。

- [ ] **Step 3: 实现 terrain.ts，接入 GrasslandScene**

- [ ] **Step 4: 运行测试，确认通过；浏览器检查**

运行 `npm test`，预期 PASS。在浏览器里确认：能在丘陵上行走，不会陷进地面；远处能看到抬升的山。

- [ ] **Step 5: Commit**

`git commit -am "feat: procedural terrain with heightfield collision"`

---

### Task 6: 水彩绘本着色管线

**Files:**
- Create: `src/render/style.ts`, `src/render/textures.ts`, `src/render/painted.ts`, `src/render/outline.ts`, `src/render/PostFX.ts`
- Modify: `src/main.ts`（改用 PostFX 渲染，读取 `?style=`），`GrasslandScene.ts`、`castlePlaceholder.ts`（改用 painted 材质并加描边）
- Test: `tests/render/textures.test.ts`, `tests/render/style.test.ts`

**Interfaces:**
- Consumes: `parseParams`（Task 1）。
- Produces:
  ```ts
  // style.ts
  export interface StyleParams { bands: number; softness: number; shadowTint: string; paperStrength: number;
    outlineWidth: number; outlineDarken: number; bloomStrength: number; saturation: number; vignette: number }
  export const STYLE_PRESETS: Record<'A' | 'B' | 'C', StyleParams>;
  export const styleUniforms: { uPaper: { value: THREE.Texture }; uPaperStrength: { value: number };
    uShadowTint: { value: THREE.Color }; uOutlineWidth: { value: number } };
  export function getRampTexture(): THREE.DataTexture;  // 共享的渐变贴图，applyStyle 时原地更新
  export function applyStyle(p: StyleParams): void;      // 更新 uniforms、ramp，并通知 PostFX
  export function currentStyle(): StyleParams;
  // textures.ts
  export function createRampData(bands: number, softness: number, size?: number): Uint8Array; // 默认 size=256，单通道
  export function createPaperNoiseTexture(size: number, seed: number): THREE.DataTexture;    // 可平铺（RepeatWrapping）
  // painted.ts
  export function createPaintedMaterial(opts: { color?: THREE.ColorRepresentation; vertexColors?: boolean;
    side?: THREE.Side; map?: THREE.Texture }): THREE.MeshToonMaterial;
  // outline.ts
  export function addOutline(mesh: THREE.Mesh, darkenFrom?: THREE.Color): THREE.Mesh; // 返回添加为子节点的描边网格
  // PostFX.ts
  export class PostFX { constructor(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera);
    setScene(scene: THREE.Scene): void; setSize(w: number, h: number): void; render(): void; }
  ```
- 三套预设的数值（照抄）：
  - A「柔和水彩」：bands 3，softness 0.35，shadowTint `#6a6fa8`，paperStrength 0.12，outlineWidth 0.015，outlineDarken 0.55，bloomStrength 0.35，saturation 1.0，vignette 0.25
  - B「更淡更透」：bands 2，softness 0.5，shadowTint `#7d86b8`，paperStrength 0.2，outlineWidth 0.01，outlineDarken 0.65，bloomStrength 0.45，saturation 0.9，vignette 0.2
  - C「更清晰」：bands 3，softness 0.15，shadowTint `#5a5f96`，paperStrength 0.06，outlineWidth 0.02，outlineDarken 0.45，bloomStrength 0.25，saturation 1.08，vignette 0.25
- `createRampData` 的规则：最暗一档的亮度不低于 0.35×255，因为阴影要偏冷色、不能死黑；最后一档为 255；softness=0 时恰好有 `bands` 个不同的值；softness>0 时相邻两档之间做 smoothstep 过渡；整体单调不减。
- painted 材质：基于 MeshToonMaterial，gradientMap 用共享 ramp，过滤方式设为 Linear 才能出柔和过渡。用 `onBeforeCompile` 注入两处修改：暗部向 `uShadowTint` 混色；用屏幕空间坐标采样纸张噪声（`gl_FragCoord.xy / 256.0`），按 `uPaperStrength` 调制亮度。设置 `customProgramCacheKey` 返回 `'painted'`。
- 描边：反向外壳，克隆几何体，用 BackSide 的 ShaderMaterial，在顶点着色器里沿法线外扩 `uOutlineWidth × 到相机的距离 × 0.05`，避免远处描边变粗；颜色取 `darkenFrom × outlineDarken`；支持雾。只给大件物体加描边（城堡、树、石头），草和花不加。
- PostFX 的通道依次是：RenderPass → UnrealBloomPass（threshold 0.85，strength 取自 style）→ 自定义 ShaderPass（调饱和度 + 暗角）→ OutputPass，色调映射用 ACESFilmic，`toneMappingExposure` 设为 1。

- [ ] **Step 1: 写失败测试**

```ts
test('ramp hard bands', () => {
  const d = createRampData(3, 0, 256);
  expect(new Set(d).size).toBe(3); expect(d[255]).toBe(255); expect(d[0]).toBeGreaterThanOrEqual(Math.floor(0.35 * 255));
});
test('ramp soft is monotonic with more than bands values', () => {
  const d = createRampData(3, 0.35, 256);
  for (let i = 1; i < d.length; i++) expect(d[i]).toBeGreaterThanOrEqual(d[i - 1]);
  expect(new Set(d).size).toBeGreaterThan(3);
});
test('applyStyle updates shared uniforms', () => {
  applyStyle(STYLE_PRESETS.B);
  expect(styleUniforms.uPaperStrength.value).toBe(0.2); expect(styleUniforms.uOutlineWidth.value).toBe(0.01);
  expect(currentStyle()).toEqual(STYLE_PRESETS.B);
});
```

- [ ] **Step 2: 运行测试，确认失败**

运行 `npm test -- render`，预期 FAIL。

- [ ] **Step 3: 实现 style / textures / painted / outline / PostFX，接入现有场景**

- [ ] **Step 4: 运行测试，确认通过；浏览器检查**

运行 `npm test`，预期 PASS。在浏览器里分别打开 `?style=a`、`?style=b`、`?style=c`，城堡占位和地形应该呈现柔和色阶，描边颜色深但不是纯黑，三套预设能看出区别。

- [ ] **Step 5: Commit**

`git commit -am "feat: watercolor storybook shading pipeline with style presets"`

---

### Task 7: 天空、云与雾

**Files:**
- Create: `src/scenes/grassland/sky.ts`, `src/scenes/grassland/clouds.ts`
- Modify: `GrasslandScene.ts`

**Interfaces:**
- Consumes: `createPaintedMaterial`、`styleUniforms`（Task 6）；`mulberry32`（Task 1）；`RENDER.fogNear/fogFar`。
- Produces:
  ```ts
  export const SUN_DIRECTION: THREE.Vector3;   // 已归一化，午后斜阳，约 35° 仰角；平行光和天空共用
  export const HORIZON_COLOR: THREE.Color;     // 雾的颜色与地平线颜色一致
  export function createSky(): { mesh: THREE.Mesh; update(elapsed: number): void };            // 半径 1500 的球，BackSide，不受雾影响，depthWrite=false
  export function createClouds(seed: number, count?: number): { group: THREE.Group; update(dt: number): void }; // 默认 24 朵
  ```
- 天空：从天顶的柔和蓝过渡到地平线的暖米色，太阳方向附近有一圈暖色光晕，叠加低频噪声做出水彩晕染的不均匀感，并采样 `uPaper` 纸张纹理。
- 云：每朵由 5 到 9 个压扁的球体组成，用 painted 材质，颜色是暖白色、暗部偏蓝紫。高度在 120 到 200 米之间，分布在半径 900 米以内，以约 2 米/秒的速度沿 +X 方向漂移，超过 900 米后绕回另一侧。云不加描边。
- 场景设置 `scene.fog = new THREE.Fog(HORIZON_COLOR, RENDER.fogNear, RENDER.fogFar)`。

- [ ] **Step 1: 实现 sky 与 clouds，接入场景**

这一步属于纯视觉效果，没有可以断言的逻辑，所以不写单元测试，靠下一步在浏览器里验证。

- [ ] **Step 2: 浏览器检查**

运行 `npm run dev`，确认：天空是渐变色，带晕染感；云在缓慢飘动；远山被雾融进地平线；没有接缝；天空和地平线的颜色一致，看不出断层。

- [ ] **Step 3: Commit**

`git commit -am "feat: watercolor sky, drifting clouds and fog"`

---

### Task 8: 随风摆动的草

**Files:**
- Create: `src/scenes/grassland/grass.ts`
- Modify: `GrasslandScene.ts`（每帧调用 `grass.update(elapsed, player.position)`。场景拿不到 player 时，main.ts 在 update 前写入 `scene.playerPosition`。具体做法：给 `GrasslandScene` 增加一个公开字段 `playerPosition: THREE.Vector3`，由 main.ts 每帧 copy 进去。）
- Test: `tests/scenes/grass.test.ts`

**Interfaces:**
- Consumes: `HeightFn`（Task 5）、`hash2` / `mulberry32`（Task 1）、`GRASS`、`styleUniforms`。
- Produces:
  ```ts
  export function chunksInRadius(px: number, pz: number, radius: number, chunkSize: number): string[]; // 返回 "i,j" 形式的 key，取区块中心到 (px,pz) 距离 ≤ radius 的区块
  export function createGrassField(opts: { heightAt: HeightFn; seed: number }):
    { object: THREE.Object3D; update(elapsed: number, playerPos: THREE.Vector3): void; dispose(): void };
  ```
- 区块管理：每个区块是一个 InstancedMesh，数量为 `bladesPerM2 × chunkSize²`。玩家所在的区块坐标变化时重新计算需要的 key 集合：新出现的区块从对象池里取一个，用 `hash2(i, j, seed)` 生成确定的摆放位置；离开范围的区块回收进池子。同一个区块的摆放位置每次都一样，所以不会闪烁。
- 草叶：一个带 7 个顶点的锥形条带，高 0.5 到 0.9 米，每个实例的高度、朝向和色相都随机微调。顶点着色器：弯曲幅度按草叶高度的平方增长；风由两组正弦波叠加，再加上一个沿世界坐标 +X 移动的大尺度噪声，模拟阵风；靠近边缘（radius 的最后 20%）的草逐渐变矮，到边缘降为 0，避免出现硬边。颜色从根部的深绿过渡到叶尖的亮黄绿，暗部同样向 `uShadowTint` 混色，并且支持雾。
- 远处没有草的地方靠地形顶点色补足：地形用同色系，保证远处看上去也像草地。
- 不做描边，不投射阴影，但接收阴影；如果接收阴影导致帧率达不到要求，可以关掉，在计划里注明即可。

- [ ] **Step 1: 写失败测试**

```ts
test('chunksInRadius covers the player chunk and is bounded', () => {
  const keys = chunksInRadius(0, 0, 50, 16);
  expect(keys).toContain('0,0');
  expect(keys.length).toBeLessThanOrEqual(Math.ceil((2 * 50 / 16 + 2) ** 2));
  for (const k of keys) { const [i, j] = k.split(',').map(Number);
    expect(Math.hypot((i + 0.5) * 16, (j + 0.5) * 16)).toBeLessThanOrEqual(50 + 16 * Math.SQRT2); }
});
test('chunksInRadius shifts with player', () => {
  expect(chunksInRadius(1000, 0, 50, 16)).not.toContain('0,0');
});
```

- [ ] **Step 2: 运行测试，确认失败**

运行 `npm test -- grass`，预期 FAIL。

- [ ] **Step 3: 实现 grass.ts，接入场景**

- [ ] **Step 4: 运行测试，确认通过；浏览器检查**

运行 `npm test`，预期 PASS。在浏览器里确认：草随风起伏，能看到阵风扫过的波纹；奔跑时草地边缘没有明显的弹出或闪烁；用 `?debug=1` 打开的帧率显示在独显上 ≥ 60 帧。如果达不到，先调低 `GRASS.bladesPerM2`，并在 config 里加注释说明原因。

- [ ] **Step 5: Commit**

`git commit -am "feat: chunked instanced grass with wind"`

---

### Task 9: 野花、石头、树

**Files:**
- Create: `src/scenes/grassland/props.ts`
- Modify: `GrasslandScene.ts`（把 props 的碰撞体加入物理世界）
- Test: `tests/scenes/props.test.ts`

**Interfaces:**
- Consumes: `HeightFn`、`mulberry32`、`createPaintedMaterial`、`addOutline`、`PhysicsWorld.addBox/addCylinder`。
- Produces:
  ```ts
  export function scatterPoints(seed: number, count: number, radius: number, minDist: number,
    exclude: (x: number, z: number) => boolean): Array<{ x: number; z: number }>; // 拒绝采样；尝试次数上限为 count×30，达到上限后返回已有的点
  export interface PropCollider { kind: 'box' | 'cylinder'; center: THREE.Vector3; halfExtents?: THREE.Vector3; radius?: number; halfHeight?: number }
  export function createProps(heightAt: HeightFn, seed: number): { group: THREE.Group; colliders: PropCollider[] };
  ```
- 数量：树 30 棵，最小间距 12 米；石头 60 块，最小间距 4 米；野花 40 片花丛，每片 80 到 150 朵，用 InstancedMesh，颜色有白、淡黄、淡紫、粉、天蓝 5 种。排除区：出生点 r < 15，城堡占位 (0, −60) 周围 r < 30，以及 r > playableRadius − 10。
- 树：圆柱树干加 3 到 5 团压扁的变形球体作为树冠，painted 材质，加描边；碰撞体是包住树干的圆柱。
- 石头：二十面体顶点随机外扩，painted 材质，加描边；碰撞体用盒子。
- 野花：小的十字面片花头加细茎，复用草的风场着色思路，但幅度更小；不加描边，没有碰撞。

- [ ] **Step 1: 写失败测试**

```ts
test('scatterPoints respects minDist, radius and exclusion', () => {
  const pts = scatterPoints(5, 30, 300, 12, (x, z) => Math.hypot(x, z) < 15);
  expect(pts.length).toBe(30);
  for (const p of pts) { expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(300); expect(Math.hypot(p.x, p.z)).toBeGreaterThanOrEqual(15); }
  for (let a = 0; a < pts.length; a++) for (let b = a + 1; b < pts.length; b++)
    expect(Math.hypot(pts[a].x - pts[b].x, pts[a].z - pts[b].z)).toBeGreaterThanOrEqual(12);
});
test('scatterPoints is deterministic and terminates when impossible', () => {
  expect(scatterPoints(5, 10, 300, 12, () => false)).toEqual(scatterPoints(5, 10, 300, 12, () => false));
  expect(scatterPoints(5, 1000, 10, 50, () => false).length).toBeLessThan(1000);
});
```

- [ ] **Step 2: 运行测试，确认失败**

运行 `npm test -- props`，预期 FAIL。

- [ ] **Step 3: 实现 props.ts，接入场景和物理**

- [ ] **Step 4: 运行测试，确认通过；浏览器检查**

运行 `npm test`，预期 PASS。在浏览器里确认：会撞上树和石头，穿不过去；花丛在风里轻轻摆动；出生点附近是开阔的，没有东西挡着。

- [ ] **Step 5: Commit**

`git commit -am "feat: trees, rocks and wildflowers"`

---

### Task 10: 加载体验、画风对比页、性能验收

**Files:**
- Create: `compare.html`, `src/compare.ts`
- Modify: `vite.config.ts`（加第二个页面入口），`src/main.ts`（实现 `still` 模式和加载提示），`src/ui/Hud.ts`

**Interfaces:**
- Consumes: `parseParams`（`still` / `style` / `debug`）、`Hud.setLoading`、`applyStyle`、`STYLE_PRESETS`。
- Produces：`compare.html` 页面。
- `still=1` 模式：不请求鼠标锁定，隐藏 HUD 和暂停层；相机固定在 (8, 地面 + 1.6, 30)，看向城堡占位（0, 8, −60）；每个页面实例的随机种子相同，三张画面除画风外完全一致。
- `compare.html`：三个 iframe 横向并排，分别加载 `/?style=A&still=1`、`/?style=B&still=1`、`/?style=C&still=1`，每个下方标注预设名称「A 柔和水彩」「B 更淡更透」「C 更清晰」。
- 加载提示：页面一打开就显示「正在展开草原…」，`goTo('grassland')` 完成后隐藏。如果启动过程抛错，就显示 `SceneManager` 给出的失败提示。
- `debug=1`：左上角显示 FPS、draw calls（`renderer.info.render.calls`）和三角形数。

- [ ] **Step 1: 实现 still 模式、加载提示、debug 面板、compare.html**

- [ ] **Step 2: 全量测试**

运行 `npm test`，预期全部 PASS。

- [ ] **Step 3: 性能与启动验收**

先运行 `npm run build`，再运行 `npx vite preview`。打开 `/?debug=1`，在草原中心慢慢转一圈并奔跑 30 秒，记录最低帧率（目标 ≥ 60）。在浏览器开发者工具的 Performance 面板里确认，从刷新到加载提示消失不超过 5 秒。把测到的数字写进最终汇报。

- [ ] **Step 4: 打开对比页，交给用户选画风**

打开 `/compare.html` 并截图，请用户在 A、B、C 里选一个，或者描述想要怎么调整。

- [ ] **Step 5: 落实用户选择**

把选中的预设设为默认（修改 `parseParams` 的默认值，并同步更新它的测试），然后运行 `npm test`，预期 PASS。

- [ ] **Step 6: Commit**

`git commit -am "feat: loading overlay, style comparison page, default style chosen"`
