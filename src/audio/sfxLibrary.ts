import type { SoundKit } from './kit';
import {
  bell,
  chimes,
  crackle,
  creak,
  drip,
  flap,
  gull,
  grains,
  knock,
  ratchet,
  sparkle,
  splash,
  swish,
  thump,
  tick,
  whirr,
} from './voices';

/**
 * Interaction sounds, synthesised. Each recipe plays at `when` (audio-clock seconds) into `out`. Gains are chosen so
 * a sound sits a little above the scene's ambience and nothing is sharp; tune them here.
 */
type Recipe = (kit: SoundKit, out: AudioNode, when: number) => void;

export const SFX = {
  /** A log laid on the fire: a wooden knock, then the fire flaring with crackles. */
  log: (k, o, t) => {
    knock(k, o, t, { pitch: 380, gain: 0.12 });
    for (let i = 0; i < 6; i++) crackle(k, o, t + 0.15 + k.rng() * 0.8, { gain: 0.08 });
    swish(k, o, t + 0.1, { from: 400, to: 900, dur: 0.7, gain: 0.03 });
  },
  dial: (k, o, t) => ratchet(k, o, t, { count: 5, spacing: 0.07, gain: 0.07 }),
  page: (k, o, t) => {
    swish(k, o, t, { from: 2500, to: 5000, dur: 0.28, gain: 0.08 });
    grains(k, o, t, { dur: 0.25, count: 6, low: 2500, high: 6000, gain: 0.05 });
  },
  paper: (k, o, t) => {
    grains(k, o, t, { dur: 0.6, count: 14, low: 2000, high: 6000, gain: 0.06 });
    swish(k, o, t + 0.1, { from: 1800, to: 4000, dur: 0.45, gain: 0.06 });
  },
  book: (k, o, t) => {
    swish(k, o, t, { from: 900, to: 1800, dur: 0.3, gain: 0.08 });
    knock(k, o, t + 0.3, { pitch: 420, gain: 0.07 });
  },
  pot: (k, o, t) => bell(k, o, t, { pitch: 310, gain: 0.06, decay: 1.6 }),
  lid: (k, o, t) => {
    bell(k, o, t, { pitch: 740, gain: 0.04, decay: 0.6 });
    bell(k, o, t + 0.12, { pitch: 790, gain: 0.025, decay: 0.4 });
  },
  chair: (k, o, t) => creak(k, o, t, { pitch: 75, dur: 0.45, gain: 0.04 }),
  clock: (k, o, t) => {
    tick(k, o, t, { pitch: 2600, gain: 0.06 });
    tick(k, o, t + 0.45, { pitch: 2100, gain: 0.05 });
  },
  door: (k, o, t) => creak(k, o, t, { pitch: 95, dur: 0.9, gain: 0.035 }),
  doorClose: (k, o, t) => {
    creak(k, o, t, { pitch: 105, dur: 0.6, gain: 0.025 });
    knock(k, o, t + 0.75, { pitch: 300, gain: 0.08 });
  },
  curtain: (k, o, t) => {
    swish(k, o, t, { from: 700, to: 1500, dur: 0.6, gain: 0.08 });
    grains(k, o, t, { dur: 0.5, count: 8, low: 3000, high: 5000, gain: 0.025 });
  },
  switch: (k, o, t) => tick(k, o, t, { pitch: 3200, gain: 0.06 }),
  windchime: (k, o, t) => chimes(k, o, t, { gain: 0.035 }),
  cabinet: (k, o, t) => creak(k, o, t, { pitch: 85, dur: 0.7, gain: 0.035 }),
  drawer: (k, o, t) => {
    swish(k, o, t, { from: 500, to: 900, dur: 0.3, gain: 0.04 });
    knock(k, o, t + 0.3, { pitch: 500, gain: 0.05 });
  },
  pillow: (k, o, t) => {
    thump(k, o, t, { pitch: 90, gain: 0.08 });
    thump(k, o, t + 0.3, { pitch: 85, gain: 0.06 });
  },
  spin: (k, o, t) => whirr(k, o, t, { dur: 1.8, gain: 0.035 }),
  spinMetal: (k, o, t) => {
    whirr(k, o, t, { dur: 1.6, gain: 0.03, pitch: 2400 });
    bell(k, o, t, { pitch: 1320, gain: 0.015, decay: 0.8 });
  },
  turnMetal: (k, o, t) => creak(k, o, t, { pitch: 190, dur: 0.6, gain: 0.02 }),
  leaves: (k, o, t) => grains(k, o, t, { dur: 0.7, count: 22, low: 1500, high: 5000, gain: 0.03, grain: 0.02 }),
  flag: (k, o, t) => flap(k, o, t, { gain: 0.06 }),
  bell: (k, o, t) => bell(k, o, t, { pitch: 660, gain: 0.07, decay: 3 }),
  bigBell: (k, o, t) => {
    bell(k, o, t, { pitch: 262, gain: 0.09, decay: 6 });
    bell(k, o, t, { pitch: 524.5, gain: 0.03, decay: 4 });
  },
  shopBell: (k, o, t) => {
    for (let i = 0; i < 4; i++) bell(k, o, t + i * 0.09 + k.rng() * 0.03, { pitch: 1560 + k.rng() * 120, gain: 0.03, decay: 0.7 });
  },
  cloth: (k, o, t) => {
    flap(k, o, t, { gain: 0.04 });
    swish(k, o, t, { from: 600, to: 1200, dur: 0.4, gain: 0.025 });
  },
  /** Thrown stone leaving the hand (its splash is cued when it lands). */
  throw: (k, o, t) => swish(k, o, t, { from: 900, to: 2200, dur: 0.25, gain: 0.03 }),
  plop: (k, o, t) => splash(k, o, t, { gain: 0.07, size: 0.6 }),
  /** A skipping stone touching the water. */
  skip: (k, o, t) => drip(k, o, t, { pitch: 900 + k.rng() * 500, gain: 0.05 }),
  boat: (k, o, t) => {
    knock(k, o, t, { pitch: 260, gain: 0.07 });
    splash(k, o, t + 0.15, { gain: 0.04, size: 1 });
    creak(k, o, t + 0.2, { pitch: 70, dur: 0.6, gain: 0.015 });
  },
  gulls: (k, o, t) => {
    flap(k, o, t, { gain: 0.06 });
    flap(k, o, t + 0.25, { gain: 0.05 });
    gull(k, o, t + 0.3, { gain: 0.04 });
  },
  /** A lantern catching: the scratch of a match and a soft warm bloom of flame. */
  light: (k, o, t) => {
    swish(k, o, t, { from: 2500, to: 5000, dur: 0.12, gain: 0.04 });
    swish(k, o, t + 0.1, { from: 300, to: 800, dur: 0.5, gain: 0.04 });
    bell(k, o, t + 0.15, { pitch: 1568, gain: 0.01, decay: 1.2 });
  },
  /** Blowing a light out. */
  puff: (k, o, t) => swish(k, o, t, { from: 1200, to: 500, dur: 0.35, gain: 0.04 }),
  shutter: (k, o, t) => {
    creak(k, o, t, { pitch: 110, dur: 0.4, gain: 0.03 });
    knock(k, o, t + 0.45, { pitch: 520, gain: 0.06 });
  },
  stars: (k, o, t) => sparkle(k, o, t + 0.6, { gain: 0.03 }),
  glassDoor: (k, o, t) => {
    creak(k, o, t, { pitch: 140, dur: 0.6, gain: 0.02 });
    bell(k, o, t + 0.05, { pitch: 2350, gain: 0.008, decay: 0.6 });
  },
  window: (k, o, t) => {
    creak(k, o, t, { pitch: 120, dur: 0.5, gain: 0.025 });
    tick(k, o, t + 0.55, { pitch: 2200, gain: 0.04 });
  },
  branch: (k, o, t) => {
    grains(k, o, t, { dur: 0.6, count: 18, low: 1500, high: 5000, gain: 0.03, grain: 0.02 });
    for (let i = 0; i < 4; i++) drip(k, o, t + 0.2 + k.rng() * 0.6, { pitch: 600 + k.rng() * 600, gain: 0.03 });
  },
  lilypad: (k, o, t) => splash(k, o, t, { gain: 0.04, size: 0.4 }),
  birdhouse: (k, o, t) => {
    knock(k, o, t, { pitch: 650, gain: 0.07 });
    knock(k, o, t + 0.18, { pitch: 650, gain: 0.06 });
  },
  snow: (k, o, t) => grains(k, o, t, { dur: 0.4, count: 30, low: 700, high: 2500, gain: 0.04, q: 0.9, grain: 0.015 }),
  snowFall: (k, o, t) => {
    grains(k, o, t, { dur: 0.5, count: 16, low: 1500, high: 4000, gain: 0.025, grain: 0.02 });
    swish(k, o, t + 0.2, { from: 800, to: 400, dur: 0.7, gain: 0.03 });
  },
  axe: (k, o, t) => {
    grains(k, o, t, { dur: 0.15, count: 12, low: 1500, high: 4000, gain: 0.04 });
    bell(k, o, t + 0.05, { pitch: 1900, gain: 0.015, decay: 0.5 });
  },
  stone: (k, o, t) => {
    knock(k, o, t, { pitch: 1500, gain: 0.08, q: 4 });
    knock(k, o, t + 0.08, { pitch: 1700, gain: 0.03, q: 4 });
  },
  sled: (k, o, t) => swish(k, o, t, { from: 500, to: 300, dur: 1.4, gain: 0.04 }),
} satisfies Record<string, Recipe>;

export type SfxName = keyof typeof SFX;

/**
 * What each interaction sounds like, by the prompt shown when it was used. null = an action that makes no sound of
 * its own (a scene change with its own fade, a "please wait" prompt). Every prompt in the game must be listed here
 * (a test checks the source).
 */
export const PROMPT_SOUNDS: Record<string, SfxName | null> = {
  // Grassland / front door
  进入城堡: 'door',
  出门: 'door',
  // Portal doors
  推开门: 'door',
  关上门: 'doorClose',
  先关上门: null,
  '门后的世界正在准备…': null,
  '城堡那边正在准备…': null,
  // Hall
  添柴: 'log',
  火很旺了: null,
  转动转盘: 'dial',
  翻开书: 'page',
  合上书: 'page',
  碰一下铜锅: 'pot',
  掀开锅盖: 'lid',
  盖上锅盖: 'lid',
  拉开椅子: 'chair',
  推回椅子: 'chair',
  拨一下钟摆: 'clock',
  // Bedroom
  拉开窗帘: 'curtain',
  拉上窗帘: 'curtain',
  开灯: 'switch',
  关灯: 'switch',
  碰一下风铃: 'windchime',
  打开衣柜: 'cabinet',
  关上衣柜: 'cabinet',
  打开抽屉: 'drawer',
  关上抽屉: 'drawer',
  拍拍枕头: 'pillow',
  // Study
  转动地球仪: 'spin',
  抽出书: 'book',
  放回书: 'book',
  展开星图: 'paper',
  卷起星图: 'paper',
  拨动天球仪: 'spinMetal',
  // Terrace
  转动望远镜: 'turnMetal',
  拨动风向标: 'turnMetal',
  碰一下盆栽: 'leaves',
  摇一摇小旗: 'flag',
  敲一下铜铃: 'bell',
  // Seaside
  摇响门铃: 'shopBell',
  拨一下晾着的衣服: 'cloth',
  往海里扔石子: 'throw',
  推一下小船: 'boat',
  惊动海鸥: 'gulls',
  点亮灯笼: 'light',
  熄灭灯笼: 'puff',
  推开百叶窗: 'shutter',
  关上百叶窗: 'shutter',
  // Starlake
  打个水漂: 'throw',
  看看星星: 'stars',
  // Rain garden
  推开温室门: 'glassDoor',
  关上温室门: 'glassDoor',
  推开天窗: 'window',
  关上天窗: 'window',
  摇一摇花枝: 'branch',
  拨一下荷叶: 'lilypad',
  敲敲鸟屋: 'birdhouse',
  转一下小风车: 'spin',
  点亮园灯: 'light',
  熄灭园灯: 'puff',
  // Snow peak
  敲响山顶的铃: 'bigBell',
  滚个雪球: 'snow',
  再滚一个: 'snow',
  给雪人安个头: 'snow',
  推倒雪人: 'snowFall',
  拔出冰镐: 'axe',
  插回冰镐: 'axe',
  往石堆上添一块石头: 'stone',
  点亮提灯: 'light',
  熄灭提灯: 'puff',
  摇一摇松枝: 'snowFall',
  推一下雪橇: 'sled',
  把雪橇拉回来: 'sled',
  // Seats, flowers, seagulls & quiet ritual cues added in later phases
  坐一会儿: null,
  种下一颗花种: 'leaves',
  看看小花: null,
  闻一闻花香: null,
  喂海鸥: 'gulls',
  '坐在露台上看远山缓缓退去 · P 拍照': null,
  'T 等一场晨光或日落 · P 拍照': null,
  'F 放一盏纸灯 · T 等一场月升 · P 拍照': null,
  'F 放一只纸船 · P 拍照': null,
  'F 把纸交给风 · P 拍照': null,
  '起身漫步时按 L 可以留下一盏小灯': null,
  'F 放一盏纸灯': null,
  'F 放一只纸船': null,
  'F 把纸交给风': null,
};

/** What the ground underfoot is, for footsteps. */
export type Surface = 'grass' | 'wood' | 'stone' | 'gravel' | 'snow' | 'earth' | 'puddle';

/** One footstep on `surface`; `weight` 1 = a step, more for landing from a jump. */
export function footstep(kit: SoundKit, out: AudioNode, when: number, surface: Surface, weight = 1): void {
  // 1.6: measured in the browser, steps sat too far under the ambience.
  const w = 1.6 * weight * kit.range(0.8, 1.1);
  switch (surface) {
    case 'grass':
      grains(kit, out, when, { dur: 0.1, count: 7, low: 1500, high: 4500, gain: 0.02 * w, grain: 0.018 });
      thump(kit, out, when, { pitch: 70, gain: 0.02 * w });
      break;
    case 'wood':
      knock(kit, out, when, { pitch: 420, gain: 0.035 * w, q: 2 });
      break;
    case 'stone':
      knock(kit, out, when, { pitch: 1400, gain: 0.025 * w, q: 2.5 });
      thump(kit, out, when, { pitch: 80, gain: 0.015 * w });
      break;
    case 'gravel':
      grains(kit, out, when, { dur: 0.12, count: 10, low: 2000, high: 6000, gain: 0.025 * w, q: 1.5 });
      thump(kit, out, when, { pitch: 75, gain: 0.015 * w });
      break;
    case 'snow':
      grains(kit, out, when, { dur: 0.17, count: 16, low: 700, high: 2600, gain: 0.03 * w, q: 0.9, grain: 0.014 });
      thump(kit, out, when, { pitch: 65, gain: 0.015 * w });
      break;
    case 'earth':
      thump(kit, out, when, { pitch: 75, gain: 0.03 * w });
      grains(kit, out, when, { dur: 0.06, count: 3, low: 800, high: 2000, gain: 0.01 * w });
      break;
    case 'puddle':
      splash(kit, out, when, { gain: 0.035 * w, size: 0.5 });
      break;
  }
}
