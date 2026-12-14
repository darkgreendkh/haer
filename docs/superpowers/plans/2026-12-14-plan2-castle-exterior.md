# 计划 2：城堡外观与行走 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把草原上的灰色方块换成一座原创的、程序化拼装的魔法城堡：四条机械腿迈步，沿环形路线缓慢行走，烟囱冒蒸汽，窗户透暖光；玩家走近时它减速停下、屈膝蹲低、放下台阶，玩家可以登上门廊站到正门前；玩家走远后它收起台阶继续走。

**Architecture:** 城堡拆成几个纯逻辑模块和一个组装类。`route.ts` 给出环形路线（按弧长取点）和到路线的近似距离，地形据此压平一条“城堡走道”。`brain.ts` 是状态机，只决定速度、蹲低程度和台阶放下程度。`legs.ts` 负责步态与两段骨骼 IK，只做数学。`blueprint.ts` 用种子生成零件清单，`model.ts` 把清单合并成少量网格。`Castle.ts` 每帧把这些拼起来，驱动 Rapier 运动学刚体（kinematic）碰撞体，并把路线位置写进 `castleState`，供计划 3 出门时找回城堡。

**Tech Stack:** 沿用计划 1：Vite 8、TypeScript strict、three 0.187、@dimforge/rapier3d-compat 0.21、simplex-noise 4、vitest 5。

**Spec:** `docs/superpowers/specs/2026-12-13-moving-castle-design.md`（§3 原创性约束，§5.3 城堡外观与行走，§5.8 里程碑 3，§6 性能）

**范围说明：** 本计划只覆盖里程碑 3。推开正门、淡入城堡内部属于计划 3；本计划里正门只是一扇关着的门，门廊可以站人。画风已由用户选定为预设 C（`?style=` 缺省即 C）。

## Global Constraints

- 原创性（spec §3）：城堡是零碎小房子、塔楼、烟囱、管道、阳台拼成的蒸汽朋克整体，只致敬电影气质。**不**还原电影城堡的轮廓和细节；**四条**机械腿（不用两条鸟腿）；城堡上不出现脸、眼睛或任何拟人五官；不出现电影角色或类似形象。
- 不导入外部模型文件，所有几何体由代码生成（spec §3）。
- 画风：沿用计划 1 的着色管线，用 `createPaintedMaterial` 和 `addOutline`，描边取物体深色、不用纯黑（spec §5.7）。
- 防晕：城堡的摇晃只作用于城堡本身，不给玩家镜头加任何晃动（spec §2）。
- 性能（spec §6）：中端独显 60 帧。城堡整体（含描边、腿、蒸汽、台阶）的绘制调用不超过 40 个；所有可调数值放进 `src/config.ts` 的 `CASTLE` 块。
- 坐标约定：y 轴向上，单位为米；`yaw = 0` 时朝向 −Z，`yaw` 增大时向左转。城堡局部坐标里，城堡正面（正门、门廊）朝向局部 −Z，城堡的 `yaw` 就是它的行进方向。
- 主循环顺序不变：`player.update` → `physics.step` → `scene.update` → `postfx.render`。城堡在 `scene.update` 里设置运动学刚体的下一帧位姿。

## Review Focus

1. **玩家站在城堡的路线上挡路** → 城堡应在离玩家 30 米外停下，绝不能走进玩家身体或把玩家卡进腿里。由 Task 6 的 `stops before reaching a player standing on the route` 覆盖。
2. **城堡正在收台阶或起身时，玩家又跑回来** → 应该重新蹲下、放下台阶，而不是无视玩家继续走。由 Task 2 的 `rising reverses when the player returns` 覆盖。
3. **城堡停在坡上** → 台阶最下一级要落在地面上，不悬空也不埋进地里，每级高度不超过角色的自动上台阶高度 0.4 米。由 Task 6 的 `stairs reach the ground with climbable risers` 覆盖。
4. **城堡停下的瞬间恰好有一条腿抬在半空** → 这条腿应该落地，不能一直悬着；蹲下要等四条腿都落地后才开始。由 Task 3 的 `settles all feet after stopping` 和 Task 2 的 `waits for planted feet before kneeling` 覆盖。
5. **标签页在后台很久后切回来（dt 被夹到 0.1 秒）或者走很多圈** → 城堡不能跳出路线，路线弧长要取模回绕，脚不能滑步。由 Task 1 的 `pointAt wraps around` 和 Task 3 的 `planted feet do not slide` 覆盖。

---

## 文件结构

```
src/config.ts                         新增 CASTLE 块
src/scenes/grassland/castle/route.ts  环形路线：弧长取点、朝向、到路线的近似距离
src/scenes/grassland/castle/brain.ts  城堡状态机：行走/减速/蹲下/放台阶/停靠/起身
src/scenes/grassland/castle/legs.ts   两段骨骼 IK 与四足波浪步态
src/scenes/grassland/castle/blueprint.ts  按种子生成零件清单（纯数据）
src/scenes/grassland/castle/model.ts  把零件合并成网格，腿、台阶、门廊、窗户
src/scenes/grassland/castle/steam.ts  烟囱蒸汽粒子（一个绘制调用）
src/scenes/grassland/castle/castleState.ts  跨场景保留的城堡位置
src/scenes/grassland/castle/Castle.ts 组装：每帧驱动以上模块和物理碰撞体
src/scenes/grassland/terrain.ts       去掉城堡圆形平台，改为沿路线压平走道
src/scenes/grassland/props.ts         排除区改为“离路线太近”
src/scenes/grassland/GrasslandScene.ts  用 Castle 替换占位方块
src/physics/PhysicsWorld.ts           运动学刚体 API；castRayDown 只排除玩家
src/ui/still.ts                       静帧相机看向城堡起点
删除 src/scenes/grassland/castlePlaceholder.ts
tests/scenes/castle/*.test.ts         与上面一一对应
```

`CASTLE` 配置块（Task 1 建立，后续任务往里加字段；数值是初值，视觉检查时可以调）：

```ts
export const CASTLE = {
  seed: 7,
  route: { centerX: 0, centerZ: -100, radiusX: 80, radiusZ: 50, bandHalfWidth: 14, bandBlend: 30, hillKeep: 0.3 },
  walkSpeed: 1.2, accel: 0.4, stopRadius: 30, resumeRadius: 45, resumeDelay: 5,
  kneelTime: 2.5, stairsTime: 2.0,
  hullBottomWalk: 7.0, hullBottomDocked: 2.4,
  thighLength: 5.0, shinLength: 5.0, stride: 3.2, swingFraction: 0.2, swingHeight: 1.2, settleTime: 0.6,
  bodyTiltMaxDeg: 4, bobAmplitude: 0.12, breathAmplitude: 0.05, breathPeriod: 4,
  stairRiseMax: 0.32, stairDepth: 0.4, stairWidth: 2.4,
  maxDrawCalls: 40,
};
```

---

### Task 1: 环形路线与城堡走道地形

**Files:**
- Create: `src/scenes/grassland/castle/route.ts`、`src/scenes/grassland/castle/castleState.ts`
- Modify: `src/config.ts`（加 `CASTLE` 块）、`src/scenes/grassland/terrain.ts`、`src/scenes/grassland/props.ts`、`src/ui/still.ts`
- Test: `tests/scenes/castle/route.test.ts`，并更新 `tests/scenes/terrain.test.ts`、`tests/scenes/props.test.ts`、`tests/ui/*` 中引用 `CASTLE_X/CASTLE_Z` 的测试

**Interfaces:**
- Produces:
  ```ts
  // route.ts
  export interface Route {
    readonly length: number;                                   // 闭合曲线总弧长（米）
    pointAt(s: number, out?: THREE.Vector3): THREE.Vector3;    // y 恒为 0；s 先对 length 取模（负数也回绕）
    yawAt(s: number): number;                                  // 沿前进方向的 yaw（约定：yaw 0 朝 −Z）
    distanceTo(x: number, z: number): number;                  // 到曲线的近似水平距离，O(1)，不得逐段循环
  }
  export function createRoute(cfg?: typeof CASTLE.route): Route;
  export const castleRoute: Route;                              // 模块单例，按 CASTLE.route 建立
  // castleState.ts
  export const castleState: { routeS: number; docked: boolean };  // 初值 { routeS: 0, docked: false }
  ```
- 路线形状：椭圆，参数 `t ∈ [0, 2π)` 时点为 `(cx + rx·sin t, cz + rz·cos t)`。`s = 0` 对应 `t = 0`，即 `(0, −50)`：离出生点最近的一点，城堡从这里横向向 +X 走，玩家一出生就能看到它的侧面。弧长参数化用 1024 段查表加线性插值，在模块加载时建好。
- `distanceTo` 的精度要求：曲线 40 米以内的点，误差 ≤ 2 米。实现方式由你决定（例如按椭圆归一化半径估算）。
- 地形：删除 `CASTLE_X/CASTLE_Z` 圆形平台。丘陵乘上 `w = hillKeep + (1 − hillKeep) · smoothstep(bandHalfWidth, bandHalfWidth + bandBlend, castleRoute.distanceTo(x, z))`，走道上只保留 30% 的起伏，让城堡的腿有地形可适应。出生点平台和外圈山保持不变。
- 道具：`excluded()` 里的城堡圆形排除改为 `castleRoute.distanceTo(x, z) < bandHalfWidth + 12 + extra`（城堡半宽约 10 米，再留余量），树和石头不能长在城堡要走的路上。
- 静帧相机 `stillCameraPose`：位置不变，看向 `castleRoute.pointAt(0)` 上方 10 米处。

- [ ] **Step 1: 写失败测试**

```ts
test('route length matches the ellipse perimeter', () => {
  const r = createRoute({ ...CASTLE.route });
  const a = 80, b = 50, h = ((a - b) / (a + b)) ** 2;
  const ramanujan = Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
  expect(Math.abs(r.length - ramanujan) / ramanujan).toBeLessThan(0.005);
});
test('s = 0 is the point nearest spawn and heads toward +X', () => {
  const p = castleRoute.pointAt(0);
  expect(p.x).toBeCloseTo(0, 3); expect(p.z).toBeCloseTo(-50, 3);
  expect(castleRoute.yawAt(0)).toBeCloseTo(-Math.PI / 2, 2); // +X 方向
});
test('pointAt wraps around', () => {
  const L = castleRoute.length;
  expect(castleRoute.pointAt(L + 10).distanceTo(castleRoute.pointAt(10))).toBeLessThan(1e-6);
  expect(castleRoute.pointAt(-10).distanceTo(castleRoute.pointAt(L - 10))).toBeLessThan(1e-6);
});
test('equal arc steps give equal chord lengths', () => {
  for (let s = 0; s < castleRoute.length; s += 7.3) {
    const d = castleRoute.pointAt(s).distanceTo(castleRoute.pointAt(s + 1));
    expect(d).toBeGreaterThan(0.98); expect(d).toBeLessThanOrEqual(1.0001);
  }
});
test('distanceTo is within 2 m of brute force near the curve', () => {
  const pts = Array.from({ length: 2048 }, (_, i) => castleRoute.pointAt((i / 2048) * castleRoute.length));
  const rand = mulberry32(3);
  for (let n = 0; n < 500; n++) {
    const p = castleRoute.pointAt(rand() * castleRoute.length);
    const a = rand() * Math.PI * 2, d = rand() * 40;
    const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
    const brute = Math.min(...pts.map((q) => Math.hypot(q.x - x, q.z - z)));
    expect(Math.abs(castleRoute.distanceTo(x, z) - brute)).toBeLessThanOrEqual(2);
  }
});
```

在 `terrain.test.ts` 里加：

```ts
test('the castle walkway is gentle', () => {
  const h = createHeightFn(WORLD.seed);
  for (let s = 0; s < castleRoute.length; s += 1) {
    const p = castleRoute.pointAt(s), q = castleRoute.pointAt(s + 1);
    expect(Math.abs(h(q.x, q.z) - h(p.x, p.z))).toBeLessThan(Math.tan((8 * Math.PI) / 180));
    expect(Math.abs(h(p.x, p.z))).toBeLessThan(2.5);
  }
});
```

在 `props.test.ts` 里加：树和石头的碰撞体中心到路线的距离都 ≥ `bandHalfWidth + 12`。删掉或改写引用 `CASTLE_X/CASTLE_Z` 的断言。

- [ ] **Step 2: 运行测试，确认失败**

运行 `npm test -- route terrain props`，预期 FAIL（`route.ts` 不存在）。

- [ ] **Step 3: 实现 route.ts、castleState.ts，改地形、道具和静帧相机**

`castlePlaceholder.ts` 在这一步先保留，但它的位置依赖旧平台；把它整体平移到 `castleRoute.pointAt(0)`，地面高度用 `heightAt` 重新取，保证这一步结束时场景还能正常显示和行走。Task 6 会删除它。

- [ ] **Step 4: 运行测试，确认通过**

运行 `npm test` 和 `npx tsc --noEmit`，预期全部 PASS。

- [ ] **Step 5: Commit**

`git commit -am "feat: castle loop route and flattened walkway"`

---

### Task 2: 城堡状态机

**Files:**
- Create: `src/scenes/grassland/castle/brain.ts`
- Test: `tests/scenes/castle/brain.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type CastleMode = 'walking' | 'stopping' | 'kneeling' | 'lowering' | 'docked' | 'raising' | 'rising';
  export interface BrainOutput { mode: CastleMode; speed: number; crouch: number; stairs: number } // crouch、stairs ∈ [0,1]
  export class CastleBrain {
    constructor(startDocked?: boolean);              // true 时直接处于 docked，crouch = stairs = 1
    update(dt: number, playerDist: number, feetPlanted: boolean): BrainOutput;
    get output(): BrainOutput;
  }
  ```
- 状态流转（数值全部来自 `CASTLE`）：
  - `walking`：速度以 `accel` 加速到 `walkSpeed`。`playerDist < stopRadius` 时进入 `stopping`。
  - `stopping`：速度以 `accel` 减速到 0。速度为 0 且 `feetPlanted` 时进入 `kneeling`。玩家离开（`playerDist > resumeRadius`）则回到 `walking`。
  - `kneeling`：`crouch` 在 `kneelTime` 秒内从当前值线性升到 1，然后进入 `lowering`。
  - `lowering`：`stairs` 在 `stairsTime` 秒内升到 1，然后进入 `docked`。
  - `docked`：`playerDist > resumeRadius` 连续保持 `resumeDelay` 秒后进入 `raising`；期间只要有一帧回到半径内，计时清零。
  - `raising`：`stairs` 降到 0 后进入 `rising`。`rising`：`crouch` 降到 0 后进入 `walking`。
  - 在 `raising` 或 `rising` 中，只要 `playerDist < stopRadius`，就回到 `kneeling`（如果 `stairs` > 0，则回到 `lowering`），从当前进度继续，不跳变。
  - `kneeling` 和 `lowering` 期间玩家离开不打断，走完后进入 `docked` 再按 `docked` 的规则计时。

- [ ] **Step 1: 写失败测试**

```ts
const run = (b: CastleBrain, seconds: number, dist: number, planted = true) => {
  let o = b.output; for (let t = 0; t < seconds; t += 0.05) o = b.update(0.05, dist, planted); return o;
};
test('walks up to walkSpeed when nobody is near', () => {
  const o = run(new CastleBrain(), 10, 200);
  expect(o.mode).toBe('walking'); expect(o.speed).toBeCloseTo(CASTLE.walkSpeed, 5);
});
test('stops, kneels, lowers stairs and docks when the player comes close', () => {
  const b = new CastleBrain(); run(b, 10, 200);
  expect(run(b, 0.1, 20).mode).toBe('stopping');
  const o = run(b, 20, 20);
  expect(o).toMatchObject({ mode: 'docked', speed: 0, crouch: 1, stairs: 1 });
});
test('waits for planted feet before kneeling', () => {
  const b = new CastleBrain(); run(b, 10, 200);
  const o = run(b, 20, 20, false);
  expect(o.mode).toBe('stopping'); expect(o.crouch).toBe(0);
});
test('resumes only after the player stays away for resumeDelay', () => {
  const b = new CastleBrain(true);
  expect(run(b, CASTLE.resumeDelay - 0.5, 60).mode).toBe('docked');
  run(b, 0.1, 20);                                          // 回来一下，计时清零
  expect(run(b, CASTLE.resumeDelay - 0.5, 60).mode).toBe('docked');
  expect(run(b, 1, 60).mode).toBe('raising');
  const o = run(b, 20, 60);
  expect(o.mode).toBe('walking'); expect(o.crouch).toBe(0); expect(o.stairs).toBe(0);
});
test('rising reverses when the player returns', () => {
  const b = new CastleBrain(true); run(b, CASTLE.resumeDelay + 0.1, 60);
  run(b, CASTLE.stairsTime + 0.5, 60);                       // 台阶已收起，正在起身
  const before = b.output.crouch;
  const o = b.update(0.05, 20, true);
  expect(o.mode).toBe('kneeling'); expect(o.crouch).toBeGreaterThanOrEqual(before - 1e-9);
  expect(run(b, 20, 20).mode).toBe('docked');
});
test('outputs stay in range for any dt', () => {
  const b = new CastleBrain();
  for (let i = 0; i < 2000; i++) {
    const o = b.update([0, 0.001, 0.1][i % 3], (i * 37) % 80, i % 5 !== 0);
    expect(o.speed).toBeGreaterThanOrEqual(0); expect(o.speed).toBeLessThanOrEqual(CASTLE.walkSpeed);
    for (const v of [o.crouch, o.stairs]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
  }
});
```

- [ ] **Step 2: 运行测试，确认失败**

运行 `npm test -- brain`，预期 FAIL。

- [ ] **Step 3: 实现 brain.ts**

- [ ] **Step 4: 运行测试，确认通过**

运行 `npm test -- brain`，预期 PASS。

- [ ] **Step 5: Commit**

`git commit -am "feat: castle stop-kneel-dock state machine"`

---

### Task 3: 两段骨骼 IK 与四足步态

**Files:**
- Create: `src/scenes/grassland/castle/legs.ts`
- Test: `tests/scenes/castle/legs.test.ts`

**Interfaces:**
- Produces:
  ```ts
  /** 返回膝盖的世界坐标。够不着时把腿伸直指向 foot；太近时把膝盖推到最小弯曲位置。bendHint 决定膝盖朝哪一侧凸出。 */
  export function solveTwoBone(hip: THREE.Vector3, foot: THREE.Vector3, l1: number, l2: number,
    bendHint: THREE.Vector3, outKnee: THREE.Vector3): THREE.Vector3;

  export interface LegFrame { hip: THREE.Vector3; rest: THREE.Vector3 } // 每条腿：髋关节世界坐标；静止落脚点的世界坐标 x/z（y 忽略）
  export class Gait {
    constructor(groundAt: (x: number, z: number) => number, initial: LegFrame[]); // 4 条腿，初始全部落在 rest 处的地面上
    /** distance：这一帧沿路线走过的米数（≥ 0）。 */
    update(dt: number, distance: number, legs: LegFrame[]): void;
    readonly feet: THREE.Vector3[];       // 4 只脚当前的世界坐标
    swingProgress(i: number): number;     // 腿 i 在摆动中的进度 (0,1)，落地时为 0
    get allPlanted(): boolean;
  }
  ```
- 腿的编号：0 左前、1 右前、2 左后、3 右后。波浪步态的摆动顺序是 左前 → 右后 → 右前 → 左后，相位偏移依次为 0、0.25、0.5、0.75。
- 相位推进：行走时 `phase += distance / CASTLE.stride`。每条腿在 `[offset, offset + swingFraction)` 区间摆动，其余时间落地不动。
- 摆动目标：落点是该腿的 `rest` 再沿前进方向向前 `stride / 2`。前进方向取这一帧 `rest` 的位移方向；没有位移时，落点就是 `rest`。脚的轨迹在起点和落点之间线性插值，再加 `swingHeight · sin(π·进度)` 的抬高。y 用 `groundAt`。
- 停止后的收脚（settle）：`distance` 为 0 且仍有腿在摆动时，相位按 `dt · swingFraction / settleTime` 继续推进，直到这条腿落地；落点用当前的 `rest`。没有腿在摆动时相位不动。

- [ ] **Step 1: 写失败测试**

```ts
test('solveTwoBone keeps both bone lengths and bends toward the hint', () => {
  const hip = new THREE.Vector3(0, 7, 0), foot = new THREE.Vector3(2, 0, 0), k = new THREE.Vector3();
  solveTwoBone(hip, foot, 5, 5, new THREE.Vector3(1, 0, 0), k);
  expect(k.distanceTo(hip)).toBeCloseTo(5, 4); expect(k.distanceTo(foot)).toBeCloseTo(5, 4);
  expect(k.x).toBeGreaterThan(1);
});
test('solveTwoBone straightens toward an unreachable foot', () => {
  const hip = new THREE.Vector3(), foot = new THREE.Vector3(0, -20, 0), k = new THREE.Vector3();
  solveTwoBone(hip, foot, 5, 5, new THREE.Vector3(1, 0, 0), k);
  expect(k.x).toBeCloseTo(0, 4); expect(k.y).toBeCloseTo(-5, 4);
});
// 辅助：沿 +X 直线行走的 4 条腿，地面为 y = 0.1·sin(x)
function walker() { /* 构造 LegFrame[] 与 Gait，提供 step(dt, speed) 让 hip/rest 前移；由实现者写 */ }
test('at most one foot swings at a time and feet never go below ground', () => { /* 走 100 米，逐帧断言 */ });
test('planted feet do not slide', () => { /* 落地期间同一只脚的坐标逐帧不变（误差 1e-9） */ });
test('feet stay within reach of their hips', () => { /* 每帧 |foot − hip| ≤ thighLength + shinLength */ });
test('settles all feet after stopping', () => {
  /* 走到某条腿摆动到一半时停下（distance 改为 0），之后 settleTime + 0.1 秒内 allPlanted 变为 true，且每只脚都在地面上 */
});
```

`walker()` 和后面四个测试的函数体由你写，断言必须是注释里写的那些。腿的几何取 `CASTLE` 的 `thighLength`、`shinLength`、`hullBottomWalk`；髋关节在船体局部 `(±5.5, 0, ±6.5)`，静止落脚点在局部 `(±8, 0, ±7.5)`。

- [ ] **Step 2: 运行测试，确认失败**

运行 `npm test -- legs`，预期 FAIL。

- [ ] **Step 3: 实现 legs.ts**

- [ ] **Step 4: 运行测试，确认通过**

运行 `npm test -- legs`，预期 PASS。

- [ ] **Step 5: Commit**

`git commit -am "feat: two-bone leg IK and four-legged wave gait"`

---

### Task 4: 城堡蓝图与模型

**Files:**
- Create: `src/scenes/grassland/castle/blueprint.ts`、`src/scenes/grassland/castle/model.ts`
- Test: `tests/scenes/castle/blueprint.test.ts`、`tests/scenes/castle/model.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // blueprint.ts（纯数据，不依赖 three 的渲染对象）
  export type PartKind = 'hull' | 'house' | 'roof' | 'tower' | 'spire' | 'chimney' | 'pipe' | 'balcony' | 'window' | 'porch' | 'door' | 'railing';
  export interface Part { kind: PartKind; shape: 'box' | 'cylinder' | 'cone' | 'prism';
    position: [number, number, number]; size: [number, number, number]; rotationY: number; color: number }
  export interface Blueprint { parts: Part[]; chimneyTops: Array<[number, number, number]>;
    door: [number, number, number]; porchFloorY: number; bounds: { min: [number, number, number]; max: [number, number, number] } }
  export function createBlueprint(seed: number): Blueprint;

  // model.ts
  export interface CastleModel {
    root: THREE.Group;                    // 船体与上部建筑，局部原点在船体底面中心
    legs: Array<{ thigh: THREE.Object3D; shin: THREE.Object3D; foot: THREE.Object3D }>; // 世界空间物体，不挂在 root 下
    stairs: THREE.Group;                  // 挂在 root 下，铰链在门廊前沿
    setStairs(steps: number, rise: number, unfold: number): void; // unfold 0 = 收起竖直贴在门廊前，1 = 放平
    setLeg(i: number, hip: THREE.Vector3, knee: THREE.Vector3, foot: THREE.Vector3): void;
    drawCalls(): number;                  // 城堡相关的 Mesh 数（含描边）
    dispose(): void;
  }
  export function createCastleModel(bp: Blueprint): CastleModel;
  ```
- 局部坐标：船体底面中心为原点，正面朝局部 −Z。船体约宽 14 米、长 18 米、高 5 米，用木板和铜色调，形状像一只扁圆的木桶或船身，不要做成方盒。船体上面零碎地堆 6 到 10 座小房子（坡屋顶颜色各异）、2 到 3 座带尖顶的塔楼、3 到 5 根烟囱、若干管道连接、1 到 2 个阳台。最高点离船体底面不超过 18 米。
- 门廊和正门：门廊是船体正面底部伸出的平台，宽 5 米、进深 3 米，地板高度就是 `porchFloorY`（取 0，即与船体底面齐平），两侧有栏杆；正门在门廊后方船体上，局部位置 `door`。
- 窗户：每座房子和塔楼有 1 到 4 扇窗。窗户用一个共享的自发光材质，颜色约 `0xffc27a`，亮度要让泛光（阈值 0.85）出现一圈柔光。
- 合并：除了腿、台阶、窗户和蒸汽，所有零件按材质合并成少数几个网格（用 `mergeGeometries` 加顶点色），每个合并网格加一份描边。腿每段一个网格，加描边，表面要有铆钉或活塞之类的机械细节。`drawCalls()` 必须 ≤ `CASTLE.maxDrawCalls`（蒸汽留 1 个，台阶留 2 个）。
- 原创性：严格遵守 Global Constraints 的原创性条款。四条腿，任何零件组合都不能形成脸。

- [ ] **Step 1: 写失败测试**

```ts
test('blueprint is deterministic', () => expect(createBlueprint(7)).toEqual(createBlueprint(7)));
test('blueprint has the expected building mix', () => {
  const bp = createBlueprint(7), n = (k: PartKind) => bp.parts.filter((p) => p.kind === k).length;
  expect(n('house')).toBeGreaterThanOrEqual(6); expect(n('house')).toBeLessThanOrEqual(10);
  expect(n('tower')).toBeGreaterThanOrEqual(2); expect(n('tower')).toBeLessThanOrEqual(3);
  expect(bp.chimneyTops.length).toBeGreaterThanOrEqual(3); expect(bp.chimneyTops.length).toBeLessThanOrEqual(5);
  expect(n('window')).toBeGreaterThanOrEqual(n('house') + n('tower'));
  expect(n('porch')).toBe(1); expect(n('door')).toBe(1);
});
test('everything sits on or above the hull and below 18 m', () => {
  for (const p of createBlueprint(7).parts) {
    if (p.kind === 'porch' || p.kind === 'railing' || p.kind === 'hull') continue;
    expect(p.position[1] - p.size[1] / 2).toBeGreaterThanOrEqual(-0.01);
    expect(p.position[1] + p.size[1] / 2).toBeLessThanOrEqual(18);
  }
});
test('door and porch face local -Z at the front', () => {
  const bp = createBlueprint(7);
  expect(bp.door[2]).toBeLessThan(bp.bounds.min[2] + 4); expect(Math.abs(bp.door[0])).toBeLessThan(0.5);
  expect(bp.porchFloorY).toBe(0);
});
test('model stays within the draw call budget', () => {
  const m = createCastleModel(createBlueprint(7));
  expect(m.drawCalls()).toBeLessThanOrEqual(CASTLE.maxDrawCalls);
  m.dispose();
});
test('stairs unfold from vertical to flat', () => {
  const m = createCastleModel(createBlueprint(7));
  m.setStairs(8, 0.3, 0); const box0 = new THREE.Box3().setFromObject(m.stairs);
  m.setStairs(8, 0.3, 1); const box1 = new THREE.Box3().setFromObject(m.stairs);
  expect(box0.max.y - box0.min.y).toBeGreaterThan(box1.max.y - box1.min.y);
  expect(box1.min.y).toBeCloseTo(-8 * 0.3, 1);              // 放平时最下一级落在门廊下方 8 级处
  m.dispose();
});
```

- [ ] **Step 2: 运行测试，确认失败**

运行 `npm test -- blueprint model`，预期 FAIL。

- [ ] **Step 3: 实现 blueprint.ts 和 model.ts**

先写蓝图，再写模型。可以临时在 `GrasslandScene` 里把模型摆在 `castleRoute.pointAt(0)` 上方 7 米处看效果，提交前撤掉（Task 6 才正式接入）。

- [ ] **Step 4: 运行测试，确认通过**

运行 `npm test` 和 `npx tsc --noEmit`，预期 PASS。

- [ ] **Step 5: Commit**

`git commit -am "feat: procedural castle blueprint and merged model"`

---

### Task 5: 烟囱蒸汽

**Files:**
- Create: `src/scenes/grassland/castle/steam.ts`
- Test: `tests/scenes/castle/steam.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export function puffState(age: number, lifetime: number): { scale: number; opacity: number; rise: number }; // 纯函数
  export interface Steam { object: THREE.Object3D; update(dt: number, emitters: THREE.Vector3[], wind: THREE.Vector3): void; dispose(): void }
  export function createSteam(maxPuffs: number, seed: number): Steam;
  ```
- 一个 `InstancedMesh`（一个绘制调用）。每朵烟是一片朝向相机的软边圆形面片，用水彩风的噪声边缘，颜色偏暖白。不加描边，不投射阴影。
- 每个发射点每秒约 2 朵，寿命 6 秒，最多 `maxPuffs = 60` 朵，用环形缓冲复用实例。烟在世界空间里，城堡走过后烟留在原处，形成拖尾。烟顺着风漂，上升速度逐渐变慢。
- `puffState`：`scale` 从 1 单调增大到 3，`opacity` 先在前 10% 寿命内淡入，最后 40% 淡出，到寿命结束时为 0，`rise` 单调增大。

- [ ] **Step 1: 写失败测试**

```ts
test('puffs grow, rise and fade out', () => {
  let prev = puffState(0, 6);
  for (let a = 0.1; a <= 6; a += 0.1) {
    const s = puffState(a, 6);
    expect(s.scale).toBeGreaterThanOrEqual(prev.scale); expect(s.rise).toBeGreaterThanOrEqual(prev.rise);
    prev = s;
  }
  expect(puffState(0, 6).opacity).toBe(0); expect(puffState(6, 6).opacity).toBe(0);
  expect(puffState(2, 6).opacity).toBeGreaterThan(0.5);
});
test('steam reuses a fixed pool', () => {
  const s = createSteam(60, 1), e = [new THREE.Vector3(0, 20, 0), new THREE.Vector3(3, 20, 0)];
  for (let i = 0; i < 1000; i++) s.update(0.05, e, new THREE.Vector3(0.5, 0, 0));
  expect((s.object as THREE.InstancedMesh).count).toBeLessThanOrEqual(60);
  s.dispose();
});
```

- [ ] **Step 2: 运行测试，确认失败**

运行 `npm test -- steam`，预期 FAIL。

- [ ] **Step 3: 实现 steam.ts**

- [ ] **Step 4: 运行测试，确认通过**

运行 `npm test -- steam`，预期 PASS。

- [ ] **Step 5: Commit**

`git commit -am "feat: chimney steam puffs"`

---

### Task 6: 组装会走的城堡并接入草原

**Files:**
- Create: `src/scenes/grassland/castle/Castle.ts`
- Modify: `src/scenes/grassland/GrasslandScene.ts`、`src/physics/PhysicsWorld.ts`（运动学刚体辅助方法；`castRayDown` 只排除玩家）
- Delete: `src/scenes/grassland/castlePlaceholder.ts`
- Test: `tests/scenes/castle/castle.test.ts`

**Interfaces:**
- Consumes: Task 1 到 Task 5 的全部接口；`PhysicsWorld.world`（Rapier `World`）；`heightAt`。
- Produces:
  ```ts
  export class Castle {
    constructor(physics: PhysicsWorld, heightAt: HeightFn, state?: { routeS: number; docked: boolean }); // 缺省用 castleState
    readonly object: THREE.Object3D;                  // 加进场景的根（含 root、腿、蒸汽）
    update(dt: number, elapsed: number, player: THREE.Vector3): void;
    get mode(): CastleMode;
    get position(): THREE.Vector3;                    // 船体底面中心的世界坐标
    /** 停靠时台阶最下一级前方 1 米的地面点和朝向城堡正门的 yaw；计划 3 出门时用。没停靠时返回 null。 */
    exitSpawn(): SpawnPoint | null;
    dispose(): void;
  }
  ```
- 每帧顺序：
  1. 用玩家到船体中心的水平距离和 `gait.allPlanted` 更新 `CastleBrain`。
  2. 路线位置 `s += speed · dt`，写回 `state.routeS`，`state.docked = (mode === 'docked')`。
  3. 船体位姿：x/z 取 `castleRoute.pointAt(s)`，`yaw` 取 `yawAt(s)`。船体底面高度 = 四个落脚点地面高度的平均值 + `lerp(hullBottomWalk, hullBottomDocked, crouch)`。俯仰和横滚由前后、左右落脚点的高度差算出，限制在 `bodyTiltMaxDeg` 以内，再乘以 `(1 − crouch)`，停靠时船体是水平的。行走时加步态起伏：`−bobAmplitude · sin(π·摆动进度)`；停靠时改为呼吸：`breathAmplitude · sin(2π·elapsed / breathPeriod)`。
  4. 用船体位姿算出四个髋关节和静止落脚点，更新 `Gait`，用 `solveTwoBone` 求膝盖（`bendHint` 指向外侧并略向上），调用 `model.setLeg`。
  5. 台阶：在 crouch 刚到 1 的那一帧，量出门廊前沿到它正下方前方地面的落差 `drop`，取 `steps = ceil(drop / stairRiseMax)`，`rise = drop / steps`，调用 `setStairs(steps, rise, brain.stairs)`；之后每帧只更新 `unfold`。
  6. 物理：船体（含门廊、栏杆、上部建筑的几个包围盒）是一个运动学刚体，每帧 `setNextKinematicTranslation/Rotation`。每段腿是一个运动学刚体上的胶囊碰撞体。台阶碰撞体只在 `mode === 'docked'` 时存在（每级一个盒子），进入 `raising` 时移除。
  7. 蒸汽发射点取 `chimneyTops` 的世界坐标；风取 `(0.6, 0, 0.2)`。
- 物理 API（计划 1 终审的前瞻意见）：在 `PhysicsWorld` 里加运动学刚体的辅助方法，例如 `addKinematicBody(): RAPIER.RigidBody` 和往刚体上挂盒子、胶囊碰撞体的方法。`castRayDown` 现在用 `EXCLUDE_KINEMATIC`，会把城堡也排除掉；改成只排除玩家的碰撞体（用过滤谓词或碰撞组），并补一个测试：射线能打到运动学刚体上的盒子。
- 恢复行走的条件已经是“玩家在 45 米外”，这个距离保证玩家不在台阶上、也不在城堡脚下；不要放宽它。Rapier 的角色控制器不会带着玩家随运动的物体移动，所以城堡移动时玩家绝不能在它上面。
- `GrasslandScene`：删掉占位方块，`load` 里创建 `Castle`，`update` 里调用 `castle.update(dt, elapsed, this.playerPosition)`，`dispose` 里先 `castle.dispose()`。草的预填和出生点不变。
- 静帧模式（`?still=1`）下城堡也会走，不需要特殊处理。

- [ ] **Step 1: 写失败测试**

测试在 node 环境里跑 Rapier（参照 `tests/player/playerController.test.ts` 的 `initPhysics` 用法），地面用一个大盒子加 `heightAt = () => 0` 或平缓的正弦地形。

```ts
test('walks along the route when nobody is near', () => {
  const c = makeCastle(); const p0 = c.position.clone();
  tick(c, 10, far);                                           // 10 秒，玩家在 500 米外
  expect(c.mode).toBe('walking'); expect(c.position.distanceTo(p0)).toBeGreaterThan(8);
});
test('stops before reaching a player standing on the route', () => {
  const state = { routeS: 0, docked: false }; const c = makeCastle(state);
  const player = castleRoute.pointAt(40);                     // 站在前方 40 米的路线上
  tick(c, 60, player);
  expect(c.mode).toBe('docked');
  expect(Math.hypot(c.position.x - player.x, c.position.z - player.z)).toBeGreaterThan(CASTLE.stopRadius - 3);
});
test('stairs reach the ground with climbable risers', () => {
  const c = makeCastle({ routeS: 0, docked: false }, slopedGround); tick(c, 60, nearPlayer);
  const spawn = c.exitSpawn()!;
  expect(spawn).not.toBeNull();
  // 让 PlayerController 从 exitSpawn 出发，朝城堡走 6 秒，最后应站在门廊高度（误差 0.15 米），并且离正门不超过 3 米
});
test('restores a docked castle from state', () => {
  const c = makeCastle({ routeS: 123, docked: true });
  expect(c.mode).toBe('docked'); expect(c.exitSpawn()).not.toBeNull();
});
test('resumes walking after the player leaves', () => {
  const c = makeCastle({ routeS: 0, docked: true }); tick(c, 30, far);
  expect(c.mode).toBe('walking');
});
test('the player cannot walk through a leg', () => { /* 停靠后让玩家朝一只脚直线走 5 秒，玩家与脚的水平距离始终 > 胶囊半径 */ });
```

`makeCastle`、`tick`、`far`、`nearPlayer`、`slopedGround` 由你写。`tick` 每 1/60 秒依次调用 `castle.update` 和 `physics.step`。

- [ ] **Step 2: 运行测试，确认失败**

运行 `npm test -- castle`，预期 FAIL。

- [ ] **Step 3: 实现 Castle.ts，接入 GrasslandScene，删除占位方块**

- [ ] **Step 4: 运行测试，确认通过**

运行 `npm test`、`npx tsc --noEmit`、`npm run build`，预期全部通过。

- [ ] **Step 5: 浏览器检查**

在浏览器里逐项检查（预览窗口无法锁定鼠标，需要时用调试接口移动玩家）：
- 出生时就能看到城堡侧面在远处走，四条腿依次迈步，船体随步伐微微起伏；
- 烟囱冒烟，城堡走过后烟留在后面；窗户有暖光和柔和的泛光；
- 走到 30 米内，城堡减速、四脚落地、蹲低、放下台阶；台阶最下一级落在草地上；
- 能走上台阶站到门廊上，正门就在面前；
- 走远 45 米外等 5 秒，城堡收台阶、起身、继续走；
- 城堡的影子在玩家附近完整，没有条纹状阴影粉刺（阴影相机已在计划 1 收尾时改为跟随玩家；如果城堡在 50 米左右的距离上影子被裁掉，可以把 `LIGHTING.shadowHalfExtent` 调大到 110、`RENDER.shadowMapSize` 调到 4096，再复查粉刺）；
- 打开 `?debug=1`：绘制调用数比接入前多出不超过 60（城堡 ≤ 40，阴影通道另算）。

- [ ] **Step 6: Commit**

`git commit -am "feat: walking castle with docking stairs replaces the placeholder"`

---

## 留给后续计划的事项（计划 1 终审遗留）

- **计划 3（场景切换）**：`src/render/precompile.ts` 现在在没有设置渲染目标的情况下调用 `compileAsync`，编译出的是画布输出（sRGB + ACES）的着色器变体。但场景实际渲染进后期合成器的线性 HalfFloat 目标，所以首帧仍会现编译。修法是在 `compileAsync` 前后 `setRenderTarget(合成器的读目标)` 再恢复，给 `compileAsync` 加超时，并预编译合成器自己的几个通道。
- **计划 3**：`main.ts` 依赖草原的 `heightAt`，还往场景里推 `playerPosition`。室内场景加入时，改成每帧给 `update()` 传上下文（玩家位置、相机），静帧姿态按场景各自提供。补一个测试，验证 `spawnId` 能传到 `getSpawn`。
- **计划 4（门户）**：`SceneManager` 需要支持两个场景同时常驻，增加 `preload(id)`、`isReady(id)`，以及在门槛处不经过淡入淡出的 `swap()`；`SceneFactory` 放宽为可以返回 `Promise`；`load` 要分阶段让出主线程；`PostFX` 要在合成前加一个门户预渲染通道。
- **计划 6（打磨）**：纸张颗粒大小随设备像素比变化；渲染帧持续出错时只记一次日志，屏幕上没有提示；草的 `uTime` 长时间运行后需要回绕。

## 留给后续计划的事项（计划 2 终审遗留）

- **计划 3（从城堡回到草原）**：`GrasslandScene.load()` 不知道出生点编号，草的预填充和 `playerPosition` 都按默认出生点做。改成把出生点编号传进 `load`（或让 `getSpawn('castle-exit')` 在预填充前可用），围绕 `castle.exitSpawn()` 预填充，避免回到草原时草一块块冒出来。
- **计划 3**：`exitSpawn` 现在让玩家面朝门。走出门的人通常面朝外，要在计划 3 里定下来：在使用处把朝向翻转，或者在门廊上另设一个出生点，并且不要落在门的触发区里。
- **计划 3**：补一个测试：城堡停靠 → 销毁 → 用同一个 `castleState` 重建，`exitSpawn` 和台阶完全一致，并且从那里能走上门廊。
- **计划 3**：`main.ts` 里的调试钩子（`__castle`、`__toCastle`、`__teleport`）在离开草原后仍引用已销毁的城堡。进入非草原场景时删除它们，或改为从当前场景按需取。
- **计划 6（打磨）**：腿的碰撞体比外观细（最多能嵌进活塞约 0.4 米）；玩家站在台阶位置时台阶暂时没有碰撞体，可以穿过，属于有意的取舍，可在注释里说明。
