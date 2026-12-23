// Scripted captains play every mission. Usage: node tools/run-missions.ts [runs] [mission,mission] [easy,standard,hard]; PATROLS=20 adds random patrols; WHO=careful,sloppy,reckless,pinger,idle picks the captains; SHORT=1 prints only wins
import { Captain, type Player } from '../src/sim/captains.ts';
import { MISSIONS, patrol } from '../src/sim/missions.ts';
import type { LevelId, Mission } from '../src/sim/types.ts';
import { World } from '../src/sim/world.ts';

export function play(m: Mission, level: LevelId, style: Player, seed: number, limit = 2400) {
  const w = new World(m, level, seed),
    c = new Captain(w, style, seed);
  while (!w.result && w.t < limit) {
    w.step();
    c.tick();
  }
  return w;
}
if (process.argv[1]?.endsWith('run-missions.ts')) {
  const runs = +(process.argv[2] ?? 12),
    only = process.argv[3]?.split(','),
    levels = (process.argv[4] ?? 'easy,standard,hard').split(',') as LevelId[],
    list = [
      ...MISSIONS.filter((m) => !only || only.includes(m.id)),
      ...Array.from({ length: +(process.env.PATROLS ?? 0) }, (_, i) => patrol(i + 1)),
    ];
  for (const m of list)
    for (const l of levels) {
      let line = `${m.id.padEnd(12)} ${l.padEnd(9)}`;
      const why = new Map<string, number>();
      for (const s of (process.env.WHO ?? 'careful,sloppy,reckless,pinger').split(',') as Player[]) {
        let won = 0,
          t = 0,
          fix = 0,
          hull = 0,
          fired = 0;
        for (let i = 1; i <= runs; i++) {
          const w = play(m, l, s, i);
          won += +!!w.result?.won;
          t += w.t;
          fix += w.fixes;
          hull += w.you.hull;
          fired += w.fired;
          if (!w.result?.won) {
            const k = `${s}: ${w.result?.why ?? 'ran out of time'}`;
            why.set(k, (why.get(k) ?? 0) + 1);
          }
        }
        if (process.env.SHORT) line += ` | ${s} ${String(won).padStart(2)}/${runs}`;
        else
          line += ` | ${s} ${String(won).padStart(2)}/${runs} ${(t / runs / 60).toFixed(1)}min fix ${(fix / runs).toFixed(1)} hull ${(hull / runs).toFixed(0)} shots ${(fired / runs).toFixed(1)}`;
      }
      console.log(line);
      if (process.env.WHY) for (const [k, n] of [...why].sort((a, b) => b[1] - a[1])) console.log(`      ${n} × ${k}`);
    }
}
