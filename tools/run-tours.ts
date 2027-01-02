// Scripted captains sail whole patrols. Usage: node tools/run-tours.ts [patrols] [easy,standard,hard] [careful,sloppy,reckless]; LOG=1 prints every stop
import { Captain, type Player } from '../src/sim/captains.ts';
import { rng } from '../src/sim/math.ts';
import { tricks } from '../src/sim/rival.ts';
import { LEGS, fit, leg, meets, newTour, places, rest, settle, tons, type Tour } from '../src/sim/tour.ts';
import type { LevelId } from '../src/sim/types.ts';
import { World } from '../src/sim/world.ts';

export interface Trip {
  t: Tour;
  tries: number;
  lost: string[];
  minutes: number;
}
/** Sails a patrol with the choices a sensible person makes. `tries` counts times the boat was lost and the stop tried again. */
export function sail(seed: number, lv: LevelId, who: Player, log = false, most = 6): Trip {
  const t = newTour(seed, lv),
    r = rng(seed + 77),
    lost: string[] = [];
  let tries = 0,
    minutes = 0,
    at = -1,
    again = 0;
  while (t.state === 'sea' && t.leg < LEGS && tries <= most) {
    if (at !== t.leg) again = 0;
    at = t.leg;
    // Rest when worn out, mend when badly damaged
    if (t.tired > 65 && t.lead > 0) rest(t, 'sleep');
    if (t.hull < 60) rest(t, 'mend');
    const l = places(t),
      p = (t.torps <= 3 && l.find((q) => q.kind === 'supply')) || l[Math.floor(r() * l.length)],
      w = new World(leg(t, p), lv, seed * 3 + t.leg + again * 50, fit(t)),
      c = new Captain(w, who, seed + again),
      met = meets(t, p.kind);
    while (!w.result && w.t < 1800) {
      w.step();
      c.tick();
    }
    minutes += w.t / 60;
    if (log)
      console.log(
        `  ${t.leg + 1} ${p.kind.padEnd(8)} ${p.water.padEnd(8)} ${met ? 'K' : ' '} ${w.result?.won ? 'won ' : 'LOST'} ${(w.t / 60).toFixed(1)}min hull ${w.you.hull.toFixed(0)} torps ${w.left} tired ${t.tired} lead ${t.lead} ${w.result?.why ?? 'ran out of time'} [${tricks(t.habits).map((q) => q.id + q.way)}] ${Object.values(w.watch.habits)}`,
      );
    if (!w.result?.won) {
      tries++;
      again++;
      lost.push(`${p.kind}/${p.water}${met ? '/K' : ''}: ${w.result?.why ?? 'ran out of time'}`);
    }
    settle(t, p, w);
    if (lv === 'hard' && w.you.sunk) break;
  }
  return { t, tries, lost, minutes };
}
if (process.argv[1]?.endsWith('run-tours.ts')) {
  const n = +(process.argv[2] ?? 6),
    from = +(process.env.FROM ?? 1);
  for (const lv of (process.argv[3] ?? 'easy,standard,hard').split(',') as LevelId[])
    for (const who of (process.argv[4] ?? 'careful,sloppy').split(',') as Player[]) {
      let home = 0,
        tries = 0,
        min = 0,
        sum = 0;
      const why = new Map<string, number>();
      for (let s = from; s < from + n; s++) {
        if (process.env.LOG) console.log(`patrol ${s} ${lv} ${who}`);
        const q = sail(s, lv, who, !!process.env.LOG);
        home += +(q.t.state === 'home');
        tries += q.tries;
        min += q.minutes;
        sum += tons(q.t);
        for (const k of q.lost) why.set(k, (why.get(k) ?? 0) + 1);
      }
      console.log(
        `${lv.padEnd(9)} ${who.padEnd(8)} home ${home}/${n}, stops lost ${(tries / n).toFixed(1)}, ${(min / n).toFixed(0)} min at sea, ${Math.round(sum / n)} tons`,
      );
      for (const [k, c] of [...why].sort((a, b) => b[1] - a[1])) console.log(`      ${c} × ${k}`);
    }
}
