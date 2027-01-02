// The long patrol: six stops from harbour to home. Damage, torpedoes and tiredness carry over,
// the player chooses where to go, and the Kestrel follows.
import { TAU, clamp, rng } from './math.ts';
import { CREW, IDS, level, skill, type Mate } from './crew.ts';
import { learn, noHabits, type Habits } from './rival.ts';
import type { SeaPlan } from './sea.ts';
import { LEVELS, type Fit, type FoePlan, type LevelId, type Mission } from './types.ts';
import type { World } from './world.ts';

export const LEGS = 6;
export type PlaceKind = 'traders' | 'convoy' | 'prize' | 'duel' | 'rafts' | 'supply' | 'strait' | 'gate';
export type Water = 'open' | 'line' | 'slope' | 'squalls' | 'storm' | 'echo' | 'ice';
export const WATERS: Record<Water, { name: string; text: string }> = {
  open: { name: 'Open water', text: 'Nothing to hide under but silence.' },
  line: { name: 'Cold line', text: 'Dive below the cold line and they can hardly hear you.' },
  slope: { name: 'Sloping cold line', text: 'The cold line is high in one place and low in another. Watch the depth column.' },
  squalls: { name: 'Passing rain', text: 'While rain falls, nobody hears far. Move then, and be still after.' },
  storm: { name: 'Storm', text: 'Nobody hears far, and that includes you.' },
  echo: { name: 'Echoing depths', text: 'Between two depths sound carries far. You hear more there, and so do they.' },
  ice: { name: 'Ice', text: 'Ships cannot follow you under it. When it grinds, nobody hears far.' },
};
export const KINDS: Record<PlaceKind, { name: string; does: string; gain: string; risk: 1 | 2 | 3 }> = {
  traders: { name: 'Traders', does: 'Two cargo ships, sailing alone. Sink one.', gain: 'Little danger, few tons', risk: 1 },
  convoy: { name: 'Convoy', does: 'Four cargo ships under guard. Sink two.', gain: 'Many tons sunk', risk: 2 },
  prize: { name: 'Tanker', does: 'One big tanker and two warships. Sink it.', gain: 'The most tons sunk', risk: 3 },
  duel: { name: 'Submarine', does: 'Another boat, hunting you. Sink it.', gain: 'The Kestrel loses a day', risk: 3 },
  rafts: {
    name: 'Life raft',
    does: 'People in the water, and a warship near. Bring them aboard.',
    gain: 'The crew takes heart',
    risk: 2,
  },
  supply: {
    name: 'Supply boat',
    does: 'Meet it, come up, and lie still beside it.',
    gain: '4 torpedoes, 2 decoys, repairs, and no Kestrel',
    risk: 1,
  },
  strait: { name: 'Narrows', does: 'Slip past the guards to the far side.', gain: 'The Kestrel loses a day', risk: 2 },
  gate: { name: 'The way home', does: 'The Kestrel is waiting. Get past it, or sink it.', gain: 'Home', risk: 3 },
};
export interface Place {
  kind: PlaceKind;
  water: Water;
  /** On the patrol chart, 0 to 1. */ x: number;
  y: number;
}
export interface Stop {
  kind: PlaceKind;
  water: Water;
  x: number;
  y: number;
  won: boolean;
  tons: number;
  sunk: number;
  hurt: number;
  rival: boolean;
}
export interface Tour {
  v: 1;
  seed: number;
  level: LevelId;
  leg: number;
  day: number;
  hull: number;
  torps: number;
  decoys: number;
  /** 0 fresh, 100 worn out. */ tired: number;
  /** Days the Kestrel is behind. */ lead: number;
  met: number;
  /** The Kestrel has been hit before. */ burned: boolean;
  habits: Habits;
  crew: Mate[];
  log: Stop[];
  tries: number;
  state: 'sea' | 'home' | 'lost';
  /** The Kestrel was sunk at the end. */ sank: boolean;
}
export const MOST = { torps: 10, decoys: 5 };
export function newTour(seed: number, level: LevelId): Tour {
  return {
    v: 1,
    seed,
    level,
    leg: 0,
    day: 1,
    hull: 100,
    torps: 7 + LEVELS[level].extra,
    decoys: 3,
    tired: 5,
    lead: 2,
    met: 0,
    burned: false,
    habits: noHabits(),
    crew: IDS.map((id) => ({ id, xp: 0, hurt: 0 })),
    log: [],
    tries: 0,
    state: 'sea',
    sank: false,
  };
}
export const HARBOUR = { x: 0.07, y: 0.72 },
  HOME = { x: 0.9, y: 0.3 };
/** Where you can go next: always something to attack and something else. The same patrol always offers the same places. */
export function places(t: Tour): Place[] {
  const r = rng(t.seed * 97 + t.leg * 13 + 5),
    pick = <T>(l: T[]) => l[Math.floor(r() * l.length)],
    L = t.leg,
    x = 0.07 + (L + 1) * 0.138;
  r();
  if (L >= LEGS - 1) return [{ kind: 'gate', water: pick(['line', 'slope', 'squalls']), x: HOME.x - 0.055, y: HOME.y + 0.06 }];
  const war = pick<PlaceKind>(
      L === 0 ? ['traders'] : L === 1 ? ['traders', 'convoy'] : L === 2 ? ['convoy', 'prize'] : ['convoy', 'prize', 'duel'],
    ),
    other = pick<PlaceKind>(L === 0 ? ['strait'] : L % 2 ? ['rafts', 'strait'] : ['strait', 'rafts']),
    kinds: PlaceKind[] = L === 0 ? [war, other] : [war, other, 'supply'];
  // Late in the patrol, sometimes two targets and no supply boat, unless you need it
  if (L >= 3 && t.torps > 4 && r() < 0.5) kinds[2] = war === 'duel' ? 'convoy' : 'duel';
  const used = new Set<Water>(),
    water = (k: PlaceKind): Water => {
      const l: Water[] =
        L === 0
          ? [k === 'traders' ? 'line' : 'squalls']
          : k === 'duel'
            ? ['slope', 'echo', 'line', ...(L >= 2 ? (['ice'] as Water[]) : [])]
            : k === 'strait'
              ? ['squalls', 'slope', 'line', ...(L >= 2 ? (['ice', 'ice'] as Water[]) : [])]
              : k === 'rafts' || k === 'supply'
                ? ['line', 'squalls', 'slope']
                : ['line', 'slope', 'echo', 'squalls', ...(L >= 2 ? (['storm', 'open'] as Water[]) : [])];
      const free = l.filter((w) => !used.has(w)),
        w = pick(free.length ? free : l);
      used.add(w);
      return w;
    };
  const n = kinds.length;
  return kinds.map((kind, i) => {
    const w = water(kind),
      mid = 0.66 - L * 0.045,
      y = mid + (i - (n - 1) / 2) * 0.27 + (r() - 0.5) * 0.06;
    return { kind, water: w, x: x + (r() - 0.5) * 0.04, y: clamp(w === 'ice' ? Math.min(y, 0.24) : y, 0.1, 0.9) };
  });
}
/** Whether the Kestrel will be at a place. Nobody knows where the supply boat waits, and a ship cannot follow under ice. */
export const meets = (t: Tour, p: Pick<Place, 'kind' | 'water'>) =>
  p.kind === 'gate' || (p.kind !== 'supply' && p.water !== 'ice' && (t.lead <= 0 || (t.leg >= 2 && !t.met)));
const sea = (w: Water, r: () => number, seed: number): SeaPlan => {
  const s: SeaPlan = {
    size: 3600,
    floor: 150 + r() * 40,
    rough: 50 + r() * 35,
    seed,
    layer: 0,
    ambient: 18.5 + r() * 2,
    moon: 0.55 + r() * 0.45,
    fog: 0,
    rain: 0,
    hills: [0, 1].map(() => ({ x: (r() - 0.5) * 4200, z: (r() - 0.5) * 4200, r: 450 + r() * 450, top: 55 + r() * 45 })),
    wrecks: [{ x: (r() - 0.5) * 2000, z: (r() - 0.5) * 2000, turn: r() * TAU }],
  };
  if (w === 'line') s.layer = 65 + Math.round(r() * 5) * 5;
  if (w === 'slope') {
    s.layer = 80;
    s.tilt = 34;
  }
  if (w === 'squalls') {
    s.layer = r() < 0.5 ? 85 : 0;
    s.rain = 0.5;
    s.squall = { every: 105, long: 48, add: 9, first: 25 + r() * 20 };
  }
  if (w === 'storm') {
    s.ambient = 27;
    s.rain = 1;
  }
  if (w === 'echo') s.echo = [72, 104];
  if (w === 'ice') s.squall = { every: 90, long: 30, add: 9, first: 30 + r() * 20 };
  return s;
};
/** The mission at a place. */
export function leg(t: Tour, p: Place): Mission {
  const i = Math.max(
      0,
      places(t).findIndex((q) => q.kind === p.kind && q.water === p.water),
    ),
    seed = t.seed * 41 + t.leg * 7 + i,
    r = rng(seed + 3);
  r();
  const S = sea(p.water, r, (seed % 900) + 200),
    turn = p.water === 'ice' ? 0 : r() * TAU,
    s = Math.sin(turn),
    c = Math.cos(turn),
    at = (a: number, b: number): [number, number] => [Math.round(a * c - b * s), Math.round(a * s + b * c)],
    spot = (a: number, b: number) => ({ x: at(a, b)[0], z: at(a, b)[1] }),
    foes: FoePlan[] = [],
    late = t.leg >= 3 && t.level !== 'easy',
    v = 4 + r() * 0.8,
    ship = (a: number, b: number, kind: FoePlan['kind']) =>
      foes.push({ kind, ...spot(a, b), v, route: [at(4600, b + 80)], target: true }),
    guard = (a: number, b: number, ward: number, off: [number, number], pings = 0) =>
      foes.push({ kind: 'escort', ...spot(a, b), v: 5, ward, off, pings }),
    sweep = (route: [number, number][], pings = 0, load = 1) =>
      foes.push({
        kind: 'escort',
        ...spot(...route[route.length - 1]),
        v: 5.5,
        route: route.map((q) => at(...q)),
        loop: true,
        pings,
        load,
      });
  const K = KINDS[p.kind],
    W = WATERS[p.water],
    m: Mission = {
      id: `tour-${t.seed}-${t.leg}-${i}`,
      name: K.name,
      idea: W.name,
      brief: [K.does, W.text],
      tip: '',
      sea: S,
      you: { ...spot(350 + r() * 300, 1250), h: 0, depth: 50, speed: 1, torps: t.torps, decoys: t.decoys },
      foes,
      goals: [],
    };
  let look = spot(-1500, -200),
    near = 900;
  const slip = { kind: 'slip', text: 'Slip away' } as const;
  if (p.kind === 'traders') {
    ship(-1700, -250, 'freighter');
    ship(-2150, 120, r() < 0.4 ? 'tanker' : 'freighter');
    m.goals = [{ kind: 'sink', text: 'Sink one ship', need: 1 }];
    look = spot(-1700, -100);
  } else if (p.kind === 'convoy') {
    for (let k = 0; k < 4; k++) ship(-1800 - (k >> 1) * 500 - r() * 120, -320 + (k % 2) * 420, k === 3 ? 'tanker' : 'freighter');
    guard(-1250, -150, 0, [560, 200]);
    if (late) guard(-2500, 300, 3, [-380, 300], 45);
    m.goals = [{ kind: 'sink', text: 'Sink two ships', need: 2 }, slip];
    look = spot(-1900, -100);
  } else if (p.kind === 'prize') {
    ship(-1900, -250, 'tanker');
    guard(-1400, -420, 0, [460, 300]);
    guard(-2100, 150, 0, [-220, -420], late ? 40 : 0);
    m.goals = [{ kind: 'sink', text: 'Sink the tanker', need: 1 }, slip];
    look = spot(-1800, -150);
  } else if (p.kind === 'duel') {
    foes.push({
      kind: 'hunter',
      ...spot(-400, -1100),
      v: 4,
      depth: 75,
      torps: late ? 5 : 4,
      loop: true,
      target: true,
      route: [at(-1100, -700), at(-700, 450), at(800, 500), at(1000, -700), at(0, -1200)],
    });
    m.goals = [{ kind: 'sink', text: 'Sink the submarine', need: 1 }];
    look = spot(0, -500);
  } else if (p.kind === 'rafts' || p.kind === 'supply') {
    const supply = p.kind === 'supply',
      q = spot(-300 - r() * 300, supply ? -150 : -350);
    foes.push({ kind: 'raft', ...q, v: 0, name: supply ? 'Supply boat' : 'Life raft', look: supply ? 'trawler' : undefined });
    sweep(
      supply
        ? [
            [-1700, -2200],
            [1500, -2100],
          ]
        : [
            [-1700, -1400],
            [1300, -1600],
            [1400, -800],
          ],
      supply ? 0 : 75,
      0.5,
    );
    m.goals = [
      {
        kind: 'rescue',
        text: supply ? 'Meet the supply boat' : 'Reach the life raft',
        need: 1,
        supply,
      },
      ...(supply ? [] : [slip]),
    ];
    look = q;
    near = supply ? 420 : 650;
    m.tip = 'Tap it on the chart to steer there. Beside it, come up near the surface, stop, and hold still.';
  } else if (p.kind === 'strait') {
    sweep(
      [
        [-1100, 350],
        [1100, 250],
      ],
      0,
    );
    sweep(
      [
        [1000, -550],
        [-1000, -450],
      ],
      38,
    );
    m.goals = [{ kind: 'reach', text: 'Reach the far side', ...spot(0, -1250), r: 260 }];
    look = spot(0, -100);
    near = 1000;
  } else {
    foes.push({
      kind: 'escort',
      name: 'The Kestrel',
      ...spot(-200, -500),
      v: 5.5,
      route: [at(-800, -350), at(700, -500), at(0, -900)],
      loop: true,
      pings: 55,
      rival: true,
      hits: t.burned || t.level === 'easy' ? 1 : 2,
      sharp: 1,
    });
    if (t.level !== 'easy')
      sweep(
        [
          [1100, 150],
          [-1100, 100],
        ],
        0,
        0.5,
      );
    m.goals = [{ kind: 'home', text: 'Get past the Kestrel, or sink it', ...spot(0, -1500), r: 280 }];
    look = spot(0, -500);
    near = 900;
    m.brief = ['Beyond the Kestrel is the harbour. Get past it, or sink it. Either way, we are going home.', W.text];
  }
  // It turns up where you are, a few minutes behind
  if (meets(t, p) && p.kind !== 'gate')
    foes.push({
      kind: 'escort',
      name: 'The Kestrel',
      ...(p.kind === 'rafts' ? spot(2100, -1900) : spot(1700, -1300)),
      v: 6.5,
      route:
        p.kind === 'rafts'
          ? [at(1000, -1200), at(-1200, -1700), at(1200, -1900)]
          : [at(300, -200), at(-900, -500), at(800, -900)],
      loop: true,
      pings: p.kind === 'rafts' ? 90 : 60,
      rival: true,
      slips: true,
      load: t.met && p.kind !== 'rafts' ? 1 : 0.5,
    });
  if (p.water === 'ice') {
    // Surface ships stay in the open water; under the roof only a submarine can follow
    S.ice = {
      holes: [
        { x: at(0, 1250)[0], z: at(0, 1250)[1], r: 420 },
        { x: at(0, -1250)[0], z: at(0, -1250)[1], r: 380 },
      ],
    };
    S.floor = Math.max(S.floor, 170);
    S.hills = [];
    m.you.depth = 60;
    if (p.kind === 'strait') {
      foes.length = 0;
      foes.push({
        kind: 'hunter',
        ...spot(-700, -450),
        v: 4,
        depth: 85,
        torps: late ? 2 : 1,
        loop: true,
        route: [at(800, -350), at(-800, -500)],
      });
      m.brief[0] = 'A way through under the ice. Another submarine guards it. Slip past to the open water.';
    }
    m.tip = 'Stay below 55 metres. The deepest ridges hang down about 40.';
  }
  m.report = {
    ...look,
    r: near,
    text: p.kind === 'supply' ? 'Supply boat' : p.kind === 'rafts' ? 'Whistles heard' : 'Last seen',
  };
  m.you.h = Math.atan2(look.x - m.you.x, m.you.z - look.z);
  return m;
}
const TIRED = 55;
export const worn = (t: Tour) => clamp((t.tired - TIRED) / 40, 0, 1);
/** What the boat and crew are like right now. */
export function fit(t: Tour): Fit {
  const f = worn(t),
    s = (id: string) => skill(t.crew.find((c) => c.id === id)!),
    pick = (id: string, l: number[]) => l[s(id)];
  return {
    hull: t.hull,
    torps: t.torps,
    decoys: t.decoys,
    ears: pick('sound', [-1, 1, 2, 3]) - f * 3,
    names: pick('sound', [10, 7, 5, 3]) * (1 + f),
    reload: pick('torpedo', [30, 22, 18, 15]) * (1 + f * 0.35),
    mend: pick('engine', [0, 1.2, 2, 2.6]) * (1 - f * 0.5),
    rattle: pick('engine', [1.1, 0.8, 0.55, 0.3]),
    turn: pick('helm', [0.92, 1.08, 1.18, 1.3]),
    hush: pick('helm', [0.5, 0, -0.8, -1.5]),
    habits: t.met || t.leg > 0 ? t.habits : null,
  };
}
const TONS: Record<string, number> = { freighter: 4000, tanker: 9000, escort: 1500, hunter: 800 };
export const tons = (t: Tour) => t.log.reduce((a, s) => a + s.tons, 0);
/** A day lying still: to sleep, or to mend. The Kestrel gains a day. */
export function rest(t: Tour, what: 'sleep' | 'mend') {
  if (t.state !== 'sea') return;
  t.day++;
  t.lead = Math.max(0, t.lead - 1);
  if (what === 'sleep') {
    t.tired = Math.max(0, t.tired - 40);
    for (const c of t.crew) c.hurt = Math.max(0, c.hurt - 1);
  } else {
    const e = skill(t.crew.find((c) => c.id === 'engine')!);
    t.hull = Math.min(100, t.hull + [18, 25, 32, 40][e]);
    t.tired = Math.min(100, t.tired + 5);
  }
}
/** Takes the finished mission into the patrol. Call once. */
export function settle(t: Tour, p: Place, w: World): string[] {
  const won = !!w.result?.won,
    came = w.plan.foes.some((f) => f.rival),
    boat = w.boats.find((b) => b.rival),
    sunk = w.boats.filter((b) => b.sunk && b !== w.you),
    worth = sunk.reduce((a, b) => a + (TONS[b.kind] ?? 0), 0),
    hurt = Math.max(0, t.hull - w.you.hull),
    lines: string[] = [];
  if (w.you.sunk) {
    if (t.level === 'hard') t.state = 'lost';
    return lines;
  }
  t.hull = Math.max(5, Math.round(w.you.hull));
  t.torps = Math.min(MOST.torps, w.left);
  t.decoys = Math.min(MOST.decoys, w.decoysLeft);
  t.tired = clamp(Math.round(t.tired + 9 + Math.min(12, w.t / 60) + Math.min(12, hurt * 0.4) + Math.min(6, w.fixes)), 0, 100);
  t.day++;
  const grow = (id: string, n: number) => {
    const c = t.crew.find((q) => q.id === id)!;
    if (c.hurt || n <= 0) return;
    const was = level(c);
    c.xp = Math.round((c.xp + n) * 10) / 10;
    if (level(c) > was)
      lines.push(`${CREW[c.id].name} got better: ${CREW[c.id].skill[level(c) - 1].replace(/^\w/, (q) => q.toLowerCase())}`);
  };
  for (const c of t.crew) if (c.hurt && --c.hurt === 0) lines.push(`${CREW[c.id].name} is back at work.`);
  grow('sound', Math.min(2, w.events.filter((e) => e.kind === 'classed' || e.kind === 'rival').length * 0.6));
  grow('torpedo', w.hits * 1.2);
  grow('engine', hurt > 8 ? 2 : t.hull < 80 ? 1.2 : 0.5);
  grow('helm', won && !w.fixes ? 2 : won ? 0.8 : 0);
  // A hard knock can hurt someone. Nobody is lost
  const r = rng(t.seed * 11 + t.leg * 5 + Math.round(w.you.hull));
  r();
  if (hurt > 34 && r() < 0.7) {
    const c = t.crew[Math.floor(r() * t.crew.length)];
    if (!c.hurt) {
      c.hurt = 2;
      lines.push(`${CREW[c.id].name} was hurt and needs two stops to mend.`);
    }
  }
  if (won && p.kind === 'supply') {
    t.torps = Math.min(MOST.torps, t.torps + 4);
    t.decoys = Math.min(MOST.decoys, t.decoys + 2);
    t.hull = Math.min(100, t.hull + 20);
    lines.push('Four torpedoes, two decoys and new plates came aboard.');
  }
  if (won && p.kind === 'rafts') {
    t.tired = Math.max(0, t.tired - 25);
    lines.push('Everybody stands a little taller today.');
  }
  t.habits = learn(t.habits, w.watch.habits);
  if (came) {
    t.met++;
    if (boat && (boat.retired || boat.sunk)) {
      t.burned = true;
      t.lead = 3;
    } else t.lead = w.fixes ? 1 : 2;
    lines.push(boat?.retired ? 'The Kestrel limped away, burning. It will be back.' : 'The Kestrel lost you. For now.');
  } else if (w.fixes > 1) {
    t.lead--;
    lines.push('They saw too much of you. The Kestrel gains a day.');
  }
  if (won && (p.kind === 'strait' || p.kind === 'duel')) {
    t.lead++;
    lines.push('The Kestrel loses a day.');
  }
  t.lead = clamp(t.lead, 0, 4);
  t.log.push({
    kind: p.kind,
    water: p.water,
    x: p.x,
    y: p.y,
    won,
    tons: worth,
    sunk: sunk.length,
    hurt: Math.round(hurt),
    rival: came,
  });
  t.leg++;
  if (p.kind === 'gate') {
    // The door stays shut until you are through it
    if (won) {
      t.state = 'home';
      t.sank = !!boat?.sunk;
    } else {
      t.leg--;
      t.log.pop();
      t.met--;
    }
  }
  return lines;
}
/** How the patrol is remembered. */
export function rank(t: Tour): string {
  const n = tons(t);
  return t.sank && n >= 15000
    ? 'They will tell this one in the harbour for years.'
    : n >= 25000
      ? 'The best patrol of the winter.'
      : n >= 12000
        ? 'A fine patrol.'
        : t.log.every((s) => !s.sunk)
          ? 'You sank nobody, and brought everyone home. Some say that is the best kind.'
          : 'A hard patrol, and everyone came home.';
}
/** Checks a patrol read from the browser. Anything odd means starting afresh. */
export function checkTour(o: unknown): Tour | null {
  const t = o as Tour,
    n = (v: unknown, a: number, b: number) => typeof v === 'number' && Number.isFinite(v) && v >= a && v <= b;
  if (!t || typeof t !== 'object' || t.v !== 1 || !(t.level in LEVELS)) return null;
  if (!n(t.seed, 1, 1e6) || !n(t.leg, 0, LEGS) || !Number.isInteger(t.leg) || !n(t.day, 1, 999) || !n(t.hull, 1, 100))
    return null;
  if (
    !n(t.torps, 0, 20) ||
    !n(t.decoys, 0, 20) ||
    !n(t.tired, 0, 100) ||
    !n(t.lead, -9, 9) ||
    !n(t.met, 0, 99) ||
    !n(t.tries, 0, 9999)
  )
    return null;
  if (!['sea', 'home', 'lost'].includes(t.state) || typeof t.burned !== 'boolean' || typeof t.sank !== 'boolean') return null;
  if (!t.habits || Object.keys(noHabits()).some((k) => !n((t.habits as unknown as Record<string, unknown>)[k], 0, 999)))
    return null;
  if (
    !Array.isArray(t.crew) ||
    t.crew.length !== IDS.length ||
    t.crew.some((c, i) => !c || c.id !== IDS[i] || !n(c.xp, 0, 999) || !n(c.hurt, 0, 9))
  )
    return null;
  if (
    !Array.isArray(t.log) ||
    t.log.length > LEGS ||
    t.log.some(
      (s) =>
        !s ||
        !(s.kind in KINDS) ||
        !(s.water in WATERS) ||
        !n(s.x, 0, 1) ||
        !n(s.y, 0, 1) ||
        !n(s.tons, 0, 1e6) ||
        !n(s.sunk, 0, 99),
    )
  )
    return null;
  return t;
}
