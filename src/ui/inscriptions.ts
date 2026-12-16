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

  update(dt: number, seatId: string | null, enabled: boolean): string | null {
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
      const lines = SEAT_INSCRIPTIONS[seatId];
      if (!lines || lines.length === 0) return null;
      const prev = this.lastIdx.get(seatId) ?? -1;
      const next = (prev + 1) % lines.length;
      this.lastIdx.set(seatId, next);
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
