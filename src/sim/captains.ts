// Scripted captains that prove the missions. They give the same orders a player can,
// and use only what a player is shown: contacts, clouds of guesses and messages.
import { bearing, clamp, rng, wrap, type Rng } from './math.ts';
import type { Contact, Kind } from './types.ts';
import { SCOPE, type World } from './world.ts';

export type Style = 'careful' | 'sloppy' | 'reckless';
/** These sail like the careful captain. The pinger pings all the time, and the picker pings at most twice, near a target. The idle one does nothing. */
export type Player = Style | 'pinger' | 'picker' | 'idle';
export class Captain {
  w: World;
  style: Style;
  private r: Rng;
  private next = 0;
  private side = 1;
  private swap = 0;
  private read = 0;
  private scared = 0;
  private dodge = 0;
  private away = 0;
  private shotAt = -99;
  private pinged = 0;
  private decoyAt = -99;
  private loud: boolean;
  private spare: number;
  private idle: boolean;
  constructor(w: World, style: Player, seed = 1) {
    this.w = w;
    this.loud = style === 'pinger' || style === 'reckless';
    this.spare = style === 'picker' ? 2 : 0;
    this.idle = style === 'idle';
    this.style = style === 'pinger' || style === 'picker' || style === 'idle' ? 'careful' : style;
    this.r = rng(seed * 101 + 3);
    this.side = this.r() < 0.5 ? 1 : -1;
  }
  tick() {
    const w = this.w,
      y = w.you,
      S = this.style;
    if (this.idle) return;
    // Pinging goes on whatever else is happening
    if (this.loud && w.t > this.pinged) {
      this.pinged = w.t + 22;
      w.ping();
    }
    // Reading the messages
    for (; this.read < w.events.length; this.read++) {
      const e = w.events[this.read];
      if (e.kind === 'heard' || e.kind === 'fixed') this.scared = w.t + 70;
      if (e.kind === 'foelost') this.scared = 0;
      if (e.kind === 'foelaunch' && S !== 'reckless') {
        this.dodge = w.t + (S === 'careful' ? 3 : 9);
        this.away = wrap((e.b ?? 0) + (wrap(y.h - (e.b ?? 0)) > 0 ? 1.6 : -1.6));
      }
      if ((e.kind === 'splash' || e.kind === 'hurt') && S !== 'reckless' && w.t > this.dodge + 14) {
        this.dodge = w.t + (S === 'careful' ? 0.5 : 6);
        this.away = wrap(y.h + (this.r() < 0.5 ? 1.2 : -1.2));
      }
    }
    if (this.dodge && w.t >= this.dodge && w.t < this.dodge + 20) {
      if (w.t - this.decoyAt > 40) {
        w.dropDecoy();
        this.decoyAt = w.t;
        w.setDepth(y.depth > 90 ? 55 : 130);
      }
      w.steer(this.away);
      w.setGear(3);
      return;
    }
    if (w.t < this.next) return;
    this.next = w.t + { careful: 2, sloppy: 7 + this.r() * 6, reckless: 3 }[S];
    const i = w.done.findIndex((d) => !d),
      g = w.plan.goals[i];
    if (!g) return;
    const off = (a: number) => (S === 'careful' ? 0 : (this.r() - 0.5) * a),
      layer = w.sea.layerAt(y.x, y.z),
      hide = layer ? layer + (S === 'careful' ? 35 : 12) : S === 'careful' ? 110 : 60,
      war = [...w.contacts.values()].filter((c) => (c.kind === 'escort' || c.kind === 'hunter') && w.t - c.last < 60),
      near = war.map((c) => Math.hypot(c.belief.mx - y.x, c.belief.mz - y.z)).sort((a, b) => a - b)[0] ?? 9e9,
      quiet =
        S === 'careful'
          ? near < 2400 || this.scared > w.t
            ? 1
            : 2
          : S === 'sloppy'
            ? this.scared > w.t && this.r() < 0.5
              ? 1
              : 2
            : 3,
      go = (x: number, z: number, wobble = 0.7) => {
        w.steer(this.round(bearing(y.x, y.z, x, z) + off(wobble)));
      };
    // Under the ice, or among mines, keep below them
    const low = w.plan.mines ? 72 : w.plan.sea.ice ? 68 : 0;
    if (g.kind === 'reach' || g.kind === 'home') {
      w.setDepth(S === 'reckless' ? 40 : hide);
      w.setGear(quiet);
      go(g.x, g.z, 0.5);
      return;
    }
    if (S === 'careful' && g.kind === 'rescue' && this.scared > w.t && near < 1300) {
      const c = war.sort((a, b) => dist(a, y) - dist(b, y))[0];
      w.scope = false;
      w.setDepth(hide);
      w.setGear(1);
      w.steer(bearing(c.belief.mx, c.belief.mz, y.x, y.z));
      return;
    }
    if (g.kind === 'rescue') {
      const c = [...w.contacts.values()].filter((c) => c.kind === 'raft').sort((a, b) => dist(a, y) - dist(b, y))[0];
      if (!c) {
        const R = w.plan.report!;
        w.setDepth(this.scared > w.t ? hide : layer - 15);
        w.setGear(quiet);
        go(R.x + Math.sin(w.t / 140) * 1300, R.z + Math.cos(w.t / 140) * 1100);
        return;
      }
      const d = dist(c, y);
      if (d < 700) w.setDepth(SCOPE - 1);
      else w.setDepth(this.scared > w.t ? hide : layer - 15);
      if (d < 260 && c.belief.spread > 40 && w.canScope) {
        w.scope = true;
        w.mark(c.id);
      } else w.scope = false;
      if (d < 55 && c.belief.spread < 60) w.setGear(0);
      else {
        w.setGear(d < 300 ? 1 : quiet);
        go(c.belief.mx, c.belief.mz, d < 300 ? 0.2 : 0.6);
      }
      return;
    }
    if (g.kind === 'slip') {
      const c = war.sort((a, b) => dist(a, y) - dist(b, y))[0];
      w.setDepth(Math.max(low, hide));
      w.setGear(S === 'reckless' ? 3 : S === 'sloppy' ? 2 : near < 1500 ? 1 : 2);
      if (c) w.steer(this.round(bearing(c.belief.mx, c.belief.mz, y.x, y.z) + off(0.6)));
      return;
    }
    // Sinking something
    const kinds = new Set<Kind>(w.plan.foes.filter((f) => f.target).map((f) => f.kind)),
      pool = [...w.contacts.values()].filter((c) => kinds.has(c.kind) && w.boats.some((b) => b.id === c.id && b.target)),
      c = pool.sort((a, b) => score(a, w) - score(b, w))[0];
    if (!c) {
      const R = w.plan.report!;
      w.setDepth(low || (S === 'reckless' ? 40 : layer ? layer - 18 : 50));
      w.setGear(S === 'careful' ? (Math.hypot(R.x - y.x, R.z - y.z) > 1500 ? 2 : 1) : quiet);
      if (Math.hypot(R.x - y.x, R.z - y.z) > R.r * 0.6) go(R.x, R.z);
      else go(R.x + Math.sin(w.t / 100) * 1500, R.z + Math.cos(w.t / 100) * 1500);
      return;
    }
    const a = w.aim(c),
      big = c.kind === 'tanker' || c.kind === 'flagship',
      shots = c.kind === 'flagship' ? 3 : big ? 2 : 1,
      out = w.torps.filter((k) => k.mine && k.target === c.id).length,
      want = { careful: 0.8, sloppy: 0.45, reckless: 0.25 }[S] * (c.kind === 'hunter' ? 0.62 : 1),
      range = { careful: 1700, sloppy: 2600, reckless: 3600 }[S];
    if (this.spare && a.odds < want && a.far < 1900 && w.ready() && w.t > this.pinged + 90 && w.ping()) {
      this.spare--;
      this.pinged = w.t;
    }
    if (
      a.odds >= want &&
      a.far < range &&
      a.far > 280 &&
      out < shots &&
      w.ready() &&
      w.t - this.shotAt > (out ? 3 : S === 'reckless' ? 6 : 4)
    ) {
      w.fire(c.id);
      this.shotAt = w.t;
    }
    if (w.t > this.swap) {
      this.side = -this.side;
      this.swap = w.t + 80 + this.r() * 40;
    }
    const dir = bearing(y.x, y.z, a.x, a.z),
      loose = a.odds < want,
      turn = a.far > range ? (loose ? 0.5 : 0.1) : a.far < 700 ? 1.8 : loose ? 1.25 : 0.7;
    const calm = this.scared < w.t;
    w.setDepth(Math.max(low && y.z > -200 ? low : 0, S === 'reckless' ? 30 : calm ? (layer ? layer - 15 : 55) : hide));
    w.setGear(
      out && S === 'careful'
        ? 1
        : S === 'careful' && a.far < 1500 && near < 1500
          ? 1
          : S === 'careful'
            ? a.far > 1400
              ? 2
              : 1
            : quiet,
    );
    w.steer(this.round(dir + this.side * turn + off(0.8)));
    if (S !== 'reckless' && w.plan.mines && !this.pinged && y.z < 1150) {
      this.pinged = 1;
      w.ping();
    }
  }
  /** Bends a course away from mines already on the chart. */
  private round(h: number) {
    const w = this.w,
      y = w.you;
    if (!w.mines.length || this.style === 'reckless') return h;
    let best = h,
      least = 1e9;
    for (const a of [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6]) {
      const s = Math.sin(h + a),
        c = -Math.cos(h + a);
      let n = Math.abs(a);
      for (const m of w.mines) {
        if (!m.seen || m.gone || m.depth + 22 < y.depth) continue;
        const dx = m.x - y.x,
          dz = m.z - y.z,
          k = clamp(dx * s + dz * c, 0, 260),
          d = Math.hypot(dx - s * k, dz - c * k);
        if (d < 42) n += (42 - d) * 0.1 * (1.4 - k / 260);
      }
      if (n < least) {
        least = n;
        best = h + a;
      }
    }
    return best;
  }
}
const dist = (c: Contact, y: { x: number; z: number }) => Math.hypot(c.belief.mx - y.x, c.belief.mz - y.z);
const score = (c: Contact, w: World) => dist(c, w.you) + clamp(c.belief.spread, 0, 1500) * 0.4 + (c.known ? 0 : 300);
