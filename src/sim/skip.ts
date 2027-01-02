// Skipping ahead: up to two minutes at sea pass in a few seconds, and it stops the moment
// something needs the player. Everything here is judged only by what the player can see.
import type { World } from './world.ts';

/** Seconds at sea in one skip, and how many times faster it runs. At three minutes a hunted submarine is too easily lost: 29 wins in 40 against 35. */
export const LONG = 120,
  FAST = 20;
/** A long quiet stretch runs quicker still. */
export const haste = (gone: number) => (gone > 30 ? 2 * FAST : FAST);
const NEAR = 1100;
/** Your best chance has to climb by one of these before a skip stops for it. */
const GOOD = [0.6, 0.75, 0.9];

const foes = (w: World) =>
    [...w.contacts.values()]
      .filter((c) => (c.kind === 'escort' || c.kind === 'hunter') && w.t - c.last < 90)
      .map((c) => ({ c, d: Math.hypot(c.belief.mx - w.you.x, c.belief.mz - w.you.z) })),
  chance = (w: World, id: number) => {
    const c = w.contacts.get(id);
    return c && w.ready() && c.kind !== 'raft' ? w.aim(c).odds : 0;
  },
  step = (o: number) => GOOD.filter((g) => o >= g).length,
  room = (w: World) => w.sea.floor(w.you.x, w.you.z) - Math.max(w.you.depth, Math.min(w.you.wantD, 200));

/** Why this is no time to skip, or nothing. */
export function unsafe(w: World): string {
  const y = w.you;
  if (w.torps.some((k) => !k.mine && Math.hypot(k.x - y.x, k.z - y.z) < 1800)) return 'Not now: a torpedo is coming.';
  if (w.charges.some((c) => Math.hypot(c.x - y.x, c.z - y.z) < 700)) return 'Not now: depth charges are sinking near you.';
  return '';
}

export class Skip {
  /** When it ends by itself. */ readonly end: number;
  readonly from: number;
  private target: number;
  private eta: Map<number, number>;
  pingAt: number;
  private seen: number;
  private near = new Map<number, number>();
  private grade: number;
  private best: number;
  private going: boolean;
  private low: boolean;
  private rafts = new Set<number>();
  constructor(
    w: World,
    target: number,
    eta: Map<number, number>,
    /** When a ping last stopped a skip: some warships ping all the time. */
    pingAt = -99,
  ) {
    this.pingAt = pingAt;
    this.target = target;
    this.eta = eta;
    this.from = w.t;
    this.end = w.t + LONG;
    this.seen = w.events.length;
    for (const { c, d } of foes(w)) this.near.set(c.id, d);
    this.best = chance(w, target);
    this.grade = step(this.best);
    this.going = !!w.goto;
    this.low = room(w) < 14;
    for (const c of w.contacts.values()) if (c.kind === 'raft' && this.far(w, c.belief) < 250) this.rafts.add(c.id);
  }
  private far(w: World, b: { mx: number; mz: number }) {
    return Math.hypot(b.mx - w.you.x, b.mz - w.you.z);
  }
  /** Why the skip should stop now, or nothing. */
  check(w: World): string {
    const easy = w.level.id === 'easy';
    for (; this.seen < w.events.length; this.seen++) {
      const e = w.events[this.seen];
      if (e.kind === 'heard' ? easy : e.kind === 'fixed') return e.kind === 'fixed' && !easy ? 'They have found you.' : e.text;
      if (e.kind === 'foeping' && (e.size ?? 0) > 0.75 && w.t - this.pingAt > 45) {
        this.pingAt = w.t;
        return e.text;
      }
      if (STOPS.has(e.kind)) return e.text;
      if (e.kind === 'contact' && /^New|found/.test(e.text)) return e.text;
      if (e.kind === 'info' && /patrol area|Hatch/.test(e.text)) return e.text;
      if (e.kind === 'creak' && (e.size ?? 0) > 0.2) return e.text;
    }
    if (w.result) return 'Over.';
    const no = unsafe(w);
    if (no) return no.replace('Not now: a', 'A').replace('Not now: d', 'D');
    for (const k of w.torps) {
      const at = k.mine && this.eta.get(k.id);
      if (at && at > this.from + 9 && at - w.t < 8) return 'Your torpedo is almost there.';
    }
    for (const { c, d } of foes(w)) {
      const was = this.near.get(c.id) ?? 9e9;
      if (d < NEAR && d < was * 0.6) return `${c.label} is closer now, about ${Math.max(1, Math.round(d / 100)) * 100} m away.`;
    }
    // With a torpedo already on its way to it, the next chance can wait
    const sent = w.torps.some((k) => k.mine && k.target === this.target && (this.eta.get(k.id) ?? 0) > w.t),
      o = sent ? 0 : chance(w, this.target);
    this.best = Math.max(this.best, o);
    if (step(o) > this.grade) return `Your chance to hit is up to ${Math.round(o * 100)}%.`;
    // It was worth firing at the start and is slipping away
    if (!sent && this.best >= GOOD[0] && w.ready() && o < this.best - 0.15)
      return `Your chance to hit is falling: ${Math.round(o * 100)}%.`;
    for (const c of w.contacts.values())
      if (c.kind === 'raft' && !this.rafts.has(c.id) && this.far(w, c.belief) < 250) return 'A life raft is close.';
    if (this.going && !w.goto) return 'We are at the place you marked.';
    if (!this.low && room(w) < 14) return 'The seabed is close under us.';
    const { x, z, h, depth } = w.you,
      s = Math.sin(h),
      c = -Math.cos(h);
    for (const m of w.mines) {
      if (!m.seen || m.gone || Math.abs(m.depth - depth) > 24) continue;
      const a = (m.x - x) * s + (m.z - z) * c;
      if (a > 0 && a < 150 && Math.abs((m.x - x) * c - (m.z - z) * s) < 38) return 'A mine is close ahead.';
    }
    if (w.sea.ice(x, z) >= 1 && depth < 45 && w.gear) return 'The ice hangs down close to us.';
    return w.t >= this.end ? 'Two minutes have passed.' : '';
  }
}
const STOPS = new Set(['help', 'foelaunch', 'splash', 'hurt', 'mine', 'hit', 'miss', 'sunk', 'goal', 'end', 'foelost']);
