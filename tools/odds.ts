// Is the shown chance to hit honest? Compares it with what happened to every torpedo the scripted captains fired.
import { Captain } from '../src/sim/captains.ts';
import { MISSIONS } from '../src/sim/missions.ts';
import { World } from '../src/sim/world.ts';
const bins = Array.from({ length: 10 }, () => [0, 0]),
  kinds = new Map<string, number[]>(),
  runs = +(process.argv[2] ?? 4);
for (const m of MISSIONS)
  for (const s of ['careful', 'sloppy', 'reckless'] as const)
    for (let i = 1; i <= runs; i++) {
      const w = new World(m, 'standard', i),
        c = new Captain(w, s, i),
        f = w.fire.bind(w),
        shots = new Map<number, number>();
      w.fire = (id) => {
        const o = w.aim(w.contacts.get(id)!).odds,
          ok = f(id);
        if (ok) shots.set(w.torps.at(-1)!.id, o);
        return ok;
      };
      const seen = new Map<number, { hit: number }>();
      let hits = 0;
      while (!w.result && w.t < 1800) {
        const before = w.torps.filter((k) => k.mine).map((k) => ({ id: k.id, on: w.alive(w.find(k.target)) }));
        w.step();
        c.tick();
        const now = new Set(w.torps.map((k) => k.id));
        for (const { id, on } of before)
          if (!now.has(id)) {
            const o = shots.get(id)!,
              hit = +(w.hits > hits);
            hits = w.hits;
            if (!on) continue; // its target was already sunk by another

            const b = bins[Math.min(9, Math.floor(o * 10))];
            b[0]++;
            b[1] += hit;
            const k = `${m.id} ${s}`,
              q = kinds.get(k) ?? [0, 0];
            q[0]++;
            q[1] += hit;
            kinds.set(k, q);
          }
      }
      void seen;
    }
bins.forEach(([n, h], i) => n && console.log(`shown ${i * 10}-${i * 10 + 10}%: ${n} shots, ${((h / n) * 100).toFixed(0)}% hit`));
for (const [k, [n, h]] of kinds) console.log(k.padEnd(24), `${h}/${n}`);
