// Checks the rules without drawing anything: node tests/sim.ts
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Captain, type Player, type Style } from '../src/sim/captains.ts';
import { MISSIONS, missionById, patrol } from '../src/sim/missions.ts';
import type { LevelId } from '../src/sim/types.ts';
import { LONG, Skip, unsafe } from '../src/sim/skip.ts';
import { World } from '../src/sim/world.ts';
import { skipping } from '../tools/skipping.ts';

const play = (id: string, level: LevelId, style: Player, seed: number) => {
  const w = new World(missionById(id), level, seed),
    c = new Captain(w, style, seed);
  while (!w.result && w.t < 2700) {
    c.tick();
    w.step();
  }
  return w;
};
const check = (name: string, f: () => void) => {
  const t = performance.now();
  f();
  console.log(`ok  ${name} (${Math.round(performance.now() - t)} ms)`);
};
check('the same orders give the same mission', () => {
  const a = play('convoy', 'standard', 'sloppy', 4),
    b = play('convoy', 'standard', 'sloppy', 4);
  assert.equal(a.t, b.t);
  assert.deepEqual(
    a.events.map((e) => e.text),
    b.events.map((e) => e.text),
  );
});
check('enemy minds are never given your position', () => {
  const s = readFileSync(new URL('../src/sim/mind.ts', import.meta.url), 'utf8').replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/\byou\b|\bWorld\b|\bboats\b/.test(s), 'mind.ts must not reach into the world');
});
check('a silent boat far away is never found', () => {
  for (let s = 1; s <= 4; s++) {
    const w = new World(missionById('convoy'), 'hard', s);
    w.you.x = -3500;
    w.you.z = 3600;
    w.setGear(0);
    w.setDepth(120);
    w.you.v = 0;
    for (let i = 0; i < 6000; i++) w.step();
    assert.equal(w.firstHeard, -1);
  }
});
check('they search where they last knew you were, not where you are', () => {
  let fair = 0;
  for (let s = 1; s <= 5; s++) {
    const w = new World(missionById('convoy'), 'standard', s);
    for (let i = 0; i < 600; i++) w.step();
    const e = w.boats.find((b) => b.kind === 'escort')!;
    w.you.x = e.x + 900;
    w.you.z = e.z + 600;
    w.ping();
    const old = { x: w.you.x, z: w.you.z };
    assert.ok(w.fleet.belief, 'a ping should give you away');
    // Lift the boat out of the way, silent. If they cheated, their guess would follow it
    w.you.x -= 4200;
    w.you.z += 3200;
    w.you.v = 0;
    w.setGear(0);
    w.setDepth(140);
    for (let i = 0; i < 900; i++) w.step();
    const b = w.fleet.belief;
    if (!b || Math.hypot(b.mx - old.x, b.mz - old.z) < Math.hypot(b.mx - w.you.x, b.mz - w.you.z)) fair++;
  }
  assert.equal(fair, 5);
});
check('a careless captain can win the first missions on Easy', () => {
  for (const id of ['first-shot', 'cold-water', 'convoy']) {
    let n = 0;
    for (let s = 1; s <= 4; s++) if (play(id, 'easy', 'sloppy', s).result?.won) n++;
    assert.ok(n >= 3, `${id}: ${n} of 4`);
  }
});
check('every mission can be won on every level', () => {
  for (const m of MISSIONS)
    for (const l of ['easy', 'standard', 'hard'] as LevelId[]) {
      let won = false;
      for (let s = 1; s <= 9 && !won; s++)
        for (const c of ['careful', 'sloppy'] as Style[]) won ||= !!play(m.id, l, c, s).result?.won;
      assert.ok(won, `${m.id} on ${l}`);
    }
});
check('pinging all the time loses, and one or two good pings do not', () => {
  const wins = (id: string, c: Player) => [1, 2, 3, 4].filter((s) => play(id, 'standard', c, s).result?.won).length;
  let all = 0,
    few = 0;
  for (const id of ['convoy', 'rescue', 'iron-regent']) {
    all += wins(id, 'pinger');
    few += wins(id, 'picker');
  }
  assert.ok(all <= 3, `always pinging won ${all} of 12`);
  assert.ok(few >= 8, `pinging twice won ${few} of 12`);
});
check('a captain who does nothing never wins', () => {
  for (const m of MISSIONS)
    for (const l of ['easy', 'standard', 'hard'] as LevelId[])
      assert.ok(!play(m.id, l, 'idle', 1).result?.won, `${m.id} on ${l}`);
});
check('a skip lasts two minutes at most, stops for danger, and is refused under attack', () => {
  const w = new World(missionById('convoy'), 'easy', 1),
    s = new Skip(w, 0, new Map());
  let why = '';
  while (!why) {
    w.step();
    why = s.check(w);
  }
  assert.ok(w.t <= LONG + 0.2, `ran ${w.t} s`);
  const t = new Skip(w, 0, new Map());
  w.say('splash', 'Splash, north. Depth charge sinking.');
  assert.match(t.check(w), /Splash/);
  assert.equal(unsafe(w), '');
  w.charges.push({ x: w.you.x + 50, z: w.you.z, depth: 10, set: 40 });
  assert.match(unsafe(w), /depth charges/);
});
check('on Standard and Hard a skip never tells you that you were heard', () => {
  for (const l of ['easy', 'standard', 'hard'] as LevelId[]) {
    const w = new World(missionById('convoy'), l, 1),
      s = new Skip(w, 0, new Map());
    w.say('heard', 'A warship heard your propeller.');
    assert.equal(!!s.check(w), l === 'easy');
  }
});
check('skipping whenever it is allowed still wins every mission on Easy', () => {
  for (const m of MISSIONS) {
    const n = [1, 2, 3, 4].filter((s) => skipping(m, 'easy', 'careful', s).w.result?.won).length;
    assert.ok(n >= 3, `${m.id}: ${n} of 4`);
  }
});
check('patrol numbers always give the same patrol', () => {
  for (let i = 1; i < 40; i++) assert.deepEqual(patrol(i), patrol(i));
});
check('the periscope can come up after slowing from full to half', () => {
  const w = new World(missionById('first-shot'), 'easy', 1);
  w.setDepth(13);
  w.setGear(3);
  for (let i = 0; i < 900; i++) w.step();
  assert.ok(w.you.depth <= 15 && w.you.v > 12, 'shallow and at full speed');
  assert.ok(!w.canScope, 'too fast at full');
  w.setGear(2);
  for (let i = 0; i < 600 && !w.canScope; i++) w.step();
  assert.ok(w.canScope, `still at ${w.you.v}`);
});
check('nothing after a win takes a mark away', () => {
  for (const won of [true, false]) {
    const w = new World(missionById('convoy'), 'hard', 1) as any,
      e = w.boats.find((b: any) => b.kind === 'escort');
    w.end(won, 'Over.');
    w.told(w.minds[0], 'fixed', e, 'found you', 500);
    w.hurt(20, 'A depth charge went off close by.');
    w.you.depth = 260;
    w.pilot(1);
    assert.deepEqual(w.seals(), [won, won, won]);
    assert.equal(w.fixes, won ? 0 : 1);
    assert.ok(won ? w.you.hull === 100 : w.you.hull < 80, `hull ${w.you.hull}`);
  }
});
const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
  matchMedia: () => ({ matches: false }),
});
const { load } = await import('../src/ui/save.ts');
check('damaged saves still load', () => {
  for (const s of [
    '',
    '{',
    'null',
    '[]',
    '7',
    '{"won":7,"volume":"x","level":"no"}',
    '{"won":{"first-shot":null,"convoy":{"easy":99}},"volume":9}',
  ]) {
    store.set('submarine-hunt:save', s);
    const v = load();
    assert.equal(v.level, 'easy');
    assert.equal(v.volume, 0.7);
  }
  store.set('submarine-hunt:save', '{"won":{"convoy":{"easy":5}},"level":"hard","muted":true}');
  const v = load();
  assert.equal(v.won.convoy.easy, 5);
  assert.equal(v.level, 'hard');
  assert.ok(v.muted);
});
