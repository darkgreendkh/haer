# 计划 5：星空下的湖、雨中花园、雪山山顶 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 大厅转盘的另外三格都能用：把转盘转到星空下的湖、雨中花园或雪山山顶，推开魔法门就能无缝走进去。每个世界有 5 到 10 个互动物件，还有一扇回大厅的门，推开时门框里能看到大厅。三个世界都接上以后，提示 `这扇门后还什么都没有` 和它对应的代码分支一起删掉。

**Architecture:**
- 先把海边小镇里每个世界都要用的部分抽出来，放进 `src/scenes/world/`：
  - `WorldScene` 基类：主光和阴影跟随、回程门、互动物件、碰撞体、更新与销毁、进入世界时预加载内部、出生点、静帧、调试钩子。
  - 高度场地形助手。
  - 场景注册表 `registerScenes`。
  - 海边小镇改为继承 `WorldScene`，现有测试保持通过。
- 天空着色器加参数：颜色、日/月盘、星星，并导出 GLSL 函数 `skyColor(dir)`，湖面倒影直接复用它。
- 几种效果只做一份、几个世界共用：
  - `RippleRings`：水面涟漪，湖和水洼用。
  - `ParticleBurst`：一次性粒子，花枝上的水珠和松枝上的雪用。
- 三个世界各自是一个新场景，结构和海边小镇一样：`layout.ts`（纯数据和高度函数）、几块几何体与效果、`props.ts`（互动物件）、`XxxScene.ts`（组装）。每个世界用动态 `import()` 单独打包。

**Tech Stack:** 沿用前几个计划：Vite 8、TypeScript strict、three 0.187、@dimforge/rapier3d-compat 0.21、simplex-noise 4、vitest 5。

**Spec:** `docs/superpowers/specs/2026-12-13-moving-castle-design.md`（§2 目标与反目标，§3 原创性，§5.4 魔法门，§5.6 四个门后世界，§5.7 画风，§5.8 里程碑 6，§6 性能）

**范围说明：**
- 本计划覆盖里程碑 6，并消化计划 4 终审留给计划 5 的事项（见计划 4 文档末尾“留给后续计划的事项”）。
- 环境音（虫鸣、雨声、风声）和互动音效属于计划 6。本计划只留好计划 6 要用的查询接口，比如雨中花园的 `isSheltered`（在温室里时雨声变闷）。
- 构建者的决定：星空下的湖不做能坐上去划的小船，因为乘船需要另一套操作。湖边改为一条推一下就漂出去、再慢慢漂回来的小船，加上栈桥边可以点亮的灯笼（spec 写的是“划小船或点亮灯笼”）。

**执行约定：**
- 开始前 `main` 上不能有未提交的改动（城堡跪下判定那处修复要先提交或另行处理）。
- 从 `main` 切出分支 `feat/plan5-three-worlds`。每个任务提交后推送到 `origin`（GitHub：darkgreendkh/haer）。合并进 `main` 由用户决定。
- 提交信息结尾加 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`。

## Global Constraints

- **原创性**（spec §3）：
  - 三个世界都是原创的：常见的湖边船屋、带温室的围墙花园、雪山小屋，不照搬任何电影或游戏里的场景布局和标志性画面。
  - 不出现任何角色形象。
  - 经幡只用纯色布条，不印文字和宗教图案。
- **不导入外部文件**（spec §3）：所有几何体和纹理由代码生成。
- **画风**（spec §5.7）：
  - 静态物件用 `createPaintedMaterial` 和 `addOutline`，描边取物体深色，不用纯黑。
  - 用 `PieceCollector` 合并成带顶点色的网格。
  - 效果着色器（湖面、雨、云海、粒子）末尾带 `#include <tonemapping_fragment>` 和 `#include <colorspace_fragment>`，和天空的做法一样。
- **泛光**：被光照亮的表面（雪、云、玻璃、浅色墙）线性亮度保持在泛光阈值 0.85 以下。只有有意发光的东西才超过阈值：星星、月亮、萤火虫、点亮的灯笼和提灯、亮着的窗户。
- **防晕**（spec §2）：
  - 风、雪、雨都不推动玩家，不晃相机。
  - 穿过门户的规则沿用计划 4：不淡出、不黑屏、视角连续。
- **内存**（spec §5.4）：门后世界同一时间最多常驻一个。这一条由计划 4 的 `magicDoor` 保证，本计划不改。
- **性能**（spec §6）：
  - 每个世界自身不超过 220 个绘制调用、60 万个三角形。
  - 门开着时，大厅加上世界合计不超过 440 个绘制调用。
  - 每种粒子或成群的东西（雨、萤火虫、光点、飘雪、脚印、水珠）各占 1 个绘制调用。
  - `load` 每一段同步执行不超过约 8 毫秒。
  - 每个场景只有一盏投射阴影的方向光。
  - 开关灯类互动只改材质颜色或已有灯的 `intensity`，不增删灯、不改灯的 `visible`。
  - 灯笼、提灯、园灯都不加灯，只改材质颜色。
- **门户约定**（沿用计划 4）：
  - 回程门用 `PortalDoor`，编号 `'magic-door'`，门洞尺寸用 `PORTAL`，锚点只绕 y 轴旋转，局部 +Z 穿过门洞、指向离开本场景的方向。
  - 门扇颜色 `0x523520`，门框 `0xc99c47`（和大厅魔法门相同）。
  - 门楣宝石用 `WORLD_DIAL` 里这个世界的颜色。
  - 每扇回程门后面有门厅碰撞体，房子的碰撞体不能占住这块。
- **远景不做视锥剔除**：天空、湖面、云海、远山、树林剪影、雨和飘雪都设 `frustumCulled = false`，因为门户的斜投影会让剔除出错（计划 4 Task 3 记过）。
- **可调数值**：放进 `src/config.ts` 的 `STARLAKE`、`RAINGARDEN`、`SNOWPEAK` 三个新块。
- **坐标约定不变**：y 向上，单位米；`yaw = 0` 朝 −Z，`yaw` 增大向左转。
- **场景编号**：`'starlake'`、`'raingarden'`、`'snowpeak'`，与 `WORLD_DIAL` 一致。
- **出生点**：每个世界的 `'magic-door'` 出生点（也是默认出生点）在回程门外 1.5 米，面朝离开门的方向，即 `yaw = anchor.rotY`。
- **提示文字**：用本计划给出的中文原文。

## Review Focus

1. **在湖岸、栈桥边、花园墙边、山脊悬崖边奔跑跳跃** → 不会掉进湖里、翻出墙或掉下悬崖，脚始终在可走的地面上。由 Task 2 的 `the shoreline fence and jetty rails hold a running, jumping player`、Task 4 的 `the garden walls hold a running, jumping player` 和 Task 6 的 `the cliff railings hold a running, jumping player` 覆盖。
2. **连续狂按 E**（连打水漂、连敲铃、连摇花枝、连滚雪球、连往石堆上放石头） → 粒子、涟漪和石子的数量都有上限，效果不会叠加到爆量。铃声在起风期间再敲只会重新计时，风力不翻倍。由 Task 2 的 `ripple rings never exceed capacity and the oldest is replaced`、Task 3 的 `at most three skipping stones are in flight`、Task 5 的 `a burst never holds more particles than its capacity`、Task 6 的 `ringing again during a gust restarts it without stacking` 和 Task 7 的 `the cairn stops growing at five stones` 覆盖。
3. **进出温室，站在温室门口关门** → 温室里不下雨，`isSheltered` 在温室里为真；人站在门洞里时门关不上，关门碰撞体不会卡住人。由 Task 4 的 `rain is clipped inside the greenhouse and isSheltered matches it` 和 `the greenhouse door cannot be closed on the player` 覆盖。
4. **在雪地上站着不动、跳起来、走上小屋木地板、走很久** → 只有在雪地上走路时才留下脚印，左右交替，贴着地面，总数不超过上限。由 Task 6 的 `footprints appear only while walking on snow, alternate sides, sit on the ground and are capped` 覆盖。
5. **在大厅推开门看三个世界，或在世界里推开回程门看大厅** → 两边合计不超过 440 个绘制调用。夜晚的湖和明亮的大厅互相看时，亮度过渡不刺眼，大厅不会泛白。由 Task 8 的 `the hall plus any world stays within the open-door draw-call budget` 和 Task 8 Step 5 的浏览器检查覆盖。

---

## 文件结构

```
src/config.ts                            新增 STARLAKE、RAINGARDEN、SNOWPEAK
src/scenes/registry.ts                   registerScenes：草原、内部和各世界（动态 import）
src/scenes/world/types.ts                Anchor、Waypoint、WorldLayout
src/scenes/world/WorldScene.ts           门后世界的基类
src/scenes/world/terrain.ts              高度场地形网格 + 物理高度场
src/scenes/world/ripples.ts              水面涟漪环（GLSL + 环形缓冲）
src/scenes/world/burst.ts                一次性粒子（水珠、雪）
src/scenes/grassland/sky.ts              天空参数化；导出 SKY_GLSL；星星、月盘、流星
src/scenes/grassland/clouds.ts           云的颜色和高度范围可调
src/scenes/seaside/*                     改为继承 WorldScene；地形改用 world/terrain
src/portal/PortalDoor.ts                 删掉 unavailablePrompt（Task 8）
src/scenes/interior/magicDoor.ts         删掉“这扇门后还什么都没有”（Task 8）
src/scenes/starlake/layout.ts            湖岸、船屋、栈桥、草地、树林轮廓函数、护栏
src/scenes/starlake/lake.ts              镜面湖水着色器（天空倒影 + 树林倒影 + 涟漪 + 灯笼倒影）
src/scenes/starlake/shore.ts             地形、船屋、栈桥、树、芦苇、石头、树林剪影
src/scenes/starlake/fireflies.ts         萤火虫（靠近会散开）和湖上光点
src/scenes/starlake/props.ts             互动物件
src/scenes/starlake/StarlakeScene.ts
src/scenes/raingarden/layout.ts          围墙、小路、花坛、池塘、温室、棚屋、水洼
src/scenes/raingarden/garden.ts          地形、围墙、树篱、花、树、棚屋
src/scenes/raingarden/greenhouse.ts      玻璃温室和温室门
src/scenes/raingarden/rain.ts            雨丝
src/scenes/raingarden/water.ts           水洼和池塘水面
src/scenes/raingarden/props.ts
src/scenes/raingarden/RaingardenScene.ts
src/scenes/snowpeak/layout.ts            山脊、山顶、小屋、悬崖护栏、雪地判定
src/scenes/snowpeak/summit.ts            地形、小屋、石头、远处雪峰
src/scenes/snowpeak/cloudsea.ts          云海
src/scenes/snowpeak/wind.ts              风力（含起风）、飘雪、经幡
src/scenes/snowpeak/footprints.ts        脚印
src/scenes/snowpeak/props.ts
src/scenes/snowpeak/SnowpeakScene.ts
src/main.ts                              改用 registerScenes
tests/helpers/worldChecks.ts             世界场景共用的测试工具
tests/...                                与上面一一对应
```

新增配置块（每个世界在自己的第一个任务里建；数值是初值，视觉检查时可以调）：

```ts
export const STARLAKE = {
  seed: 1107, playableHalf: 55, maxWalkSlopeDeg: 25, lakeRadius: 30,
  fireflies: 160, motes: 60, scatterRadius: 2.5, scatterTime: 3,
  ripples: 16, moonIntensity: 0.9, hemiIntensity: 0.35,
  maxDrawCalls: 220, maxTriangles: 600_000,
};
export const RAINGARDEN = {
  seed: 512, playableHalf: 50, maxWalkSlopeDeg: 20,
  rainDrops: 5000, rainBox: 30, rainSpeed: 9, puddles: 12, ripples: 16, splashInterval: 0.35,
  maxDrawCalls: 220, maxTriangles: 600_000,
};
export const SNOWPEAK = {
  seed: 4810, playableHalfX: 55, playableHalfZ: 70, maxWalkSlopeDeg: 25, cloudSeaDepth: 60,
  footprints: 80, footprintSpacing: 0.7, footprintLife: 40, drift: 600, gustTime: 4,
  maxDrawCalls: 220, maxTriangles: 600_000,
};
```

---

### Task 1: 门后世界的共用骨架，海边小镇迁移过去

**Files:**
- Create: `src/scenes/world/types.ts`, `src/scenes/world/WorldScene.ts`, `src/scenes/world/terrain.ts`, `src/scenes/registry.ts`, `tests/helpers/worldChecks.ts`
- Modify: `src/scenes/grassland/sky.ts`, `src/scenes/seaside/SeasideScene.ts`, `src/scenes/seaside/town.ts`（删掉 `buildReturnDoorGem`、`populateSeasideHeightfield`，地形改用 `buildHeightMesh`）, `src/main.ts`
- Test: `tests/scenes/world/worldScene.test.ts`, `tests/scenes/world/terrain.test.ts`, `tests/scenes/sky.test.ts`, `tests/scenes/registry.test.ts`；`tests/scenes/seaside/*.test.ts` 和 `tests/portal/route.test.ts` 改用共用工具

**Interfaces:**
- Consumes: 计划 4 的 `PortalDoor`、`GameScene`、`SceneContext`、`RoomBuild`、`followShadow`、`precompile`、`sampleHeightGrid`、`WORLD_DIAL`。
- Produces（后面所有任务都依赖）：

```ts
// src/scenes/world/types.ts
export interface Anchor { position: [number, number, number]; rotY: number }
export type Waypoint = [number, number, number];
export interface WorldLayout {
  heightAt(x: number, z: number): number;   // walkable ground
  returnDoor: Anchor;
  paths: Record<string, Waypoint[]>;        // each starts at the 'magic-door' spawn
  colliders: Box[];                         // Box from src/scenes/interior/layout.ts
}

// src/scenes/world/WorldScene.ts
export interface ReturnDoorSpec { anchor: Anchor; gemColor: number; spill?: { color: number; maxIntensity: number } }
export interface KeyLightSpec { color: number; intensity: number; direction: THREE.Vector3 }  // direction toward the light
export abstract class WorldScene implements GameScene {
  abstract readonly id: string;
  readonly scene: THREE.Scene;
  get physics(): PhysicsWorld;                       // throws before load()
  get interactables(): readonly Interactable[];
  get portals(): readonly Portal[];
  addInteractable(item: Interactable): void;
  /** Creates the physics world, awaits build(), then precompiles (the GameScene contract). */
  load(ctx: SceneContext, spawnId?: string): Promise<void>;
  protected abstract build(ctx: SceneContext, physics: PhysicsWorld): Promise<void>;
  /** The one shadow-casting light; shadow set up from LIGHTING; follows the player every update. */
  protected addKeyLight(spec: KeyLightSpec): THREE.DirectionalLight;
  /** PortalDoor 'magic-door' → { sceneId: 'interior', portalId: 'magic-door' }, ready = ctx.isReady('interior'),
   *  preparingPrompt '城堡那边正在准备…', lintel gem, optional spill light (intensity = openness × maxIntensity). */
  protected addReturnDoor(spec: ReturnDoorSpec): PortalDoor;
  /** Adds group and lights to the scene, interactables, colliders into physics, update and dispose. */
  protected addBuild(build: RoomBuild): void;
  protected addColliders(boxes: readonly Box[]): void;
  protected onUpdate(fn: (frame: FrameContext) => void): void;
  protected onDispose(fn: () => void): void;
  /** Set in build(): __goPlace(name) teleports to the last waypoint of places[name]. */
  protected places: Record<string, Waypoint[]>;
  /** Set in build(): the still pose looks from the spawn eye toward this point. */
  protected stillTarget: THREE.Vector3;
  /** 1.5 m outside the return door, yaw = anchor.rotY. Throws before load(). */
  getSpawn(spawnId?: string): SpawnPoint;
  stillPose(): StillPose;
  debugHooks(player: PlayerController): Record<string, unknown>;   // __player, __goPlace
  /** First call asks ctx.preload('interior'); then key-light follow, then the onUpdate callbacks in order. */
  update(frame: FrameContext): void;
  dispose(): void;
}

// src/scenes/world/terrain.ts
export function buildHeightMesh(opts: { heightAt: HeightFn; size: number; samples: number; name: string;
  colorAt(x: number, z: number, y: number, slope: number): THREE.ColorRepresentation }): THREE.Mesh;   // centred on the origin, receiveShadow
export function addHeightfield(physics: PhysicsWorld, heightAt: HeightFn, size: number, samples: number): void;

// src/scenes/grassland/sky.ts
export interface SkyOptions {
  horizon: THREE.Color; zenith: THREE.Color; glowColor: THREE.Color; glowDir: THREE.Vector3;
  discRadius: number;   // 0 = the grassland sun halo; > 0 = a crisp disc of this angular radius (radians), e.g. the moon
  stars: number;        // 0..1, fading out toward the horizon, twinkling with uTime
  wash: number;         // watercolour noise strength, 1 = grassland
}
export type SkyUniforms = Record<string, THREE.IUniform>;
/** GLSL: the sky uniforms plus `vec3 skyColor( vec3 dir )` (no paper grain, no tone mapping). */
export const SKY_GLSL: string;
export function createSky(opts?: Partial<SkyOptions>): { mesh: THREE.Mesh; uniforms: SkyUniforms; update(elapsed: number): void };

// src/scenes/registry.ts
export function registerScenes(manager: { register(id: string, factory: SceneFactory): void }): void;

// tests/helpers/worldChecks.ts
export function makeCtx(overrides?: Partial<SceneContext>): SceneContext;
export function sceneBudget(root: THREE.Object3D): { drawCalls: number; triangles: number; shadowLights: number };
export function lightSnapshot(root: THREE.Object3D): Array<[string, boolean]>;
export async function stageDurations(make: () => GameScene): Promise<number[]>;    // per-stage minimum over two runs
export function expectDisposesEverything(scene: GameScene): void;                  // call after load
export interface Zone { x0: number; x1: number; z0: number; z1: number; step: number }
export function expectReachable(scene: GameScene, zones: Zone[], heightAt: HeightFn): void;
export function expectWorldLayout(layout: WorldLayout, maxSlopeDeg: number, halfX: number, halfZ: number): void;
export function holdForward(scene: GameScene, player: PlayerController, seconds: number,
  check: (feet: THREE.Vector3) => void): void;   // run + jump forward, stepping physics and scene, check every frame
```

- [ ] **Step 1: 写失败的测试**

```ts
// tests/scenes/world/worldScene.test.ts（TestWorld：一块平地、一扇回程门，可选 rotY）
test('the spawn stands 1.5 m outside the return door facing away from it', async () => {
  // rotY 0：门在 (0,0,10) → 出生点 (0,0,8.5)，yaw 0；rotY π：门在 (0,0,-10) → 出生点 (0,0,-8.5)，yaw π
});
test('getSpawn before load throws', () => {});
test('the first update asks for the interior once', async () => { /* 两次 update → preload 记录 ['interior'] */ });
test('the return door leads to the interior and opens only when it is ready', async () => {
  // isReady false → '城堡那边正在准备…'；true → '推开门'；link() = { sceneId: 'interior', portalId: 'magic-door' }
});
test('the spill light follows the door by intensity only', async () => { /* lightSnapshot 前后相同；全开 = maxIntensity */ });
test('exactly one shadow-casting light, and it follows the player', async () => {});
test('addBuild wires interactables, colliders, updates and disposal', async () => {});
test('__goPlace teleports to the end of a place path', async () => {});
test('dispose frees everything', async () => { /* expectDisposesEverything */ });

// tests/scenes/world/terrain.test.ts
test('the height mesh and the heightfield both follow heightAt at the grid nodes', () => {
  // 网格顶点 y = heightAt(x, z)；castRayDown 在格点处与 heightAt 相差 < 0.01；colorAt 收到的 slope 在斜坡上 > 0
});

// tests/scenes/sky.test.ts
test('createSky() with no options reproduces the grassland sky', () => {
  // horizon / zenith / glow 颜色和方向与原常量相同；stars 0；discRadius 0；wash 1
});
test('options only change uniforms, so every sky shares one shader program', () => {
  // 两个不同参数的天空：material.vertexShader 和 fragmentShader 字符串相同
});
test('SKY_GLSL defines skyColor', () => { /* 包含 'vec3 skyColor( vec3 dir )' */ });

// tests/scenes/registry.test.ts
test('registers grassland, interior and the seaside; world factories load lazily', async () => {
  // 记录型 manager：'grassland'、'interior'、'seaside' 都在；除前两个外每个编号都在 WORLD_DIAL 里；
  // 世界的工厂返回 Promise，resolve 后 id 与注册编号一致
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/scenes/world tests/scenes/sky.test.ts tests/scenes/registry.test.ts`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现**

- `WorldScene`：内容从 `SeasideScene` 里搬过来，搬时不改行为。
  - 宝石：`OctahedronGeometry(0.14)` + `MeshBasicMaterial`，位置在门楣上方 0.32 米、墙面外 0.06 米（同 `buildReturnDoorGem`）。
  - 溢出的光：`PointLight(color, 0, 12, 1.4)`，`castShadow = false`，在门槛外侧 0.6 米、离地 1.6 米处。
- 天空：
  - 原来的 `FRAG` 拆成 `SKY_GLSL` 里的 `skyColor(dir)`，主函数只加纸纹和色调映射。
  - 星星：把方向按格子哈希出亮点，亮度用 `uTime` 慢慢闪烁，乘 `fade`。点亮的星星超过泛光阈值。
  - `discRadius > 0` 时，光晕换成一个边缘柔和的圆盘。
- 海边小镇：
  - `SeasideScene` 改为继承 `WorldScene`，原有分段保持不变。
  - 地形用 `buildHeightMesh` 和 `addHeightfield`，原来的颜色规则搬进 `colorAt`。
- `main.ts`：三行 `manager.register` 换成 `registerScenes(manager)`。
- `tests/helpers/worldChecks.ts`：把海边小镇测试里的 `makeCtx`、预算统计、分段计时、销毁检查、可达性检查和 `lightSnapshot` 提出来。海边小镇和路线测试改用它们，测试内容不变。

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过（海边小镇和路线的原有测试一个不少）

- [ ] **Step 5: 浏览器检查（控制者做）**

`?scene=grassland` 和 `?scene=seaside` 的天空、地形、回程门宝石与改动前一致；从大厅到小镇再回来仍然无缝。

- [ ] **Step 6: 提交并推送**

```bash
git add src tests
git commit -m "refactor: shared WorldScene, height terrain, parametric sky and scene registry; seaside moves onto them"
git push -u origin feat/plan5-three-worlds
```

---

### Task 2: 星空下的湖：湖、湖岸、船屋、萤火虫

**Files:**
- Create: `src/scenes/world/ripples.ts`, `src/scenes/starlake/layout.ts`, `lake.ts`, `shore.ts`, `fireflies.ts`, `StarlakeScene.ts`
- Modify: `src/config.ts`（`STARLAKE`）, `src/scenes/registry.ts`
- Test: `tests/scenes/world/ripples.test.ts`, `tests/scenes/starlake/layout.test.ts`, `starlakeScene.test.ts`, `fireflies.test.ts`；`tests/portal/route.test.ts` 加上星空下的湖

**Interfaces:**
- Consumes: Task 1 的全部接口。
- Produces:

```ts
// src/scenes/world/ripples.ts
export const RIPPLE_LIFE = 2;   // seconds
/** GLSL: uniform vec4 uRipples[RIPPLE_CAPACITY] (x, z, startTime, strength), uRippleTime;
 *  vec2 rippleSlope( vec2 xz ) — summed ring slopes, for perturbing a water normal. */
export function rippleGlsl(capacity: number): string;
export class RippleRings {
  constructor(capacity: number);
  readonly uniforms: { uRipples: { value: THREE.Vector4[] }; uRippleTime: { value: number } };
  spawn(x: number, z: number, strength?: number): void;   // reuses the oldest slot when full
  update(elapsed: number): void;
  activeCount(): number;
}

// src/scenes/starlake/layout.ts
export interface StarlakeLayout extends WorldLayout {
  waterY: number;
  shoreRadiusAt(angle: number): number;          // irregular shore, STARLAKE.lakeRadius ± 3
  jetty: { from: [number, number]; to: [number, number]; width: number; deckY: number };
  meadow: { center: [number, number]; radius: number };   // where the fireflies live
  treeline: { radius: number; base: number; terms: Array<[amp: number, freq: number, phase: number]> };
  treelineHeight(azimuth: number): number;       // base + Σ amp·sin(freq·az + phase)
  paths: Record<'jetty' | 'east-shore' | 'west-shore' | 'meadow', Waypoint[]>;
}
export function createStarlakeLayout(seed: number): StarlakeLayout;

// src/scenes/starlake/lake.ts
export function createLake(layout: StarlakeLayout, sky: SkyUniforms, ripples: RippleRings):
  { mesh: THREE.Mesh; update(elapsed: number): void; dispose(): void };

// src/scenes/starlake/fireflies.ts
export function createFireflies(layout: StarlakeLayout, seed: number): {
  fireflies: THREE.Points; motes: THREE.Points;
  update(dt: number, elapsed: number, player: THREE.Vector3): void;
  positionOf(i: number, out: THREE.Vector3): THREE.Vector3;
  homeOf(i: number, out: THREE.Vector3): THREE.Vector3;
  dispose(): void };

// src/scenes/starlake/StarlakeScene.ts
export class StarlakeScene extends WorldScene { readonly id = 'starlake' }
```

布局要求：
- **湖与湖岸**：
  - 湖心在原点，水面 `waterY = 0`，湖岸半径 `shoreRadiusAt(角度)` 带噪声起伏。
  - 湖岸外是一圈 15 到 20 米宽、可以走的草地和沙滩。
  - 再往外是坡度超过限制的林地山坡，外加边界墙兜底（半径 `STARLAKE.playableHalf + 3`）。
- **船屋与回程门**：
  - 船屋在北岸。回程门是船屋南墙上的门，`rotY = 0`；出生点面朝湖。
  - 船屋窗户透出暖光，材质颜色超过泛光阈值。
- **栈桥**：从船屋旁边的岸上伸进湖里约 14 米，宽 2.4 米。
- **护栏**（看不见，3 米高）：沿整条湖岸，栈桥接岸的地方留缺口；栈桥两侧和尽头也有。
- **萤火虫的草地**：在东岸。
- **远处的树林**：
  - 用 `treelineHeight` 生成一圈剪影，合并成一个网格。
  - 同一组参数传给湖面着色器，算出倒影。
  - 近处有几棵树、芦苇丛、石头。
- **湖面**：
  - 着色器用 `reflect(视线, 法线)` 去查 `skyColor`，所以星星和月亮会倒映在湖里。
  - 反射方向的仰角低于树林轮廓的那部分画成树林剪影的颜色。
  - 法线由 `rippleSlope` 和细小的噪声扰动。
  - 菲涅尔系数在 0.6 到 0.95 之间。
  - 湖面不倒映岸边的近景，这是构建者的取舍，省掉一遍渲染。
- **萤火虫**：
  - `STARLAKE.fireflies` 只，各自绕着自己的“家”慢慢游荡，家在草地和芦苇上方 0.5 到 2.5 米。
  - 玩家进入 `scatterRadius` 范围后，附近的萤火虫往外散开，`scatterTime` 秒后飞回家附近。
  - 用 `Points`，加法混合，圆形柔光点，亮度超过泛光阈值。
- **光点**：`STARLAKE.motes` 个，在湖面上方缓慢漂浮，不受玩家影响。
- **光照与夜空**：
  - 月光是一盏蓝白色的主光，颜色 `0xc8d4ff`，强度 `moonIntensity`，从湖对面斜照过来，投射阴影。
  - 半球光：天空 `0x3a4a7a`，地面 `0x1a1f2e`，强度 `hemiIntensity`。
  - 天空：地平线 `0x2a3560`，天顶 `0x0b1030`，`discRadius 0.03`，`stars 1`，`wash 0.6`，月亮的方向和主光一致。
  - 雾用地平线颜色。
- **回程门**：
  - 宝石颜色 `0x4b4a9e`。
  - `spill: { color: 0xffd9a0, maxIntensity: 2.5 }`：门一开，大厅的暖光就洒到夜晚的湖岸上。
- **分段加载**：布局、地形、湖面、船屋和栈桥、树和树林、萤火虫、物理、回程门，各段之间 `await ctx.yieldFrame()`。
- **注册**：在 `registry.ts` 里加上 `'starlake'`。

- [ ] **Step 1: 写失败的测试**

```ts
// tests/scenes/world/ripples.test.ts
test('ripple rings never exceed capacity and the oldest is replaced', () => {
  // capacity 4：spawn 6 次 → activeCount 4，最早的两个被后来的替换
});
test('a ring expires RIPPLE_LIFE seconds after it starts', () => {});

// tests/scenes/starlake/layout.test.ts
test('the layout passes the shared world checks', () => { /* expectWorldLayout(layout, 25, 55, 55) */ });
test('the shoreline fence covers the whole shore except where the jetty meets it', () => {
  // 每 2° 一条射线，从岸外 5 米、离地 1 米处朝湖心打：除了栈桥两侧缝隙，每条都在越过 shoreRadiusAt 之前打中碰撞体
});
test('the jetty deck is walkable from the shore', () => { /* 栈桥面与岸的高差 ≤ PLAYER.stepHeight */ });

// tests/scenes/starlake/fireflies.test.ts
test('fireflies scatter from a player standing among them and come home after they leave', () => {
  // 玩家站在草地中心 0.5 秒：任何萤火虫离玩家身体（脚到脚上 1.8 米）的水平距离都 ≥ PLAYER.capsuleRadius + 0.3；
  // 玩家走开后 scatterTime + 2 秒：每只都在离家 1.5 米以内；全程都高于地面 0.2 米
});
test('fireflies and motes are one draw call each and glow above the bloom threshold', () => {});

// tests/scenes/starlake/starlakeScene.test.ts（真实 Rapier + PlayerController）
test('the player can walk from the boathouse to the jetty tip, both shores and the meadow', async () => {});
test('the shoreline fence and jetty rails hold a running, jumping player', async () => {
  // 东岸和西岸各朝湖、栈桥中段朝两侧、栈桥尽头朝前：holdForward 5 秒，脚始终在湖岸或栈桥上，不低于 waterY + 0.2
});
test('the spawn is on the ground and not inside a collider', async () => {});
test('stays within the draw-call and triangle budget with one shadow-casting light', async () => {});
test('load yields between stages and no stage runs longer than 30 ms in tests', async () => {});
test('dispose frees geometries, materials and the physics world', async () => {});
test('the lake shader reads the same treeline terms as the silhouette', async () => {
  // lake.mesh.material.uniforms 里的树林参数 = layout.treeline.terms
});

// tests/portal/route.test.ts：路线测试改成按世界参数化，加入 { dial: 1, id: 'starlake' }
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/scenes/world/ripples.test.ts tests/scenes/starlake tests/portal/route.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 `ripples.ts`、`layout.ts`、`lake.ts`、`shore.ts`、`fireflies.ts`、`StarlakeScene.ts`，在 `registry.ts` 注册**

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过；打包输出里有单独的 starlake 代码块

- [ ] **Step 5: 浏览器检查（控制者做）**

- `?scene=starlake&debug=1`：
  - 夜晚安静，星星在闪，湖面倒映着星空和月亮，树林的倒影和剪影对得上。
  - 走进草地，萤火虫散开又飞回来。
  - 画风与其他场景一致，暗部不是死黑。
  - 用 `__goPlace` 逐处看：Draw calls ≤ 220。
- 从大厅出发，转盘转到星空下的湖：
  - 门里的夜色和大厅的暖光对比自然。
  - 走过去，回头推开船屋的门：门里是大厅，暖光洒在湖岸上，大厅不泛白。
- 控制台干净。

- [ ] **Step 6: 提交并推送**

```bash
git add src tests
git commit -m "feat: starlit lake with mirror water, boathouse, jetty, fireflies and a return door"
git push
```

---

### Task 3: 星空下的湖的互动物件

**Files:**
- Create: `src/scenes/starlake/props.ts`
- Modify: `src/scenes/grassland/sky.ts`（流星）, `src/scenes/starlake/lake.ts`（灯笼倒影）, `src/scenes/starlake/StarlakeScene.ts`
- Test: `tests/scenes/starlake/props.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `RoomBuild` 流程和测试工具；Task 2 的 `StarlakeLayout`、`RippleRings`、湖和天空的 uniforms；计划 3 的 `Toggle`、`Swing`、`Pulse`。
- Produces:

```ts
// src/scenes/starlake/props.ts
export function createStarlakeProps(layout: StarlakeLayout, fx: {
  sky: SkyUniforms; lake: { setGlint(i: number, pos: THREE.Vector3, intensity: number): void }; ripples: RippleRings;
}): RoomBuild;
// sky.ts：新增 uniform uMeteor (vec4: azimuth, elevation, progress 0..1, active 0/1)，skyColor 里画一道划过的流星
// lake.ts：新增 setGlint(i, pos, intensity)，最多 4 个，在湖面画出摇晃的竖向灯影
```

物件清单（`A / B` 表示关着时 A、开着时 B）：

| 物件 | 位置 | 行为 | 提示文字 |
|---|---|---|---|
| 栈桥灯笼（4 盏，各自互动） | 栈桥两侧的柱子上 | 灯笼材质在暗和亮之间切换，亮时超过泛光阈值；同时更新湖面上对应的灯影 | `点亮灯笼` / `熄灭灯笼` |
| 小船 | 栈桥尽头 | 顺着栈桥方向漂出约 3 米，再由一根绳子慢慢拉回原位（阻尼弹簧），一边漂一边 `Swing` 摇晃；船头每 0.6 秒留一圈涟漪 | `推一下小船` |
| 扁石 | 栈桥根部岸边的一小堆 | 打水漂：弹跳 3 到 5 次，每次留一圈涟漪，最后沉下去。3 颗轮流用，3 颗都在飞时提示为 `null` | `打个水漂` |
| 望远镜 | 栈桥根部的三脚架 | 镜筒抬起（1 秒），然后一颗流星划过镜筒指向的那片天（2 秒），再放下；动画期间提示为 `null` | `看看星星` |
| 风铃 | 船屋屋檐下 | 几根管子各自 `Swing`，相位错开 | `碰一下风铃` |

另外：
- **不能互动的杂物**：船屋边的木桶、绳圈、渔网、长椅、晾着的桨。
- 小船、风铃、望远镜不加碰撞体（会动的部件没有碰撞体）；灯笼柱和三脚架有。

- [ ] **Step 1: 写失败的测试**

```ts
test('the lake has between 5 and 10 interactables (the return door not counted)', () => {});
test('lanterns toggle without adding or hiding lights and light their glint on the lake', () => {
  // lightSnapshot 前后相同；点亮一盏 → 材质亮度 > 0.85，setGlint 收到该盏位置与 intensity > 0；熄灭 → intensity 0
});
test('at most three skipping stones are in flight', () => {
  // 连按 5 次：飞行中的石子 3 颗，提示为 null；每颗弹跳 3 到 5 次，每次弹跳生成一圈涟漪，落点都在湖面以内
});
test('the pushed boat drifts out and comes back to its mooring', () => {
  // interact → 最远离开系泊点 2.5 到 3.5 米；10 秒后回到 0.1 米以内
});
test('the telescope shows one meteor and cannot be used while it is moving', () => {
  // interact → 提示为 null；uMeteor.active 在 1 到 3 秒间为 1；4 秒后提示恢复，active 回到 0
});
test('every interactable is reachable: some standing point within reach sees it unoccluded', async () => {
  // expectReachable：湖岸一圈和栈桥
});
test('every interactable mesh owns its material', () => {});
test('the whole lake stays within budget after adding props', async () => {});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/scenes/starlake/props.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 `props.ts`、流星和灯影，在 `StarlakeScene.build` 里用 `addBuild` 接入（单独一段，前后 `yieldFrame`）**

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过

- [ ] **Step 5: 浏览器检查（控制者做）**

逐个试互动物件：
- 灯笼的倒影在湖面上摇晃。
- 打水漂的涟漪一圈圈散开。
- 流星从望远镜指的那片天划过。
- 控制台干净，Draw calls ≤ 220。

- [ ] **Step 6: 提交并推送**

```bash
git add src tests
git commit -m "feat: starlit lake interactables — jetty lanterns, drifting boat, skipping stones, telescope meteor, wind chime"
git push
```

---

### Task 4: 雨中花园：围墙花园、温室、雨和水洼

**Files:**
- Create: `src/scenes/raingarden/layout.ts`, `garden.ts`, `greenhouse.ts`, `rain.ts`, `water.ts`, `RaingardenScene.ts`
- Modify: `src/config.ts`（`RAINGARDEN`）, `src/scenes/registry.ts`, `src/scenes/grassland/flowers.ts`（如需要，给 `createFlowers` 加可选的每簇数量参数）
- Test: `tests/scenes/raingarden/layout.test.ts`, `raingardenScene.test.ts`, `rain.test.ts`, `greenhouse.test.ts`；`tests/portal/route.test.ts` 加上雨中花园

**Interfaces:**
- Consumes: Task 1；Task 2 的 `RippleRings`、`rippleGlsl`；`createFlowers`。
- Produces:

```ts
// src/scenes/raingarden/layout.ts
export interface RaingardenLayout extends WorldLayout {
  greenhouse: { interior: THREE.Box3; door: Anchor };   // door anchor: threshold centre, +Z points into the greenhouse
  shed: { center: [number, number, number]; size: [number, number, number] };   // return door is in its north wall
  pond: { center: [number, number]; radius: number; waterY: number };
  puddles: Array<{ center: [number, number]; radius: number }>;   // RAINGARDEN.puddles, all on paths
  flowerBeds: Array<{ center: [number, number]; radius: number }>;
  isSheltered(p: THREE.Vector3Like): boolean;   // inside greenhouse.interior (plan 6 muffles the rain with it)
  paths: Record<'pond' | 'greenhouse' | 'arbour' | 'birdhouse', Waypoint[]>;
}
export function createRaingardenLayout(seed: number): RaingardenLayout;

// src/scenes/raingarden/rain.ts
/** RAINGARDEN.rainDrops slanted streaks in a RAINGARDEN.rainBox cube wrapped around the camera; one draw call.
 *  Fragments inside any shelter box are discarded. */
export function createRain(shelters: THREE.Box3[]): { mesh: THREE.Mesh; shelterUniform: THREE.Vector3[];
  update(elapsed: number, camera: THREE.Vector3): void; dispose(): void };

// src/scenes/raingarden/water.ts
/** Puddles and the pond: dark sky-tinted water with procedural raindrop rings plus RippleRings. */
export function createGardenWater(layout: RaingardenLayout, sky: SkyUniforms, ripples: RippleRings):
  { group: THREE.Group; update(elapsed: number): void; dispose(): void };
/** Spawns a splash ring at the feet every RAINGARDEN.splashInterval seconds while the player walks inside a puddle. */
export function createSplashes(layout: RaingardenLayout, ripples: RippleRings):
  { update(dt: number, feet: THREE.Vector3): void };

// src/scenes/raingarden/greenhouse.ts
export function createGreenhouse(layout: RaingardenLayout, physics: PhysicsWorld): RoomBuild;   // glass house + door interactable
```

布局要求：
- **地形与边界**：
  - 一座约 100 × 100 米的围墙花园，地面基本平坦，略有起伏，可走坡度不超过 `RAINGARDEN.maxWalkSlopeDeg`。
  - 四周是 2.6 米高的砖石围墙，上面加 1.4 米看不见的碰撞体，墙内侧种树篱。
  - 墙外是树的剪影，雨雾收边，外加边界墙兜底。
- **园内**：
  - 碎石小路交叉通向中央的圆形池塘，池塘里有睡莲叶。
  - 几个花坛开满花（复用 `createFlowers`）。
  - 一道玫瑰拱门、几丛开花的灌木、几棵树。
- **回程门**：
  - 南墙边的小棚屋，门开在棚屋北墙上，`rotY = π`；出生点面朝北，看着花园。
  - 宝石颜色 `0x5f9e4f`。
- **温室**：
  - 在北边，约 12 × 7 米，4 米高。
  - 玻璃板是半透明的上色材质，不透明度约 0.25，外加深色窗格。
  - 墙和屋顶有碰撞体。
  - 里面有育苗台、盆栽、一些热带植物。
- **温室门**：
  - 铰链门，用 `Toggle(INTERIOR.doorSwingTime)`。
  - 关门碰撞体用运动学刚体，做法同 `PortalDoor`：完全关上时在门洞里，其他时候移到 y = −1000。
  - 玩家离门槛不到 `PORTAL.closeClearance` 时不能关门，提示为 `null`。
  - 提示：`推开温室门` / `关上温室门`。
- **雨**：
  - 雨丝是细长的半透明四边形，绕 y 轴朝向相机，稍微倾斜，不写深度。
  - 温室内部那个盒子里的雨丝在片元里丢弃。
- **水洼与池塘**：
  - 水面颜色是偏暗、带天空倒影的水色，加上按时间哈希出的雨点涟漪（不占 CPU）。
  - 玩家走进水洼时，脚下按间隔溅起一圈涟漪。
  - 池塘和水洼共用一个 `RippleRings(RAINGARDEN.ripples)`。
- **光照与天空**：
  - 阴天。主光 `0xdfe6ee`，强度 1.6，从高处照下来，投射阴影。
  - 半球光：天空 `0xb9c6d2`，地面 `0x55654a`，强度 1.0。
  - 天空：地平线 `0xb7c0c6`，天顶 `0x8d99a6`，`glowColor` 黑色，`stars 0`，`wash 1.4`。
  - 雾是灰绿色，从 30 米到 160 米。
  - 湿润的感觉靠偏暗的地面和墙面颜色。
- **分段加载**：布局、地形、围墙和树篱、花和树、棚屋、温室、水、雨、物理、回程门，各段之间 `yieldFrame`。
- **注册**：在 `registry.ts` 里加上 `'raingarden'`。

- [ ] **Step 1: 写失败的测试**

```ts
// tests/scenes/raingarden/layout.test.ts
test('the layout passes the shared world checks', () => { /* expectWorldLayout(layout, 20, 50, 50) */ });
test('every puddle lies on a path and no puddle overlaps the pond', () => {});
test('the greenhouse door opens into its interior box', () => {});

// tests/scenes/raingarden/rain.test.ts
test('rain is clipped inside the greenhouse and isSheltered matches it', () => {
  // createRain([greenhouse.interior]).shelterUniform 等于该盒子的 min/max；
  // isSheltered：温室中心 true，门外 1 米 false，棚屋里 false，花园中心 false
});
test('rain is one draw call that never gets culled', () => {});

// tests/scenes/raingarden/greenhouse.test.ts（真实 Rapier）
test('the shut greenhouse door blocks the doorway and an open one does not', () => {});
test('the greenhouse door cannot be closed on the player', () => {
  // 全开；玩家站在门槛外 0.3 米 → 提示 null，interact 无效；退到 1 米外 → '关上温室门'
});

// tests/scenes/raingarden/raingardenScene.test.ts
test('the player can walk from the shed to the pond, the arbour, the birdhouse and into the greenhouse', async () => {
  // 'greenhouse' 路线：走到门前，interact 推开温室门，推进 doorSwingTime，再走进去
});
test('the garden walls hold a running, jumping player', async () => {
  // 四面墙各朝外 holdForward 5 秒：始终在墙内，不高于墙内地面 + 1.5（跳跃除外）
});
test('walking through a puddle splashes at the feet, standing still does not', async () => {
  // 穿过水洼 2 秒 → 涟漪数 ≈ 2 / splashInterval（±1），每圈都在该水洼内；站着 2 秒 → 不增加
});
test('the spawn is on the ground and not inside a collider', async () => {});
test('stays within the draw-call and triangle budget with one shadow-casting light', async () => {});
test('load yields between stages and no stage runs longer than 30 ms in tests', async () => {});
test('dispose frees geometries, materials and the physics world', async () => {});

// tests/portal/route.test.ts：加入 { dial: 2, id: 'raingarden' }
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/scenes/raingarden tests/portal/route.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 `layout.ts`、`garden.ts`、`greenhouse.ts`、`rain.ts`、`water.ts`、`RaingardenScene.ts`，在 `registry.ts` 注册**

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过；打包输出里有单独的 raingarden 代码块

- [ ] **Step 5: 浏览器检查（控制者做）**

- `?scene=raingarden&debug=1`：
  - 细雨绵绵，雨丝不刺眼，水洼和池塘里雨点涟漪不断。
  - 走进水洼会溅起涟漪；推开温室门走进去，里面不下雨，抬头能看到雨打在玻璃外面。
  - 画面湿润、治愈，不灰暗压抑。
  - Draw calls ≤ 220。
- 从大厅转盘到雨中花园走一个来回：门里看得到雨，回程门里看得到大厅。
- 控制台干净。

- [ ] **Step 6: 提交并推送**

```bash
git add src tests
git commit -m "feat: rain garden with walled beds, glass greenhouse, rain, puddles, pond and a return door"
git push
```

---

### Task 5: 雨中花园的互动物件

**Files:**
- Create: `src/scenes/world/burst.ts`, `src/scenes/raingarden/props.ts`
- Modify: `src/scenes/raingarden/RaingardenScene.ts`
- Test: `tests/scenes/world/burst.test.ts`, `tests/scenes/raingarden/props.test.ts`

**Interfaces:**
- Consumes: Task 1；Task 4 的 `RaingardenLayout`、`RippleRings`、温室；计划 3 的 `Toggle`、`Swing`、`Spinner`、`Pulse`。
- Produces:

```ts
// src/scenes/world/burst.ts
/** Pooled one-shot particles under gravity; one Points draw call, fades over `life`. */
export class ParticleBurst {
  constructor(opts: { capacity: number; color: number; size: number; gravity: number; life: number; seed: number });
  readonly points: THREE.Points;
  /** Emits up to `count` (fewer when the pool is full: the oldest are reused). */
  emit(origin: THREE.Vector3, count: number, speed: number, spread: number): void;
  update(dt: number): void;
  get alive(): number;
  dispose(): void;
}

// src/scenes/raingarden/props.ts
export function createRaingardenProps(layout: RaingardenLayout, ripples: RippleRings): RoomBuild;
```

物件清单（加上 Task 4 的温室门，一共 8 个）：

| 物件 | 位置 | 行为 | 提示文字 |
|---|---|---|---|
| 温室天窗 | 温室屋脊（从温室里够得着，`reach` 3.5） | 两扇窗板向上推开 | `推开天窗` / `关上天窗` |
| 花枝（2 处，各自互动） | 小路边开花的灌木；玫瑰拱门 | `Swing` 摇晃，同时洒下一阵水珠（40 颗）和几片花瓣 | `摇一摇花枝` |
| 睡莲叶 | 池塘边 | 叶子一侧翘起又落回（`Pulse`），叶上的水滑落，落点一圈涟漪 | `拨一下荷叶` |
| 鸟屋 | 一棵树上 | 一只小鸟探出头左右看看，再缩回去（1.6 秒），期间提示为 `null` | `敲敲鸟屋` |
| 小风车 | 花坛里 | `Spinner` | `转一下小风车` |
| 园灯（5 盏，一个开关） | 开关在棚屋门边的墙上，灯沿小路 | 材质颜色在暗和亮之间切换，不加灯 | `点亮园灯` / `熄灭园灯` |

另外：
- **不能互动的杂物**：水壶、花盆、木推车、长椅、雨靴、一把靠在墙边的伞。
- 水珠和花瓣共用一个 `ParticleBurst`（容量 120，水珠蓝白色，重力 −9.8，寿命 1.2 秒）。

- [ ] **Step 1: 写失败的测试**

```ts
// tests/scenes/world/burst.test.ts
test('a burst never holds more particles than its capacity', () => { /* 容量 50：emit 3 × 40 → alive 50 */ });
test('particles fall under gravity and are all gone after their life', () => {});

// tests/scenes/raingarden/props.test.ts
test('the garden has between 5 and 10 interactables (the return door not counted)', async () => {});
test('shaking a branch swings it and drops water that falls and fades', () => {});
test('the bird hides again and cannot be knocked out twice at once', () => {});
test('garden lamps toggle without adding or hiding lights', () => {});
test('the lily pad spills a ripple onto the pond', () => {});
test('every interactable is reachable: some standing point within reach sees it unoccluded', async () => {
  // 温室门推开后，区域包括温室内部
});
test('every interactable mesh owns its material', () => {});
test('the whole garden stays within budget after adding props', async () => {});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/scenes/world/burst.test.ts tests/scenes/raingarden/props.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 `burst.ts`、`props.ts`，在 `RaingardenScene.build` 里用 `addBuild` 接入（单独一段）**

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过

- [ ] **Step 5: 浏览器检查（控制者做）**

逐个试互动物件，水珠落下的手感自然，园灯在雨里显得温暖。控制台干净，Draw calls ≤ 220。

- [ ] **Step 6: 提交并推送**

```bash
git add src tests
git commit -m "feat: rain garden interactables — roof vent, dripping branches, lily pad, birdhouse, pinwheel, garden lamps"
git push
```

---

### Task 6: 雪山山顶：山脊、云海、风雪、经幡、脚印

**Files:**
- Create: `src/scenes/snowpeak/layout.ts`, `summit.ts`, `cloudsea.ts`, `wind.ts`, `footprints.ts`, `SnowpeakScene.ts`
- Modify: `src/config.ts`（`SNOWPEAK`）, `src/scenes/registry.ts`, `src/scenes/grassland/clouds.ts`
- Test: `tests/scenes/snowpeak/layout.test.ts`, `snowpeakScene.test.ts`, `wind.test.ts`, `footprints.test.ts`；`tests/scenes/atmosphere.test.ts`（云的新参数）；`tests/portal/route.test.ts` 加上雪山山顶

**Interfaces:**
- Consumes: Task 1。
- Produces:

```ts
// src/scenes/grassland/clouds.ts
export function createClouds(seed: number, count?: number,
  opts?: { color?: number; minHeight?: number; maxHeight?: number; fieldRadius?: number }): { group: THREE.Group; update(dt: number): void };
// 不传 opts 时与现在完全相同

// src/scenes/snowpeak/layout.ts
export interface SnowpeakLayout extends WorldLayout {
  hut: { center: [number, number, number]; size: [number, number, number]; deck: THREE.Box3 };   // return door in its south wall
  summit: [number, number, number];        // the bell frame
  cloudSeaY: number;                        // summit ground − SNOWPEAK.cloudSeaDepth
  railings: Array<[[number, number], [number, number]]>;   // invisible 3 m cliff-edge fences, as segments
  isSnow(x: number, z: number): boolean;    // false on the hut deck and bare rocks
  paths: Record<'summit' | 'cairn' | 'ledge' | 'sled', Waypoint[]>;
}
export function createSnowpeakLayout(seed: number): SnowpeakLayout;

// src/scenes/snowpeak/wind.ts
export interface Wind {
  readonly strength: { value: number };    // 1 calm .. 3 in a gust; shared by drift and flags
  gust(seconds: number): void;             // restarts the gust; never stacks
  update(dt: number): void;
}
export function createWind(): Wind;
export function createDrift(wind: Wind): { points: THREE.Points; update(dt: number, elapsed: number, camera: THREE.Vector3): void; dispose(): void };
export function createPrayerFlags(lines: Array<[THREE.Vector3, THREE.Vector3]>, wind: Wind):
  { mesh: THREE.Mesh; update(elapsed: number): void; dispose(): void };

// src/scenes/snowpeak/footprints.ts
export function createFootprints(layout: SnowpeakLayout): {
  mesh: THREE.InstancedMesh;
  update(dt: number, feet: THREE.Vector3): void;   // grounded = |feet.y − heightAt| < 0.08
  count(): number;
  printAt(i: number, out: THREE.Vector3): THREE.Vector3;
  dispose(): void };

// src/scenes/snowpeak/SnowpeakScene.ts
export class SnowpeakScene extends WorldScene { readonly id = 'snowpeak'; readonly wind: Wind }
```

布局要求：
- **地形**：
  - 一道南北走向的宽阔雪脊，可走范围约 110 × 140 米。
  - 小屋在北端，山顶在南端，比小屋高约 18 米。
  - 路线坡度不超过 `SNOWPEAK.maxWalkSlopeDeg`。
  - 东西两侧和南端外是陡峭的悬崖，一直落进云海。
- **护栏**：沿悬崖边的折线放看不见的 3 米高护栏，外加边界墙兜底。
- **小屋与回程门**：
  - 石砌木顶的小屋，屋顶积雪，门前有一块木平台（不算雪地）。
  - 回程门在小屋南墙上，`rotY = 0`；出生点面朝南，看着山脊和山顶。
  - 宝石颜色 `0xe8eef2`。
- **云海**：
  - 在 `cloudSeaY` 处铺一大片平面，着色器做慢慢翻涌、带色阶的云，远处融进地平线颜色。
  - `createClouds` 在云海上下生成十几朵云。
  - 几座远处的雪峰从云海里伸出来，合并成一个网格，雾让它们淡出。
- **风与飘雪**：
  - 飘雪：`SNOWPEAK.drift` 个雪粒，在相机周围贴近地面被风吹着走，速度乘 `wind.strength`。
  - 经幡：小屋到一根木杆、山顶木架四周各拉几串，布条在顶点着色器里飘动，幅度乘 `wind.strength`。
  - 起风（Task 7 由铃触发）：`gust(SNOWPEAK.gustTime)`，`strength` 在 0.3 秒内升到 3，最后 1 秒落回 1。
- **脚印**：
  - 玩家在雪地上每水平走过 `footprintSpacing` 米留一个脚印。
  - 左右交替，偏离行进方向 0.12 米，朝向和行进方向一致。
  - 位置是 `heightAt + 0.01`。
  - 在 `footprintLife` 秒内慢慢褪成雪色；用环形缓冲，上限 `SNOWPEAK.footprints`。
- **光照与天空**：
  - 高原阳光。主光 `0xfff6ea`，强度 4.2，投射阴影。
  - 半球光：天空 `0xcfe0ff`，地面 `0x9aa6b8`，强度 0.8。
  - 天空：地平线 `0xdfe9f2`，天顶 `0x3f78c0`，`wash 0.8`。
  - 雪的颜色要选得让被阳光照到的雪线性亮度在 0.75 左右，不触发泛光。
  - 雾是淡蓝色，很远才起。
- **分段加载**：布局、地形、小屋、远处雪峰和云、云海、经幡、飘雪和脚印、物理、回程门，各段之间 `yieldFrame`。
- **注册**：在 `registry.ts` 里加上 `'snowpeak'`。

- [ ] **Step 1: 写失败的测试**

```ts
// tests/scenes/atmosphere.test.ts（补充）
test('createClouds honours colour and height range and is unchanged without options', () => {});

// tests/scenes/snowpeak/layout.test.ts
test('the layout passes the shared world checks', () => { /* expectWorldLayout(layout, 25, 55, 70) */ });
test('the hut deck and rocks are not snow; open slopes are', () => {});
test('the summit is about 18 m above the hut door', () => {});

// tests/scenes/snowpeak/wind.test.ts
test('a gust rises to 3 and settles back to 1 within the gust time', () => {});
test('ringing again during a gust restarts it without stacking', () => {
  // gust；2 秒后再 gust：strength 最大值仍为 3，回到 1 的时间从第二次算起
});
test('drift and flags read the shared wind strength', () => {});

// tests/scenes/snowpeak/footprints.test.ts
test('footprints appear only while walking on snow, alternate sides, sit on the ground and are capped', () => {
  // 雪地上直线走 10 米 → count = 14 ± 1，左右交替，每个 y 与 heightAt + 0.01 相差 < 0.02；
  // 原地站 3 秒 → 不增加；脚离地 0.5 米走 3 米 → 不增加；在小屋木平台上走 → 不增加；
  // 走 1000 米 → count ≤ SNOWPEAK.footprints
});

// tests/scenes/snowpeak/snowpeakScene.test.ts
test('the player can walk from the hut to the summit, the cairn, the ledge and the sled slope', async () => {});
test('the cliff railings hold a running, jumping player', async () => {
  // 东、西悬崖边和南端观景台各朝外 holdForward 5 秒：脚不低于该处 heightAt − 0.2，不越过护栏线
});
test('the spawn is on the ground and not inside a collider', async () => {});
test('stays within the draw-call and triangle budget with one shadow-casting light', async () => {});
test('load yields between stages and no stage runs longer than 30 ms in tests', async () => {});
test('dispose frees geometries, materials and the physics world', async () => {});

// tests/portal/route.test.ts：加入 { dial: 3, id: 'snowpeak' }
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/scenes/snowpeak tests/scenes/atmosphere.test.ts tests/portal/route.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 `layout.ts`、`summit.ts`、`cloudsea.ts`、`wind.ts`、`footprints.ts`、`SnowpeakScene.ts`，扩展 `createClouds`，在 `registry.ts` 注册**

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过；打包输出里有单独的 snowpeak 代码块

- [ ] **Step 5: 浏览器检查（控制者做）**

- `?scene=snowpeak&debug=1`：
  - 辽阔孤独：云海在脚下翻涌，远处雪峰露出云海，经幡在风里飘。
  - 雪不过曝，阴影是冷色。
  - 回头能看到一路的脚印。
  - Draw calls ≤ 220。
- 从大厅转盘到雪山山顶走一个来回。门里的雪亮而不刺眼。
- 控制台干净。

- [ ] **Step 6: 提交并推送**

```bash
git add src tests
git commit -m "feat: snowy summit with a sea of clouds, wind-blown snow, prayer flags, footprints and a return door"
git push
```

---

### Task 7: 雪山山顶的互动物件

**Files:**
- Create: `src/scenes/snowpeak/props.ts`
- Modify: `src/scenes/snowpeak/SnowpeakScene.ts`
- Test: `tests/scenes/snowpeak/props.test.ts`

**Interfaces:**
- Consumes: Task 1；Task 5 的 `ParticleBurst`；Task 6 的 `SnowpeakLayout`、`Wind`；计划 3 的 `Toggle`、`Swing`、`Pulse`。
- Produces: `createSnowpeakProps(layout: SnowpeakLayout, wind: Wind): RoomBuild`

物件清单：

| 物件 | 位置 | 行为 | 提示文字 |
|---|---|---|---|
| 山顶的铃 | 山顶木架 | 铃 `Swing`；`wind.gust(SNOWPEAK.gustTime)`；山脊上扬起一大片雪（`ParticleBurst` 发 80 颗，被风带着往一侧飘） | `敲响山顶的铃` |
| 雪人 | 小屋旁的雪地 | 每按一次长出一节，用 0.6 秒从小变大：底座 → 身子 → 头（带石子眼睛和树枝手）；再按就推倒，散成一阵雪，回到空地 | `滚个雪球` → `再滚一个` → `给雪人安个头` → `推倒雪人` |
| 冰镐 | 插在小屋门口的雪里 | 拔出后靠在墙上；再按插回去 | `拔出冰镐` / `插回冰镐` |
| 石堆 | 山顶路边 | 每按一次往上放一块石头，放到第 5 块就不能再放（提示为 `null`） | `往石堆上添一块石头` |
| 提灯 | 小屋窗边的钩子 | 材质颜色在暗和亮之间切换，不加灯 | `点亮提灯` / `熄灭提灯` |
| 松枝 | 小屋旁的一棵矮松 | `Swing`，枝上的积雪落下（`ParticleBurst` 发 30 颗） | `摇一摇松枝` |
| 雪橇 | 小屋旁缓坡的顶上 | 沿固定的路线滑下约 8 米，先快后慢停住；再按拉回坡顶 | `推一下雪橇` / `把雪橇拉回来` |

另外：
- **不能互动的杂物**：小屋边的柴堆、雪铲、木箱、路标杆。
- 雪橇、冰镐、雪人不加碰撞体；石堆有。
- 两种雪的粒子共用一个 `ParticleBurst`（容量 160，白色，重力 −3，寿命 2.5 秒）。

- [ ] **Step 1: 写失败的测试**

```ts
test('the summit has between 5 and 10 interactables (the return door not counted)', () => {});
test('ringing the bell starts a gust and throws up snow', () => { /* wind.strength 在 0.5 秒后 > 2.5；burst.alive > 0 */ });
test('the snowman grows in three stages and is knocked down by the fourth press', () => { /* 提示文字依次变化，第 4 次后回到 '滚个雪球' */ });
test('the cairn stops growing at five stones', () => { /* 连按 8 次：石头 5 块，提示为 null */ });
test('the sled slides down and is pulled back to the top', () => {});
test('the lantern toggles without adding or hiding lights', () => {});
test('every interactable is reachable: some standing point within reach sees it unoccluded', async () => {});
test('every interactable mesh owns its material', () => {});
test('the whole summit stays within budget after adding props', async () => {});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/scenes/snowpeak/props.test.ts`
Expected: FAIL

- [ ] **Step 3: 实现 `props.ts`，在 `SnowpeakScene.build` 里用 `addBuild` 接入（单独一段）**

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build`
Expected: 全部通过

- [ ] **Step 5: 浏览器检查（控制者做）**

逐个试互动物件：敲铃后风雪扬起、经幡猎猎作响，然后慢慢平息；雪人、雪橇的动作自然。控制台干净，Draw calls ≤ 220。

- [ ] **Step 6: 提交并推送**

```bash
git add src tests
git commit -m "feat: summit interactables — bell and gust, snowman, ice axe, cairn, lantern, snowy pine, sled"
git push
```

---

### Task 8: 收尾：删掉占位提示，整条路线走一遍

**Files:**
- Modify: `src/portal/PortalDoor.ts`, `src/scenes/interior/magicDoor.ts`, `src/scenes/world/WorldScene.ts`, `src/scenes/seaside/SeasideScene.ts`（如果还有 `unavailablePrompt`）
- Test: `tests/portal/portalDoor.test.ts`, `tests/scenes/interior/magicDoor.test.ts`, `tests/scenes/registry.test.ts`, `tests/portal/budget.test.ts`（新建）

**Interfaces:**
- Consumes: 前面所有任务。
- Produces:
  - `PortalDoorOptions` 去掉 `unavailablePrompt`。`target()` 返回 `null` 时，门的提示为 `null`：不高亮，也推不开。
  - `magicDoor` 的 `target` 保留 `ctx.has(id)` 的判断作为防御。

- [ ] **Step 1: 写失败的测试**

```ts
// tests/scenes/registry.test.ts
test('every dial world is registered', () => { /* WORLD_DIAL 的四个编号都在 */ });

// tests/scenes/interior/magicDoor.test.ts（改写原来的“没注册时提示……”）
test('a magic door leading nowhere shows no prompt and does not open', () => { /* has=false → link() null，prompt null，interact 后 openness 0 */ });

// tests/portal/portalDoor.test.ts
test('a door whose target is null shows no prompt', () => {});

// tests/portal/budget.test.ts
test('the hall plus any world stays within the open-door draw-call budget', async () => {
  // 对 WORLD_DIAL 的每个世界：sceneBudget(内部).drawCalls + sceneBudget(世界).drawCalls ≤ 440
});
```

另外确认：`src` 里搜不到 `这扇门后还什么都没有`（`git grep` 结果为空）。

- [ ] **Step 2: 运行测试确认失败**

Run: `npx vitest run tests/scenes/registry.test.ts tests/scenes/interior/magicDoor.test.ts tests/portal`
Expected: FAIL（提示还在）

- [ ] **Step 3: 删掉提示和对应分支，更新调用处**

- [ ] **Step 4: 运行全部测试、类型检查和打包**

Run: `npx vitest run && npx tsc --noEmit && npm run build && git grep -n "这扇门后还什么都没有" -- src`
Expected: 测试、类型检查、打包全部通过；`git grep` 没有输出

- [ ] **Step 5: 浏览器检查（控制者做，整条路线）**

从 `http://localhost:5173/?debug=1` 出发：
- 草原 → 进城堡 → 转盘依次转到四个世界，每个世界：
  - 等宝石停止闪烁，推开门，看着门里的世界走过去。
  - 试两三个互动物件。
  - 推开回程门，看着大厅走回来。
- **夜晚的湖和大厅的过渡**（计划 4 留下的事项）：
  - 门开着时在大厅里看湖，再在湖边看大厅，亮度过渡不刺眼，大厅不泛白，湖不发灰。
  - 如果不行，只调 `STARLAKE` 里的月光和半球光强度，以及大厅魔法门溢出光的强度；不改共用的色调映射和泛光。
- 记录每个世界自身、以及门开着时的 Draw calls 和 Worst frame。
- 从正门出去回草原，城堡继续走。
- 控制台干净。
- 静帧模式 `?scene=starlake&still=1`、`?scene=raingarden&still=1`、`?scene=snowpeak&still=1` 正常。

- [ ] **Step 6: 提交并推送**

```bash
git add src tests
git commit -m "feat: all four dial worlds are open; drop the empty-door prompt"
git push
```

---

## 留给后续计划的事项

- **计划 6（打磨）**：
  - 各世界的环境音：湖边的虫鸣和蛙声，花园的雨声（`isSheltered` 为真时变闷），山顶的风声（随 `wind.strength` 变大）。
  - 各物件的音效：灯笼、风铃、水漂、铃声、鸟叫等。
  - 穿过门户时环境音交叉淡化。
  - 计划 1 到 4 留下的打磨事项仍然有效。
