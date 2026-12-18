import type { SeasonName } from '../core/season';

export const SEAT_INSCRIPTIONS: Record<string, readonly string[]> = {
  'grassland-meadow': [
    '风把草浪一波波推向远山，远处有座慢慢走的房子。',
    '云影从脚边滑过，又轻轻盖住山坡。',
    '花开在风路过的地方，什么都不必赶。',
    '站着看很久，或者坐着看很久，草地都在这里。',
  ],
  'hall-hearth': [
    '炉火慢慢缩着又亮起，屋里什么都不急。',
    '阳光斜过窗棂，尘埃像在时间里停住了一瞬。',
    '壁炉边很暖，门外四方天地随时等你。',
    '听着火光轻轻跳动，刚才的疲惫就落下来了。',
  ],
  'castle-terrace': [
    '风从草原那边吹上露台，带着一点青草的气味。',
    '坐在高处看远山慢慢向后退，像乘上一趟很慢的列车。',
    '云就在触手可及的地方飘过，世界很大，这里很轻。',
    '栏杆外是无边的天色，此刻只需发一会儿呆。',
  ],
  'seaside-harbour': [
    '浪一次次漫过石阶，又轻轻退回海里。',
    '午后的海风把晾衣绳吹得微微起伏，阳光落在水面上。',
    '远处灯塔静静立着，小船在港湾里轻轻晃。',
    '海面闪着碎金，风里有一点温暖的咸味。',
  ],
  'starlake-shore': [
    '月亮把湖面照成一面镜子，连星星也落进水里。',
    '萤火虫不急着去哪儿，只是围着夜色慢慢打转。',
    '水波轻轻碰一下栈桥，夜就更静了一分。',
    '在这里不需要说话，星光会替你照亮湖岸。',
  ],
  'raingarden-eave': [
    '雨丝细细落下来，打湿了花瓣和石板小路。',
    '屋檐下是干爽的，池塘里的涟漪一圈圈散开。',
    '玻璃温室在雨雾里泛着柔和的暖绿。',
    '听雨落下，看着花枝沾满水珠，心也跟着润起来。',
  ],
  'snowpeak-deck': [
    '风从山那边来，带着一点雪的气味。',
    '云海在脚下慢慢起伏，远峰浮在淡蓝的天边。',
    '经幡在风里轻轻翻动，山顶安静得能听见自己的呼吸。',
    '站在这里看云海涨落，心事也变得很小。',
  ],
};

/**
 * L6: lines for a seat in a season that changes what it looks at. Summer keeps the base lines above; a season left
 * out here (or a seat, like the snow peak's) keeps them too. Two lines each, so they never wear thin in one season.
 */
export const SEASON_SEAT_INSCRIPTIONS: Record<string, Partial<Record<SeasonName, readonly string[]>>> = {
  'grassland-meadow': {
    spring: ['草尖刚冒出新绿，风里有一点花香。', '远处的山坡开满了小花，城堡慢慢走过去。'],
    autumn: ['草浪变成了金色，风一吹就沙沙地响。', '有雁排成一行，从城堡上空往南飞。'],
    winter: ['雪把草原盖得很平，城堡的屋顶也白了。', '雪落得很轻，四下安静得只剩下风。'],
  },
  'castle-terrace': {
    spring: ['露台下的草原一片新绿，风是暖的。', '坐在高处，看春天一点点铺满山坡。'],
    autumn: ['从露台望出去，草原已经黄了一半。', '风有些凉了，远山染上了一层暖色。'],
    winter: ['露台外一片白，远山像淡淡的墨痕。', '雪停的时候，天地之间只剩下慢慢的脚步。'],
  },
  'hall-hearth': {
    autumn: ['秋夜长了，炉火也烧得更旺一些。', '秋风轻轻敲着窗，壁炉边刚刚好。'],
    winter: ['外面落着雪，炉火就显得格外暖。', '窗外白茫茫的，屋里只有火光轻轻跳动。'],
  },
  'seaside-harbour': {
    spring: ['海风变软了，晾衣绳上的衣服轻轻摆。', '港湾里的水，比冬天亮了许多。'],
    autumn: ['海面的颜色深了，风里有一点凉意。', '小镇后面的山坡黄了，浪声还是一样慢。'],
    winter: ['屋顶落了雪，海浪还是一下一下地来。', '冬天的海很安静，灯塔在雪里站着。'],
  },
  'starlake-shore': {
    spring: ['萤火虫三三两两地回来了，湖水还有点凉。', '岸边的芦苇冒出了新芽。'],
    autumn: ['萤火少了，湖面倒映的星星更清楚。', '树叶落进湖里，慢慢漂远。'],
    winter: ['湖岸落了雪，星光照得一片银白。', '没有萤火的夜晚，月亮显得更亮。'],
  },
  'raingarden-eave': {
    spring: ['雨落在新开的花上，花瓣一片片飘下来。', '春雨很细，温室里的绿意浓得化不开。'],
    autumn: ['雨里夹着落叶，石板路上铺了一层金黄。', '秋雨凉了，温室的灯光显得更暖。'],
    winter: ['雨里夹着细雪，落在屋檐上没有声音。', '花圃都睡了，只有温室还亮着暖光。'],
  },
};

/** The lines a seat offers in `season`: its seasonal ones if it has them, else its base lines. */
export function seatLines(seatId: string, season: SeasonName | null = null): readonly string[] | undefined {
  const seasonal = season ? SEASON_SEAT_INSCRIPTIONS[seatId]?.[season] : undefined;
  return seasonal && seasonal.length > 0 ? seasonal : SEAT_INSCRIPTIONS[seatId];
}

/** Starts just after the brief "移动起身" sit hint (4 s) has faded, so the two lines never share the screen. */
export const SETTLE_DELAY = 4.6;
export const DISPLAY_SECONDS = 8.0;

/**
 * Quiet storybook inscription director (H5):
 * After sitting at a viewpoint for ~4.6 s, softly reveals one short descriptive line for ~8 s, then fades away.
 */
export class InscriptionDirector {
  private seatId: string | null = null;
  private sitElapsed = 0;
  private shownLine: string | null = null;
  private readonly lastIdx = new Map<string, number>();

  /** `season` is the dominant season of the place the seat is in (null: the base lines). */
  update(dt: number, seatId: string | null, enabled: boolean, season: SeasonName | null = null): string | null {
    if (!enabled || !seatId) {
      this.seatId = null;
      this.sitElapsed = 0;
      this.shownLine = null;
      return null;
    }

    if (seatId !== this.seatId) {
      this.seatId = seatId;
      this.sitElapsed = 0;
      this.shownLine = null;
    }

    this.sitElapsed += dt;
    if (this.sitElapsed < SETTLE_DELAY || this.sitElapsed > SETTLE_DELAY + DISPLAY_SECONDS) {
      return null;
    }

    if (this.shownLine === null) {
      const lines = seatLines(seatId, season);
      if (!lines || lines.length === 0) return null;
      const key = lines === SEAT_INSCRIPTIONS[seatId] ? seatId : `${seatId}:${season}`;
      const prev = this.lastIdx.get(key) ?? -1;
      const next = (prev + 1) % lines.length;
      this.lastIdx.set(key, next);
      this.shownLine = lines[next];
    }
    return this.shownLine;
  }

  reset(): void {
    this.seatId = null;
    this.sitElapsed = 0;
    this.shownLine = null;
  }
}
