// The log of one game. Usage: node tools/one.ts mission level style seed
import { Captain, type Style } from '../src/sim/captains.ts';
import { clock } from '../src/sim/math.ts';
import { missionById } from '../src/sim/missions.ts';
import type { LevelId } from '../src/sim/types.ts';
import { World } from '../src/sim/world.ts';
const [id, level, style, seed] = process.argv.slice(2),
  w = new World(missionById(id), level as LevelId, +seed),
  c = new Captain(w, style as Style, +seed);
let n = 0,
  at = 0;
while (!w.result && w.t < 2400) {
  w.step();
  c.tick();
  for (; n < w.events.length; n++)
    if (!process.env.QUIET) console.log(clock(w.events[n].t).padStart(6), w.events[n].kind.padEnd(9), w.events[n].text);
  if (w.t > at) {
    at += 60;
    const y = w.you;
    console.log(
      `  -- ${clock(w.t)} at ${y.x.toFixed(0)},${y.z.toFixed(0)} deep ${y.depth.toFixed(0)}/${w.sea.floor(y.x, y.z).toFixed(0)} v ${y.v.toFixed(1)} hull ${y.hull.toFixed(0)} heard at ${w.heardAt().toFixed(0)} goals ${w.done.map(Number)} | ` +
        [...w.contacts.values()]
          .map(
            (k) =>
              `${k.label} ${Math.hypot(k.belief.mx - y.x, k.belief.mz - y.z).toFixed(0)}±${k.belief.spread.toFixed(0)}(${Math.hypot(w.find(k.id)!.x - k.belief.mx, w.find(k.id)!.z - k.belief.mz).toFixed(0)} off)`,
          )
          .join(', ') +
        ` | red ${w.minds.map((m) => (m.belief ? `${m.belief.spread.toFixed(0)} off ${Math.hypot(m.belief.mx - y.x, m.belief.mz - y.z).toFixed(0)}` : '-'))}`,
    );
  }
}
console.log(w.result, w.seals());
