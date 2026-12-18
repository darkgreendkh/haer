import {
  dominantSeason, isSeasonPlace, seasonLabel, seasonWeightsForDate,
  type SeasonName, type SeasonPlace, type SeasonPreference,
} from '../core/season';
import { WORLD_TITLES, type WorldTitle } from './worldTitles';

/** The loading overlay's line for booting into `sceneId` (正在展开雨中花园…); unknown ids keep the meadow's. */
export function loadingTextFor(sceneId: string): string {
  const name = sceneId === 'grassland' ? undefined : WORLD_TITLES[sceneId]?.name;
  return `正在展开${name ?? '草原'}…`;
}

/** Where the entry page's season line points: the castle hall stands in the meadow, so it names "城堡外". */
const PLACE_WORDS: Record<string, string> = { interior: '城堡外', grassland: '草原' };

function placeWords(sceneId: string): string {
  return PLACE_WORDS[sceneId] ?? WORLD_TITLES[sceneId]?.name ?? PLACE_WORDS.grassland;
}

/** The entry page's line for the place you are about to enter: "此刻雨中花园正值初冬". */
export function seasonLineFor(sceneId: string, pref: SeasonPreference, date: Date = new Date()): string {
  return `此刻${placeWords(sceneId)}正值${seasonLabel(pref, date)}`;
}

/** The season a place is in for copy: the calendar's dominant one, or the pinned one. */
export function seasonNameOf(pref: SeasonPreference, date: Date = new Date()): SeasonName {
  return pref === 'auto' ? dominantSeason(seasonWeightsForDate(date)) : pref;
}

const GREETINGS: Record<SeasonName, string> = {
  spring: '风变软了，花一朵朵醒过来',
  summer: '日子变长了，草也长得很高',
  autumn: '叶子黄了，有雁往南飞',
  winter: '今年的第一场雪，落得很轻',
};

/** Places whose season shows differently get their own line. */
const PLACE_GREETINGS: Partial<Record<SeasonPlace, Partial<Record<SeasonName, string>>>> = {
  raingarden: {
    spring: '雨落在新开的花上',
    autumn: '雨里飘着几片黄叶',
    winter: '雨里夹着细雪，玻璃屋更暖了',
  },
  seaside: { winter: '小镇的屋顶落了今年的第一场雪' },
  starlake: {
    spring: '湖边又亮起了零星的萤火',
    summer: '萤火虫都回来了',
    autumn: '萤火少了，夜风有些凉',
    winter: '湖边落了雪，夜更静了',
  },
  snowpeak: {
    spring: '山下回暖了，山顶还是雪',
    summer: '山上短短的夏天，风也温和了些',
    autumn: '天更高了，远峰清清楚楚',
    winter: '风雪紧了，云海压得更低',
  },
};

/**
 * Which turn of the seasons a visit belongs to. A calendar winter runs December to February, so January belongs to
 * the winter that began the December before; a pinned season is one turn of its own.
 */
export function seasonTurnKey(pref: SeasonPreference, date: Date = new Date()): string {
  if (pref !== 'auto') return `${pref}-pinned`;
  const season = seasonNameOf(pref, date);
  const year = season === 'winter' && date.getMonth() < 2 ? date.getFullYear() - 1 : date.getFullYear();
  return `${season}-${year}`;
}

const GREETED_KEY = 'haer:season-greeted:v1';

interface GreetStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStore(): GreetStore | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * L6: a quiet once-a-season greeting. The first time you arrive in a place after its season has turned (the first
 * snow on the meadow, the fireflies back at the lake), it shows one line through the world-title reveal, then never
 * again until the next turn. Remembered across visits; a place's first-ever greeting is the season it is in.
 */
export class SeasonGreeter {
  private readonly greeted: Partial<Record<SeasonPlace, string>>;

  constructor(private readonly store: GreetStore | null = defaultStore()) {
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(store?.getItem(GREETED_KEY) ?? 'null');
    } catch {
      parsed = null;
    }
    this.greeted = {};
    if (parsed && typeof parsed === 'object') {
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (isSeasonPlace(k) && typeof v === 'string') this.greeted[k] = v;
      }
    }
  }

  /** The greeting for arriving in `sceneId` now, or null (indoors, or already greeted this turn). Marks it greeted. */
  onArrive(sceneId: string, pref: SeasonPreference, date: Date = new Date()): WorldTitle | null {
    if (!isSeasonPlace(sceneId)) return null;
    const turn = seasonTurnKey(pref, date);
    if (this.greeted[sceneId] === turn) return null;
    this.greeted[sceneId] = turn;
    try {
      this.store?.setItem(GREETED_KEY, JSON.stringify(this.greeted));
    } catch {
      // Private mode or a full store: greeting again next visit is harmless.
    }
    const season = seasonNameOf(pref, date);
    const world = WORLD_TITLES[sceneId]?.name ?? sceneId;
    return {
      name: `${seasonLabel(pref, date)}的${world}`,
      subtitle: PLACE_GREETINGS[sceneId]?.[season] ?? GREETINGS[season],
    };
  }
}
