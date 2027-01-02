// Checks the long patrol without drawing anything: node tests/tours.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Captain, type Player } from '../src/sim/captains.ts';
import { CREW, IDS, ravn, talk } from '../src/sim/crew.ts';
import { missionById } from '../src/sim/missions.ts';
import { learn, noHabits, tricks } from '../src/sim/rival.ts';
import { Sea } from '../src/sim/sea.ts';
import {
  KINDS,
  LEGS,
  WATERS,
  checkTour,
  fit,
  leg,
  meets,
  newTour,
  places,
  rest,
  settle,
  type Place,
  type Tour,
} from '../src/sim/tour.ts';
import { PLAIN, type LevelId } from '../src/sim/types.ts';
import { World } from '../src/sim/world.ts';
import { sail } from '../tools/run-tours.ts';

const check = (name: string, f: () => void) => {
    const t = performance.now();
    f();
    console.log(`ok  ${name} (${Math.round(performance.now() - t)} ms)`);
  },
  /** A patrol as it would stand at a later stop. */
  at = (seed: number, L: number, lv: LevelId = 'easy'): Tour => ({
    ...newTour(seed, lv),
    leg: L,
    tired: 30,
    hull: 85,
    lead: 1,
    met: L > 2 ? 1 : 0,
  }),
  play = (t: Tour, p: Place, who: Player, seed: number) => {
    const w = new World(leg(t, p), t.level, seed, fit(t)),
      c = new Captain(w, who, seed);
    while (!w.result && w.t < 1800) {
      w.step();
      c.tick();
    }
    return w;
  };
check('the same patrol always offers the same places and the same missions', () => {
  for (let s = 1; s < 60; s++)
    for (let L = 0; L < LEGS; L++) {
      const t = at(s, L);
      assert.deepEqual(places(t), places(structuredClone(t)));
      for (const p of places(t)) assert.deepEqual(leg(t, p), leg(structuredClone(t), p));
    }
});
check('there is always a target and always another way', () => {
  for (let s = 1; s < 400; s++)
    for (let L = 0; L < LEGS - 1; L++) {
      const k = places(at(s, L)).map((p) => p.kind);
      assert.ok(k.length >= 2 && new Set(k).size === k.length, String(k));
      assert.ok(
        k.some((q) => ['traders', 'convoy', 'prize', 'duel'].includes(q)) &&
          k.some((q) => ['rafts', 'strait', 'supply'].includes(q)),
      );
      const low = places({ ...at(s, L), torps: 2 }).map((p) => p.kind);
      if (L) assert.ok(low.includes('supply'), 'short of torpedoes, the supply boat is always offered');
    }
});
check('a beginner can win every kind of stop in every kind of water on Easy', () => {
  const found = new Map<string, [Tour, Place][]>();
  for (let s = 1; s < 400; s++)
    for (let L = 0; L < LEGS; L++)
      for (const p of places(at(s, L))) {
        const k = `${p.kind} in ${p.water}`,
          l = found.get(k) ?? [];
        if (l.length < 5) found.set(k, [...l, [at(s, L), p]]);
      }
  assert.deepEqual(new Set([...found.keys()].map((k) => k.split(' ')[0])).size, Object.keys(KINDS).length);
  assert.deepEqual(new Set([...found.keys()].map((k) => k.split(' ')[2])).size, Object.keys(WATERS).length);
  const bad: string[] = [];
  for (const [k, l] of found) {
    let won = 0,
      n = 0;
    for (const [t, p] of l) {
      // The sloppy captain aims badly, goes too fast and reacts late
      if (won >= 2) break;
      n++;
      if (play(t, p, 'sloppy', t.seed).result?.won || play(t, p, 'sloppy', t.seed + 50).result?.won) won++;
    }
    if (won < 2) bad.push(`${k}: ${won} of ${n}`);
  }
  assert.deepEqual(bad, []);
});
check('a beginner and a careful player both bring whole patrols home on Easy, and a careful one on Standard', () => {
  for (const [lv, who, need] of [
    ['easy', 'sloppy', 3],
    ['easy', 'careful', 3],
    ['standard', 'careful', 2],
  ] as const) {
    const n = [11, 12, 13].filter((s) => sail(s, lv, who).t.state === 'home').length;
    assert.ok(n >= need, `${lv} ${who}: ${n} of 3`);
  }
});
check('Hard can be sailed all the way home without losing the boat once', () => {
  assert.ok([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].some((s) => sail(s, 'hard', 'careful').t.state === 'home'));
});
check('damage, torpedoes and tiredness carry over, and change the boat', () => {
  const t = newTour(5, 'standard'),
    p = places(t)[0],
    w = new World(leg(t, p), 'standard', 2, fit(t));
  w.you.hull = 47;
  (w as any).end(true, 'Done.');
  settle(t, p, w);
  assert.equal(t.hull, 47);
  assert.equal(t.leg, 1);
  const next = new World(leg(t, places(t)[0]), 'standard', 2, fit(t));
  assert.equal(next.you.hull, 47);
  assert.equal(next.left, t.torps);
  const tired = fit({ ...t, tired: 95 }),
    fresh = fit({ ...t, tired: 5 });
  assert.ok(tired.ears < fresh.ears && tired.reload > fresh.reload);
  const before = t.lead;
  rest(t, 'mend');
  assert.ok(t.hull > 47 && t.lead < before);
});
check('the Kestrel is exactly where the chart says, and nobody can shoot at people in need', () => {
  for (let s = 1; s < 60; s++)
    for (let L = 0; L < LEGS; L++)
      for (const t of [at(s, L), { ...at(s, L), lead: 0, met: 1 }])
        for (const p of places(t))
          assert.equal(
            leg(t, p).foes.some((f) => f.rival),
            meets(t, p),
            `${p.kind} in ${p.water}`,
          );
  const w = new World(missionById('rescue'), 'easy', 1),
    c = { ...(w as any).meet(w.boats.find((b) => b.kind === 'raft')!), known: true };
  w.contacts.set(c.id, c);
  assert.equal(w.fire(c.id), false);
});
check('a lost boat changes nothing, except on Hard', () => {
  for (const lv of ['easy', 'hard'] as const) {
    const t = newTour(5, lv),
      old = structuredClone(t),
      w = new World(leg(t, places(t)[0]), lv, 2, fit(t));
    w.you.sunk = 1;
    settle(t, places(t)[0], w);
    assert.deepEqual(t, lv === 'hard' ? { ...old, state: 'lost' } : old);
  }
});
check('nobody can get stuck: with no torpedoes and a broken hull there is still a way home', () => {
  const t = { ...at(4, LEGS - 1), torps: 0, decoys: 0, hull: 5, tired: 100, lead: 0 };
  for (let i = 0; i < 8; i++) rest(t, i % 2 ? 'sleep' : 'mend');
  assert.ok(t.hull > 60 && t.tired < 60 && t.lead === 0);
  assert.ok([1, 2, 3, 4, 5, 6].some((s) => play(t, places(t)[0], 'careful', s).result?.won));
});
check('the Kestrel learns only what enemy crews could tell', () => {
  const s = readFileSync(new URL('../src/sim/rival.ts', import.meta.url), 'utf8').replace(
    /\/\/.*|\/\*[\s\S]*?\*\/|'[^']*'|`[^`]*`/g,
    '',
  );
  assert.ok(!/\bWorld\b|\bboats\b|\byou\b|import/.test(s), 'rival.ts must not reach into the world');
  // Nobody near, so nothing is learned whatever you do
  const t = newTour(3, 'standard'),
    w = new World({ ...leg(t, places(t)[0]), foes: [] }, 'standard', 1, fit(t));
  w.setDepth(110);
  for (let i = 0; i < 3000; i++) w.step();
  w.dropDecoy();
  assert.deepEqual(w.watch.habits, noHabits());
});
check('a habit is noticed after twice, and forgotten when you change', () => {
  const left = { ...noHabits(), left: 1 };
  assert.deepEqual(tricks(left), []);
  let h = learn(learn(noHabits(), left), { ...left, left: 2 });
  assert.equal(tricks(h)[0]?.id, 'turn');
  assert.equal(tricks(h)[0]?.way, -1);
  for (let i = 0; i < 3; i++) h = learn(h, { ...noHabits(), right: 1 });
  assert.ok(!tricks(h).some((q) => q.way === -1));
});
check('layers, slopes, echoes and squalls change how far sound goes', () => {
  const base = leg(at(1, 0), places(at(1, 0))[0]).sea,
    sea = (o: object) => new Sea({ ...base, layer: 0, tilt: undefined, echo: undefined, squall: undefined, ...o } as any);
  const slope = sea({ layer: 80, tilt: 34 }),
    d = [-1500, -500, 500, 1500].flatMap((x) => [-1500, 0, 1500].map((z) => slope.layerAt(x, z)));
  assert.ok(Math.max(...d) - Math.min(...d) > 25, 'the line leans');
  assert.ok(sea({ echo: [72, 104] }).echoes(90) && !sea({ echo: [72, 104] }).echoes(40));
  const rain = sea({ squall: { every: 100, long: 40, add: 9, first: 20 } });
  assert.equal(rain.squall(5), 0);
  assert.ok(rain.squall(40) > 0.9);
  assert.ok(rain.squall(90) < 0.05);
});
check('old missions are untouched by the patrol rules', () => {
  const a = new World(missionById('convoy'), 'standard', 3),
    b = new World(missionById('convoy'), 'standard', 3, PLAIN);
  for (const w of [a, b]) for (let i = 0; i < 3000; i++) w.step();
  assert.deepEqual([a.you.x, a.you.z, a.events.length], [b.you.x, b.you.z, b.events.length]);
  assert.ok(!a.boats.some((q) => q.rival));
});
check('the crew always has something to say, in short lines', () => {
  const seen = new Set<string>();
  for (let s = 1; s < 120; s++)
    for (let L = 0; L < LEGS; L++) {
      const t = { ...at(s, L), tired: (s * 37) % 100, hull: 20 + ((s * 13) % 80), torps: s % 9, lead: s % 4 },
        l = talk({ ...t, last: null, met: t.met });
      assert.ok(l.length >= 1 && l.length <= 3);
      for (const q of l) {
        assert.ok(q.text && q.text.length < 130, q.text);
        seen.add(q.text);
      }
    }
  assert.ok(seen.size >= 16, `${seen.size} lines`);
  for (const id of IDS) assert.equal(CREW[id].skill.length, 3);
  for (let m = 0; m < 4; m++) assert.ok(ravn(m, m === 3, [], false).length > 5);
});
const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
  matchMedia: () => ({ matches: false }),
});
const { load } = await import('../src/ui/save.ts');
check('saves from before the patrol keep their wins, a patrol comes back whole, and a broken one is dropped', () => {
  const put = (o: object) => store.set('submarine-hunt:save', JSON.stringify(o));
  put({ v: 1, won: { convoy: { easy: 5 } }, level: 'hard', patrols: 4 });
  let v = load();
  assert.equal(v.tour, null);
  assert.equal(v.won.convoy.easy, 5);
  assert.equal(v.patrols, 4);
  const t = sail(2, 'easy', 'sloppy').t;
  put({ won: { convoy: { easy: 5 } }, tour: t, homes: 2, best: 30000 });
  v = load();
  assert.deepEqual(v.tour, t);
  assert.equal(v.homes, 2);
  for (const o of [
    {},
    7,
    [],
    { ...t, hull: 'x' },
    { ...t, crew: [] },
    { ...t, log: [null] },
    { ...t, leg: 99 },
    { ...t, level: 'no' },
    { ...t, habits: {} },
  ]) {
    put({ won: { convoy: { easy: 5 } }, tour: o, homes: 'x' });
    v = load();
    assert.equal(v.tour, null);
    assert.equal(v.won.convoy.easy, 5);
    assert.equal(v.homes, 0);
  }
  assert.equal(checkTour(null), null);
});
