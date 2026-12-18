export interface WorldTitle {
  readonly name: string;
  readonly subtitle: string;
}

export const WORLD_TITLES: Record<string, WorldTitle> = {
  grassland: { name: '辽阔草原', subtitle: '风吹草低，城堡在远处漫步' },
  interior: { name: '魔法城堡', subtitle: '壁炉正暖，门后通向四方天地' },
  seaside: { name: '海边小镇', subtitle: '午后晴港，浪声轻轻拍岸' },
  starlake: { name: '星空下的湖', subtitle: '静夜如镜，萤火绕岸微明' },
  raingarden: { name: '雨中花园', subtitle: '细雨打叶，玻璃屋里藏着暖意' },
  snowpeak: { name: '雪山山顶', subtitle: '云海之上，风带着经幡远去' },
};

/** Duration (seconds) a first-arrival world title stays gently visible before fading out (E4). */
export const TITLE_SHOW_SECONDS = 4.2;

/**
 * Tracks first arrival in each world and schedules a single poetic title reveal per scene (E4).
 * Never interrupts or repeats once a world has been greeted.
 */
export class WorldTitleTracker {
  private readonly seen = new Set<string>();
  private active: WorldTitle | null = null;
  private remaining = 0;

  /** Marks `sceneId` as visited; returns its title if this is the first arrival (skips initial boot grassland). */
  onArrive(sceneId: string, silent = false): WorldTitle | null {
    if (this.seen.has(sceneId)) return null;
    this.seen.add(sceneId);
    if (silent) return null;
    const title = WORLD_TITLES[sceneId] ?? null;
    if (!title) return null;
    this.active = title;
    this.remaining = TITLE_SHOW_SECONDS;
    return title;
  }

  /** Shows `title` through the same quiet reveal (the season greeting); returns it, or null when given null. */
  present(title: WorldTitle | null): WorldTitle | null {
    if (!title) return null;
    this.active = title;
    this.remaining = TITLE_SHOW_SECONDS;
    return title;
  }

  update(dt: number): WorldTitle | null {
    if (this.remaining <= 0) {
      this.active = null;
      return null;
    }
    this.remaining = Math.max(0, this.remaining - dt);
    if (this.remaining <= 0) this.active = null;
    return this.active;
  }

  clear(): void {
    this.active = null;
    this.remaining = 0;
  }
}
