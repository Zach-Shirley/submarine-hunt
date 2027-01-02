// How long missions take, and how they end, for a captain who skips ahead whenever it is allowed
// and gives orders only when a skip stops. Usage: node tools/skipping.ts [runs] [easy,standard,hard] [mission,mission]
import { Captain, type Style } from '../src/sim/captains.ts';
import { MISSIONS } from '../src/sim/missions.ts';
import { Skip, haste, unsafe } from '../src/sim/skip.ts';
import type { LevelId, Mission } from '../src/sim/types.ts';
import { DT, World } from '../src/sim/world.ts';

/** Seconds a player is given to look and choose after each stop. */
const THINK = 4;
export function skipping(m: Mission, level: LevelId, style: Style, seed: number) {
  const w = new World(m, level, seed),
    c = new Captain(w, style, seed),
    eta = new Map<number, number>(),
    why = new Map<string, number>();
  let real = 0,
    skips = 0,
    wait = THINK,
    pinged = -99;
  const orders = () => {
    const n = w.torps.length;
    (c as unknown as { next: number }).next = 0;
    c.tick();
    for (const k of w.torps.slice(n)) if (k.mine) eta.set(k.id, w.t + w.aim(w.contacts.get(k.target)!).time);
  };
  while (!w.result && w.t < 2700) {
    if (
      wait > 0 ||
      unsafe(w) ||
      [...w.contacts.values()].some((q) => q.kind === 'raft' && Math.hypot(q.belief.mx - w.you.x, q.belief.mz - w.you.z) < 300)
    ) {
      if (Math.round(w.t * 10) % 20 === 0) orders();
      w.step();
      real += DT;
      wait -= DT;
      continue;
    }
    orders();
    const s = new Skip(
      w,
      [...w.contacts.values()].find((q) => w.boats.some((b) => b.id === q.id && b.target))?.id ?? 0,
      eta,
      pinged,
    );
    let stop = '';
    while (!stop) {
      w.step();
      real += DT / haste(w.t - s.from);
      stop = s.check(w);
    }
    pinged = s.pingAt;
    const k = stop.replace(/\d[\d.]*/g, '#').slice(0, 34);
    why.set(k, (why.get(k) ?? 0) + 1);
    skips++;
    wait = THINK;
  }
  return { w, real, skips, why };
}
if (process.argv[1]?.endsWith('skipping.ts')) {
  const runs = +(process.argv[2] ?? 8),
    levels = (process.argv[3] ?? 'easy').split(',') as LevelId[],
    only = process.argv[4]?.split(',');
  for (const m of MISSIONS.filter((m) => !only || only.includes(m.id)))
    for (const l of levels)
      for (const s of ['careful', 'sloppy'] as Style[]) {
        let won = 0,
          t = 0,
          real = 0,
          skips = 0;
        const why = new Map<string, number>();
        for (let i = 1; i <= runs; i++) {
          const q = skipping(m, l, s, i);
          won += +!!q.w.result?.won;
          t += q.w.t / runs;
          real += q.real / runs;
          skips += q.skips / runs;
          for (const [k, n] of q.why) why.set(k, (why.get(k) ?? 0) + n);
        }
        console.log(
          `${m.id.padEnd(12)} ${l.padEnd(9)} ${s.padEnd(8)} won ${won}/${runs}  at sea ${t.toFixed(0)} s, played in ${real.toFixed(0)} s, ${skips.toFixed(1)} skips`,
        );
        if (process.env.WHY)
          console.log(
            '   ',
            [...why]
              .sort((a, b) => b[1] - a[1])
              .slice(0, 7)
              .map(([k, n]) => `${n} ${k}`)
              .join(' | '),
          );
      }
}
