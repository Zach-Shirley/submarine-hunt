// What is kept in the browser. Every value is checked when it is read, so an old or damaged save never breaks the game.
import { checkTour, type Tour } from '../sim/tour.ts';
import type { LevelId } from '../sim/types.ts';

const KEY = 'submarine-hunt:save';
export interface Save {
  v: 1;
  /** Best seals for each mission and level: three bits. */ won: Record<string, Partial<Record<LevelId, number>>>;
  level: LevelId;
  volume: number;
  muted: boolean;
  calm: boolean;
  noflash: boolean;
  big: boolean;
  hints: boolean;
  /** Time speeds up by itself while nothing needs the player. */ quick: boolean;
  /** The player has used Skip ahead, so it needs no more explaining. */ skipped: boolean;
  patrols: number;
  /** The long patrol under way, and how it stood before the last mission, for another try. */ tour: Tour | null;
  /** Long patrols brought home, and the most tons sunk in one. */ homes: number;
  best: number;
}
const LEVELS: LevelId[] = ['easy', 'standard', 'hard'];
export function load(): Save {
  const s: Save = {
    v: 1,
    won: {},
    level: 'easy',
    volume: 0.7,
    muted: false,
    calm: false,
    noflash: false,
    big: false,
    hints: true,
    quick: true,
    skipped: false,
    patrols: 0,
    tour: null,
    homes: 0,
    best: 0,
  };
  try {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) s.calm = s.noflash = true;
    const o = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!o || typeof o !== 'object') return s;
    if (LEVELS.includes(o.level)) s.level = o.level;
    if (typeof o.volume === 'number' && o.volume >= 0 && o.volume <= 1) s.volume = o.volume;
    for (const k of ['muted', 'calm', 'noflash', 'big', 'hints', 'quick', 'skipped'] as const)
      if (typeof o[k] === 'boolean') s[k] = o[k];
    if (Number.isFinite(o.patrols) && o.patrols >= 0) s.patrols = Math.floor(o.patrols);
    for (const k of ['homes', 'best'] as const) if (Number.isFinite(o[k]) && o[k] >= 0) s[k] = Math.floor(o[k]);
    s.tour = checkTour(o.tour);
    if (o.won && typeof o.won === 'object')
      for (const [id, w] of Object.entries(o.won as Record<string, Record<string, unknown>>)) {
        if (!w || typeof w !== 'object') continue;
        const q: Partial<Record<LevelId, number>> = {};
        for (const l of LEVELS) if (typeof w[l] === 'number') q[l] = (w[l] as number) & 7;
        s.won[id] = q;
      }
  } catch {
    /* A blocked or broken store means playing without saving */
  }
  return s;
}
export function store(s: Save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* as above */
  }
}
