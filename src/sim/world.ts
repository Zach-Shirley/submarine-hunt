// The whole game without pictures. Ten steps a second.
import { Belief } from './belief.ts';
import { TAU, bearing, clamp, clock, gauss, lerp, rng, wind, wrap, type Rng } from './math.ts';
import { Mind } from './mind.ts';
import { Watch, tricks, type Trick } from './rival.ts';
import { Sea } from './sea.ts';
import {
  BLAST,
  ECHO,
  LAUNCH,
  PING,
  VOICES,
  blur,
  echoOdds,
  echoReach,
  excess,
  fade,
  loud,
  mix,
  reach,
  type Voice,
} from './sound.ts';
import {
  LEVELS,
  PLAIN,
  type Boat,
  type Charge,
  type Contact,
  type Decoy,
  type Event,
  type EventKind,
  type Fit,
  type Frame,
  type Kind,
  type Level,
  type LevelId,
  type Mine,
  type Mission,
  type Torpedo,
} from './types.ts';

export const DT = 0.1;
/** Metres a second for Stop, Slow, Half and Full. */
export const SPEEDS = [0, 4, 8, 14];
export const SAFE = 200,
  SCOPE = 13,
  TORP_V = 24,
  TORP_RUN = 4300,
  HEARS = 370;
export const NAMES: Record<Kind, string> = {
  sub: 'Your boat',
  hunter: 'Submarine',
  escort: 'Warship',
  flagship: 'Battleship',
  freighter: 'Freighter',
  tanker: 'Tanker',
  trawler: 'Minelayer',
  raft: 'Life raft',
};
const PACE: Record<Kind, number> = {
  sub: 14,
  hunter: 14,
  escort: 19,
  flagship: 9,
  freighter: 6.5,
  tanker: 6,
  trawler: 7,
  raft: 0,
};
const HITS: Record<Kind, number> = { sub: 100, hunter: 1, escort: 1, flagship: 3, freighter: 1, tanker: 2, trawler: 1, raft: 1 };
const TURN: Record<Kind, number> = {
  sub: 4.2,
  hunter: 4.2,
  escort: 6.5,
  flagship: 1.6,
  freighter: 1.8,
  tanker: 1.5,
  trawler: 3,
  raft: 0,
};
const isShip = (b: Boat) => b.kind !== 'sub' && b.kind !== 'hunter' && b.kind !== 'raft';
export const deep = (b: Boat) => (b.kind === 'sub' || b.kind === 'hunter' ? b.depth : b.kind === 'raft' ? 1 : 5);

export class World {
  t = 0;
  sea: Sea;
  plan: Mission;
  level: Level;
  r: Rng;
  you: Boat;
  boats: Boat[] = [];
  contacts = new Map<number, Contact>();
  torps: Torpedo[] = [];
  charges: Charge[] = [];
  decoys: Decoy[] = [];
  mines: Mine[] = [];
  minds: Mind[] = [];
  /** The mind shared by all ships on the surface. */ fleet: Mind;
  events: Event[] = [];
  frames: Frame[] = [];
  /** Tubes: the time each is ready again. */ tubes = [0, 0, 0, 0];
  left: number;
  fired = 0;
  hits = 0;
  decoysLeft: number;
  gear = 1;
  goto: { x: number; z: number } | null = null;
  rudder = 0;
  scope = false;
  saved = 0;
  holding = 0;
  done: boolean[];
  result: { won: boolean; why: string } | null = null;
  private endAt = 0;
  /** Extra noise that dies away: a launch, a scrape. */ bump = 0;
  /** Extra background noise after explosions. */ roar = 0;
  pingAt = -99;
  pings: { x: number; z: number; t: number; mine: boolean; b: number }[] = [];
  outside = 0;
  slipped = 0;
  private pinged = 0;
  helpers = 0;
  /** When they last heard you ping. */ private heardPing = -999;
  /** Times a firm fix was made on you. */ fixes = 0;
  firstHeard = -1;
  private hear = 0;
  private snap = 0;
  private next = 1;
  private n = 0;
  fit: Fit;
  /** What enemy crews noticed about how you behave. */ watch = new Watch();
  /** What Ravn does this time. */ tricks: Trick[] = [];
  private mended = 0;
  private wet = false;
  constructor(m: Mission, level: LevelId, seed = 1, fit: Partial<Fit> = {}) {
    this.plan = m;
    this.fit = { ...PLAIN, ...fit };
    if (this.fit.habits) this.tricks = tricks(this.fit.habits);
    this.level = LEVELS[level];
    this.sea = new Sea(m.sea);
    this.r = rng(seed * 7919 + 13);
    this.done = m.goals.map(() => false);
    this.left = m.you.torps + (m.you.torps ? this.level.extra : 0);
    this.decoysLeft = m.you.decoys;
    if (this.fit.torps >= 0) this.left = this.fit.torps;
    if (this.fit.decoys >= 0) this.decoysLeft = this.fit.decoys;
    this.you = this.boat('sub', m.you.x, m.you.z, m.you.h, SPEEDS[m.you.speed]);
    this.you.depth = this.you.wantD = m.you.depth;
    this.you.foe = false;
    this.you.hull = this.fit.hull;
    this.gear = m.you.speed;
    this.fleet = new Mind(-1, this.r, this.level.notice);
    this.minds.push(this.fleet);
    for (const f of m.foes) {
      if (f.hard && level !== 'hard') continue;
      const b = this.boat(f.kind, f.x, f.z, f.h ?? 0, f.v);
      if (f.name) b.name = f.name;
      b.route = (f.route ?? []).map(([x, z]) => ({ x, z }));
      b.loop = f.loop ?? false;
      b.pace = f.v;
      if (b.route.length) b.h = b.wantH = bearing(b.x, b.z, b.route[0].x, b.route[0].z);
      b.ward = f.ward === undefined ? -1 : this.boats[f.ward + 1].id;
      b.off = f.off ?? [0, 0];
      b.pings = f.pings ?? 0;
      b.nextPing = b.pings * this.r();
      b.target = f.target ?? false;
      b.sharp = (f.sharp ?? 0) + this.level.ears;
      b.torps = f.torps ?? 0;
      b.charges = Math.round(b.charges * (f.load ?? 1));
      b.rival = f.rival ?? false;
      b.slips = f.slips ?? false;
      b.look = f.look;
      b.hull = f.hits ?? b.hull;
      if (f.kind === 'hunter') {
        b.depth = b.wantD = f.depth ?? 90;
        this.minds.push(new Mind(b.id, this.r, this.level.notice));
      }
    }
    for (const f of m.mines ?? []) {
      const r = rng(f.seed),
        put: Mine[] = [];
      for (let k = 0, i = 0; k < 4000 && i < f.n; k++) {
        const x = f.x + (r() - 0.5) * f.w,
          z = f.z + (r() - 0.5) * f.d;
        if (put.some((q) => Math.hypot(q.x - x, q.z - z) < 78)) continue;
        if ((f.gap ?? []).some(([gx, gz, gr]) => Math.hypot(gx - x, gz - z) < gr)) continue;
        put.push({ x, z, depth: 16 + r() * 34, seen: false, gone: false });
        i++;
      }
      this.mines.push(...put);
    }
    this.shot();
  }
  private boat(kind: Kind, x: number, z: number, h: number, v: number): Boat {
    const b: Boat = {
      id: this.next++,
      kind,
      name: NAMES[kind],
      foe: kind !== 'raft',
      x,
      z,
      depth: 0,
      h,
      v,
      wantH: h,
      wantV: v,
      wantD: 0,
      hull: HITS[kind],
      sunk: 0,
      gone: false,
      route: [],
      leg: 0,
      pace: v,
      loop: false,
      ward: -1,
      role: 0,
      off: [0, 0],
      pings: 0,
      nextPing: 0,
      decoys: this.level.decoys,
      charges: this.level.charges,
      torps: 0,
      sharp: 0,
      phase: '',
      until: 0,
      gx: x,
      gz: z,
      target: false,
      hunting: false,
      flee: 0,
      rival: false,
      retired: false,
      slips: false,
    };
    this.boats.push(b);
    return b;
  }
  say(kind: EventKind, text: string, more: Partial<Event> = {}) {
    this.events.push({ t: this.t, kind, text, ...more });
  }
  find(id: number) {
    return this.boats.find((b) => b.id === id);
  }
  alive(b: Boat | undefined): b is Boat {
    return !!b && !b.sunk && !b.gone;
  }
  /** Rain on the surface, or ice grinding, 0 to 1. */
  get squall() {
    return this.sea.squall(this.t);
  }
  get ambient() {
    const p = this.plan.sea,
      a = p.ambient + (p.squall ? p.squall.add * this.squall : 0);
    return this.roar > 0 ? mix(a, 20 + this.roar) : a;
  }
  /** How loud your boat is right now. */
  get noise() {
    return loud('sub', this.you.v, this.rattle + this.bump + this.fit.hush);
  }
  get rattle() {
    return this.you.hull < 60 ? (60 - this.you.hull) * 0.12 * this.fit.rattle : 0;
  }
  /** How far off a listening warship at patrol speed could notice you, if it is above the cold layer. */
  heardAt(v = this.you.v, extra = this.rattle + this.bump) {
    const y = this.you;
    return reach(
      loud('sub', v, extra + this.fit.hush + (this.sea.echoes(y.depth) ? ECHO : 0)),
      'escort',
      6,
      this.ambient,
      this.level.ears,
      this.sea.layered(y.depth, 5, y.x, y.z),
    );
  }
  // --- Orders
  setGear(g: number) {
    this.gear = clamp(Math.round(g), 0, 3);
    this.you.wantV = SPEEDS[this.gear];
  }
  setDepth(d: number) {
    this.you.wantD = clamp(d, SCOPE - 1, 240);
  }
  steer(h: number) {
    this.goto = null;
    this.you.wantH = wrap(h);
  }
  steerTo(x: number, z: number) {
    this.goto = { x, z };
  }
  ping(): boolean {
    if (this.t - this.pingAt < 8 || this.result) return false;
    this.pingAt = this.t;
    const y = this.you;
    this.pings.push({ x: y.x, z: y.z, t: this.t, mine: true, b: 0 });
    this.say('ping', 'You ping. Everyone nearby now knows where you are.', { x: y.x, z: y.z, size: 0.6 });
    for (const b of this.boats) {
      if (b === y || !this.alive(b)) continue;
      const d = Math.hypot(b.x - y.x, b.z - y.z),
        e = echoReach(this.sea, y, { x: b.x, z: b.z, depth: deep(b), h: b.h, v: b.v, small: b.kind === 'hunter' }, 4200);
      if (this.r() < echoOdds(d, e.r)) this.fixOn(b, 14 + d * 0.012);
    }
    for (const m of this.mines) {
      const d = Math.hypot(m.x - y.x, m.z - y.z);
      if (!m.seen && d < 1100 && this.r() < 1.5 - d / 1100 && !this.sea.blocked(y.x, y.depth, y.z, m.x, m.depth, m.z))
        m.seen = true;
    }
    if (this.loudNoise(y.x, y.z, y.depth, PING, 'your ping')) this.callHelp();
    return true;
  }
  ready() {
    return this.left > 0 ? this.tubes.filter((t) => t <= this.t).length : 0;
  }
  /** Where a torpedo should go to meet a contact, from what the crew believes. */
  aim(c: Contact) {
    const y = this.you,
      b = c.belief;
    let s = Math.hypot(b.mx - y.x, b.mz - y.z) / TORP_V;
    for (let i = 0; i < 4; i++) s = Math.hypot(b.mx + b.mvx * s - y.x, b.mz + b.mvz * s - y.z) / TORP_V;
    const x = b.mx + b.mvx * s,
      z = b.mz + b.mvz * s,
      far = Math.hypot(x - y.x, z - y.z),
      wake = Math.max(220, far - 620),
      h = bearing(y.x, y.z, x, z),
      ux = Math.sin(h),
      uz = -Math.cos(h);
    // Try the shot against every guess in the cloud: would the torpedo pass close enough to hear it?
    let odds = 0;
    for (let i = 0; i < b.n; i++) {
      const dx = b.x[i] - y.x,
        dz = b.z[i] - y.z,
        t = (dx * ux + dz * uz) / Math.max(4, TORP_V - (b.vx[i] * ux + b.vz[i] * uz)),
        along = TORP_V * t,
        side = Math.abs((dx + b.vx[i] * t) * uz - (dz + b.vz[i] * t) * ux);
      if (along > wake && along < TORP_RUN) odds += b.w[i] * clamp((330 - side) / 130, 0, 1);
    }
    odds *= c.kind === 'escort' || c.kind === 'hunter' ? 0.6 : 0.95; // these hear it coming and dodge
    return { x, z, far, time: s, odds };
  }
  /** People to be helped, not shot at. */
  friend(c: Contact) {
    return c.known && c.kind === 'raft';
  }
  fire(id: number): boolean {
    const c = this.contacts.get(id),
      k = this.tubes.findIndex((t) => t <= this.t);
    if (!c || k < 0 || this.left <= 0 || this.result || this.friend(c)) return false;
    const y = this.you,
      a = this.aim(c);
    this.tubes[k] = this.t + this.fit.reload;
    this.left--;
    this.fired++;
    this.launch(y, true, id, a.x, a.z, c.kind === 'hunter' ? clamp(y.depth, 30, 150) : 6, Math.max(220, a.far - 620));
    this.say('launch', `Torpedo away at ${c.label}. About ${Math.round(a.time)} seconds to run.`, { x: y.x, z: y.z, id });
    this.bump = Math.max(this.bump, LAUNCH - loud('sub', y.v));
    this.loudNoise(y.x, y.z, y.depth, LAUNCH, 'your torpedo leaving the tube', 0);
    return true;
  }
  dropDecoy(): boolean {
    if (this.decoysLeft <= 0 || this.result) return false;
    this.decoysLeft--;
    const y = this.you;
    this.decoys.push({ id: this.next++, x: y.x, z: y.z, depth: y.depth, born: this.t, mine: true });
    this.say('decoy', 'Decoy away. It makes a cloud of noisy bubbles for 45 seconds.', { x: y.x, z: y.z });
    return true;
  }
  /** Called while the periscope is held on a ship. */
  mark(id: number): boolean {
    const b = this.find(id);
    if (!b || !this.sees(b)) return false;
    this.fixOn(b, 10 + Math.hypot(b.x - this.you.x, b.z - this.you.z) * 0.02);
    return true;
  }
  get canScope() {
    const y = this.you;
    // Slowing from full, the speed closes in on 8 but never quite gets there
    return y.depth <= SCOPE + 2 && y.v <= 8.2 && this.sea.ice(y.x, y.z) < 1;
  }
  get sight() {
    return 3600 * (1 - 0.72 * (this.plan.sea.fog ?? 0)) * (0.62 + 0.38 * (this.plan.sea.moon ?? 1));
  }
  /** Whether a ship can be seen through the periscope. */
  sees(b: Boat) {
    const y = this.you;
    return (
      this.scope &&
      !b.gone &&
      b.kind !== 'hunter' &&
      b !== y &&
      Math.hypot(b.x - y.x, b.z - y.z) < this.sight * (b.kind === 'raft' ? 0.4 : 1)
    );
  }
  private fixOn(b: Boat, sd: number) {
    let c = this.contacts.get(b.id);
    const d = Math.hypot(b.x - this.you.x, b.z - this.you.z);
    if (!c) {
      c = this.meet(b);
      c.belief.fromFix(b.x + gauss(this.r) * sd, b.z + gauss(this.r) * sd, sd, b.v);
      this.say(
        'contact',
        `${b.look ? b.name : NAMES[b.kind]} found, ${wind(bearing(this.you.x, this.you.z, b.x, b.z))}, ${far(d)}.`,
        {
          id: b.id,
          b: c.b,
        },
      );
    } else {
      c.belief.fix(b.x + gauss(this.r) * sd, b.z + gauss(this.r) * sd, sd);
    }
    if (!c.known) this.name(c);
    c.firm = c.last = this.t;
    c.lost = false;
    c.b = bearing(this.you.x, this.you.z, b.x, b.z);
  }
  private meet(b: Boat): Contact {
    const same = [...this.contacts.values()].length + 1;
    const c: Contact = {
      id: b.id,
      kind: b.kind,
      label: `Sound ${same}`,
      known: false,
      belief: new Belief(this.r, PACE[b.kind] + 0.5),
      q: 0,
      trend: 0,
      b: bearing(this.you.x, this.you.z, b.x, b.z),
      sd: 0.1,
      first: this.t,
      last: this.t,
      heard: 0,
      log: [],
      firm: -999,
      lost: false,
    };
    this.contacts.set(b.id, c);
    return c;
  }
  private name(c: Contact) {
    c.known = true;
    const n = [...this.contacts.values()].filter((o) => o.known && o.kind === c.kind).length,
      many = this.boats.filter((b) => b.kind === c.kind).length > 1;
    if (this.find(c.id)?.rival) {
      c.label = 'Kestrel';
      return;
    }
    c.label = many ? `${NAMES[c.kind]} ${n}` : (this.find(c.id)?.name ?? NAMES[c.kind]);
  }
  /** A noise loud enough for everyone, at its known loudness. */
  private loudNoise(x: number, z: number, depth: number, level: number, why: string, known = level): boolean {
    let fleet = false;
    for (const m of this.minds) {
      let best = 0,
        ears = 0,
        who: Boat | null = null;
      for (const b of this.boats) {
        if (!this.listens(b, m)) continue;
        const q = excess(
          this.sea,
          { kind: b.kind as Voice, x: b.x, z: b.z, depth: deep(b), v: b.v, sharp: b.sharp, low: this.trick(b, 'low') > 0 },
          x,
          z,
          depth,
          level,
          this.ambient,
        );
        if (q > 0) ears++;
        if (q > best) {
          best = q;
          who = b;
        }
      }
      if (!who) continue;
      fleet = true;
      const sd = known ? 0.03 : blur(best),
        d = Math.hypot(x - who.x, z - who.z);
      if (known) {
        // The loudness of a ping is well known, so its distance can be judged too
        // Two ships that both heard it compare directions by radio, which places it better
        const f = d * Math.exp(gauss(this.r) * (ears > 1 ? 0.04 : 0.08)),
          b = bearing(who.x, who.z, x, z) + gauss(this.r) * sd;
        if (m.find(this.t, who.x + Math.sin(b) * f, who.z - Math.cos(b) * f, 30 + d * (ears > 1 ? 0.05 : 0.09), 60, 60))
          this.told(m, 'fixed', who, `heard ${why}`, d);
        m.firm = -999;
      } else {
        const fresh = m.hear(
          this.t,
          3,
          who.x,
          who.z,
          bearing(who.x, who.z, x, z) + gauss(this.r) * sd,
          sd,
          best + 9,
          level - fade(d),
        );
        m.alarm = 2;
        if (fresh) this.told(m, 'heard', who, `heard ${why}`, d);
      }
    }
    return fleet;
  }
  /** Every third ping the enemy ships hear, they radio for another warship, up to a limit set by the level. */
  private callHelp() {
    this.pinged++;
    this.heardPing = this.t;
    const B = this.fleet.belief ?? this.minds.find((m) => m.belief)?.belief;
    if (this.plan.teach || !B || this.pinged % 3 || this.helpers >= this.level.help) return;
    this.helpers++;
    // It sails in from the side their own ships are on. In the ice it was lying in the harbour
    const own = this.boats.filter((b) => this.alive(b) && isShip(b)),
      alone = !own.length,
      hole = this.plan.sea.ice?.holes[0],
      a = bearing(B.mx, B.mz, own[0]?.x ?? 0, own[0]?.z ?? 0) + (this.r() - 0.5) * 1.6,
      x = hole ? hole.x + (this.r() - 0.5) * hole.r : B.mx + Math.sin(a) * 3300,
      z = hole ? hole.z + (this.r() - 0.5) * hole.r : B.mz - Math.cos(a) * 3300,
      b = this.boat(hole ? 'hunter' : 'escort', x, z, bearing(x, z, B.mx, B.mz), hole ? 6 : 12);
    if (alone) this.fleet.find(this.t, B.mx, B.mz, Math.max(80, B.spread), 60, 60);
    b.sharp = this.level.ears;
    b.loop = true;
    b.pace = hole ? 5 : 7;
    b.route = [
      { x: B.mx, z: B.mz },
      { x: B.mx + 900, z: B.mz - 700 },
      { x: B.mx - 900, z: B.mz - 700 },
    ];
    if (hole) {
      // Ships cannot follow under the ice, so a submarine comes, told only what the others know
      b.depth = b.wantD = 90;
      b.torps = 7;
      const m = new Mind(b.id, this.r, this.level.notice);
      m.find(this.t, B.mx, B.mz, Math.max(80, B.spread), 60, 60);
      this.minds.push(m);
    }
    this.say(
      'help',
      `They have heard too many pings. They radioed for help, and ${hole ? 'a submarine' : 'another warship'} is coming.`,
    );
  }
  private told(m: Mind, kind: 'heard' | 'fixed', who: Boat, why: string, d: number) {
    if (this.result?.won) return;
    if (this.firstHeard < 0) this.firstHeard = this.t;
    if (kind === 'fixed') this.fixes++;
    if (this.t - m.told < 12) return;
    m.told = this.t;
    this.say(kind, `${this.the(who)} ${why}, ${far(d)} away.`, { x: who.x, z: who.z, id: who.id });
  }
  /** "The warship" or the ship's own name. */
  the(b: Boat) {
    return b.name === NAMES[b.kind] ? `A ${b.name.toLowerCase()}` : b.name;
  }
  private listens(b: Boat, m: Mind) {
    if (!this.alive(b) || !b.foe || b === this.you || b.retired) return false;
    return m.who < 0 ? isShip(b) : b.id === m.who;
  }
  /** What the Kestrel does about a habit of yours: 0 when it does nothing. Other ships never do. */
  private trick(b: Boat, id: Trick['id']) {
    return b.rival ? (this.tricks.find((q) => q.id === id)?.way ?? 0) : 0;
  }
  private weather() {
    const s = this.squall > 0.5;
    if (s === this.wet) return;
    this.wet = s;
    const ice = !!this.plan.sea.ice;
    this.say(
      'weather',
      s
        ? ice
          ? 'The ice is grinding. Nobody can hear far now.'
          : 'Heavy rain above. Nobody can hear far now.'
        : ice
          ? 'The ice is still again. Go quietly.'
          : 'The rain has passed. Go quietly.',
    );
  }
  /** The engineer patches the hull while nobody is hunting you. */
  private patch(dt: number) {
    const y = this.you;
    if (
      !this.fit.mend ||
      y.hull >= 100 ||
      this.gear > 1 ||
      this.mended > 15 ||
      this.charges.length ||
      this.fleet.belief ||
      y.sunk
    )
      return;
    const n = (this.fit.mend / 60) * dt;
    this.mended += n;
    y.hull = Math.min(100, y.hull + n);
  }
  // --- One step
  step() {
    const dt = DT;
    this.n++;
    this.t = this.n * dt;
    this.bump = Math.max(0, this.bump - dt * 7);
    this.roar = Math.max(0, this.roar - dt * 2.2);
    this.pilot(dt);
    for (const b of this.boats) if (!b.gone) this.move(b, dt);
    this.runTorpedoes(dt);
    this.runCharges(dt);
    this.runMines();
    for (const d of this.decoys) d.depth = Math.max(5, d.depth - dt * 0.4);
    this.decoys = this.decoys.filter((d) => this.t - d.born < 45);
    if ((this.hear += dt) >= 1 - 1e-6) {
      this.hear = 0;
      this.listen(1);
      for (const b of this.boats) if (this.alive(b) && b !== this.you && b.kind !== 'raft') this.think(b, 1);
      this.goals(1);
      this.weather();
      this.patch(1);
    }
    if ((this.snap += dt) >= 2 - 1e-6) {
      this.snap = 0;
      this.shot();
    }
  }
  private pilot(dt: number) {
    const y = this.you;
    if (y.sunk) return;
    if (this.rudder) {
      this.goto = null;
      y.wantH = wrap(y.h + this.rudder * 0.5);
    } else if (this.goto) {
      y.wantH = bearing(y.x, y.z, this.goto.x, this.goto.z);
      if (Math.hypot(this.goto.x - y.x, this.goto.z - y.z) < 45) this.goto = null;
    }
    y.wantV = SPEEDS[this.gear];
    if (!this.canScope) this.scope = false;
    if (y.depth > SAFE + 5 && !this.result?.won) {
      const over = y.depth - SAFE;
      y.hull -= dt * 0.03 * over * this.level.hurt;
      if (this.r() < dt * 0.25) this.say('creak', 'The hull groans. You are too deep.', { size: clamp(over / 40, 0.2, 1) });
      if (y.hull <= 0) this.sinkYou('The sea crushed the hull. Below 200 metres it takes damage every second.');
    } else if (y.depth > 140 && Math.abs(y.wantD - y.depth) > 3 && this.r() < dt * 0.1)
      this.say('creak', 'The hull creaks as the water squeezes it.', { size: 0.2 });
    const lim = this.plan.sea.size;
    if (Math.abs(y.x) > lim || Math.abs(y.z) > lim) {
      const g = this.done.findIndex((d) => !d);
      if (this.plan.goals[g]?.kind === 'slip') {
        // Once the work is done, leaving is the way home
        if (this.boats.every((b) => !this.alive(b) || b.kind !== 'escort' || Math.hypot(b.x - y.x, b.z - y.z) > 900))
          this.slipped = 99;
        return;
      }
      if (!this.outside) this.say('info', 'You are leaving the patrol area. Turn back within a minute.');
      this.outside += dt;
      if (this.outside > 60 && !this.result) this.end(false, 'You left the patrol area.');
    } else this.outside = 0;
  }
  private move(b: Boat, dt: number) {
    if (b.sunk) {
      b.v *= 1 - dt * 0.25;
      b.x += Math.sin(b.h) * b.v * dt;
      b.z -= Math.cos(b.h) * b.v * dt;
      b.depth += dt * (this.t - b.sunk < 7 ? 0.35 : 4.5);
      if (b.depth > this.sea.floor(b.x, b.z) + 5) b.gone = true;
      return;
    }
    const sub = b.kind === 'sub' || b.kind === 'hunter',
      top = (TURN[b.kind] * Math.PI * (b === this.you ? this.fit.turn : 1)) / 180,
      turn = wrap(b.wantH - b.h),
      rate = top * clamp(b.v / 5, sub ? 0.12 : 0.3, 1);
    b.h = wrap(b.h + clamp(turn * 0.6, -rate, rate) * dt);
    const slow = 1 - 0.18 * clamp(Math.abs(turn), 0, 1);
    b.v += (b.wantV * slow - b.v) * (1 - Math.exp(-dt / (sub ? 7 : b.kind === 'escort' ? 5 : 16)));
    if (b.wantV === 0 && b.v < 0.05) b.v = 0;
    const nx = b.x + Math.sin(b.h) * b.v * dt,
      nz = b.z - Math.cos(b.h) * b.v * dt;
    // Ships cannot sail into the pack ice
    // A target that has run right out of the area has escaped
    if (b.target && Math.max(Math.abs(nx), Math.abs(nz)) > this.plan.sea.size + 900) b.gone = true;
    if (!sub && this.sea.ice(nx, nz) > 1 && this.sea.ice(b.x, b.z) <= 1) b.v = 0.3;
    else {
      b.x = nx;
      b.z = nz;
    }
    if (!sub) return;
    const ahead = b.v * 6,
      floor = Math.min(this.sea.floor(b.x, b.z), this.sea.floor(b.x + Math.sin(b.h) * ahead, b.z - Math.cos(b.h) * ahead)),
      roof = this.sea.ice(b.x, b.z),
      want = clamp(b.wantD, roof ? roof + 9 : SCOPE - 1, floor - 8),
      climb = 1.1 + 0.24 * b.v;
    b.depth += clamp((want - b.depth) * 0.35, -climb * 1.15, climb) * dt;
    const here = this.sea.floor(b.x, b.z);
    if (b.depth > here - 4) {
      b.depth = here - 4;
      if (b.v > 5) {
        b.v *= 0.5;
        if (b === this.you) {
          this.hurt(9, 'You ran into the seabed.');
          this.bump = 16;
        }
      }
    }
    if (roof && b.depth < roof + 3) {
      b.depth = roof + 3;
      if (b.v > 5 && b === this.you) {
        b.v *= 0.6;
        this.hurt(7, 'You scraped the ice.');
        this.bump = 14;
      }
    }
  }
  // --- Hearing
  private listen(dt: number) {
    const y = this.you,
      ear = { kind: 'sub' as Voice, x: y.x, z: y.z, depth: y.depth, v: y.v, sharp: this.fit.ears };
    // What you hear
    if (!y.sunk)
      for (const b of this.boats) {
        if (b === y) continue;
        let c = this.contacts.get(b.id);
        if (b.sunk || b.gone) {
          if (c) this.contacts.delete(b.id);
          continue;
        }
        const level = loud(b.kind as Voice, b.v),
          q = excess(this.sea, ear, b.x, b.z, deep(b), level, this.ambient);
        if (c) {
          c.belief.drift(dt, b.kind === 'hunter' ? 0.25 : b.kind === 'escort' ? 0.5 : 0.05);
          c.trend = lerp(c.trend, q - c.q, 0.08);
          c.q = q;
        }
        if (q > 0 && this.r() < clamp(0.3 + q / 6, 0, 1)) {
          const sd = blur(q),
            m = wrap(bearing(y.x, y.z, b.x, b.z) + gauss(this.r) * sd);
          // The crew knows roughly how loud each kind of propeller is, and guesses the distance from that
          const typical = loud(b.kind as Voice, b.kind === 'hunter' ? 4 : b.pace || 5) + gauss(this.r) * 3,
            got = level - fade(Math.hypot(b.x - y.x, b.z - y.z));
          let guess = 100;
          while (guess < 8000 && fade(guess) < typical - got) guess *= 1.06;
          if (!c) {
            c = this.meet(b);
            c.q = q;
            c.belief.fromBearing(y.x, y.z, m, sd, guess, 0.55, b.pace);
            this.say('contact', `New sound, ${wind(m)}.`, { id: b.id, b: m });
          } else if (this.t - c.firm > 2) c.belief.direction(y.x, y.z, m, sd * 1.5, guess);
          c.b = m;
          c.sd = sd;
          c.heard += dt;
          c.last = this.t;
          if (c.lost) {
            c.lost = false;
            this.say('contact', `${c.label} heard again, ${wind(m)}.`, { id: b.id, b: m });
          }
          c.log.push({ t: this.t, x: y.x, z: y.z, b: m });
          if (c.log.length > 90) c.log.shift();
          if (!c.known && c.heard > this.fit.names) {
            this.name(c);
            if (b.rival) this.say('rival', `I know that propeller. It is the Kestrel, ${wind(m)}.`, { id: b.id, b: m });
            else
              this.say(
                'classed',
                `That sound is ${b.look ? 'our' : 'a'} ${(b.look ? b.name : NAMES[b.kind]).toLowerCase()}, ${wind(m)}.`,
                { id: b.id, b: m },
              );
          }
        } else if (c && !c.lost && this.t - c.last > 25) {
          c.lost = true;
          this.say('lost', `${c.label} has gone quiet.`, { id: b.id, b: c.b });
        }
        if (c) {
          c.belief.sum();
          if (c.belief.spread > 2600 && this.t - c.last > 90) this.contacts.delete(b.id);
        }
      }
    // Mines clink on their chains
    if (y.v < 4.5)
      for (const m of this.mines)
        if (!m.seen && !m.gone && Math.hypot(m.x - y.x, m.z - y.z) < 190 && this.r() < 0.2) {
          m.seen = true;
          this.say('mine', `A chain clinks, ${wind(bearing(y.x, y.z, m.x, m.z))}: a mine.`, {
            x: m.x,
            z: m.z,
            b: bearing(y.x, y.z, m.x, m.z),
          });
        }
    // What they hear
    for (const m of this.minds) {
      if (m.tick(this.t, dt))
        this.say(
          'foelost',
          m.who < 0
            ? this.boats.some((b) => b.kind === 'escort' && this.alive(b))
              ? 'The warships have lost you.'
              : 'They have lost you.'
            : 'The other submarine has lost you.',
        );
      if (y.sunk) continue;
      for (const b of this.boats) {
        if (!this.listens(b, m)) continue;
        const me = {
            kind: b.kind as Voice,
            x: b.x,
            z: b.z,
            depth: deep(b),
            v: b.v,
            sharp: b.sharp,
            low: this.trick(b, 'low') > 0,
          },
          d = Math.hypot(b.x - y.x, b.z - y.z);
        let q = excess(this.sea, me, y.x, y.z, y.depth, this.noise, this.ambient),
          sx = y.x,
          sz = y.z,
          why =
            this.gear >= 3
              ? 'heard your propeller at full speed'
              : this.gear === 2
                ? 'heard your propeller at half speed'
                : this.bump > 3
                  ? 'heard the noise you made'
                  : 'heard you';
        // A decoy nearby drowns you out
        for (const k of this.decoys) {
          if (!k.mine || this.trick(b, 'decoy')) continue;
          const u = excess(this.sea, me, k.x, k.z, k.depth, VOICES.decoy.still, this.ambient);
          if (u > q + 2 && u > 0) {
            q = u;
            sx = k.x;
            sz = k.z;
            why = 'heard your decoy';
            this.watch.decoy(this.t);
          }
        }
        if (q > 0 && this.r() < clamp(0.35 + q / 7, 0, 1)) {
          const sd = blur(q),
            got = q + mix(this.ambient, VOICES[me.kind].self + VOICES[me.kind].selfPace * b.v) - VOICES[me.kind].ears - b.sharp;
          if (m.hear(this.t, dt, b.x, b.z, bearing(b.x, b.z, sx, sz) + gauss(this.r) * sd, sd * 1.2, q, got))
            this.told(m, 'heard', b, why, d);
        }
        // Your periscope can be seen on a clear night
        if (isShip(b) && this.scope && d < 850 * (0.5 + 0.5 * (this.plan.sea.moon ?? 1)) * (1 - 0.7 * (this.plan.sea.fog ?? 0))) {
          const p = (0.012 + 0.03 * clamp(y.v / 6, 0, 1)) * clamp(1.5 - d / 700, 0.1, 1.4);
          if (this.r() < p && m.find(this.t, y.x, y.z, 25 + d * 0.03, SCOPE, 4))
            this.told(m, 'fixed', b, 'saw your periscope', d);
        }
      }
      // Torpedoes in the water point back at whoever fired them
      for (const k of this.torps) {
        if (!k.mine || k.gone) continue;
        for (const b of this.boats) {
          if (!this.listens(b, m)) continue;
          const q = excess(
            this.sea,
            { kind: b.kind as Voice, x: b.x, z: b.z, depth: deep(b), v: b.v, sharp: b.sharp },
            k.x,
            k.z,
            k.depth,
            VOICES.torpedo.still,
            this.ambient,
          );
          if (q <= 0) continue;
          m.alarm = 2;
          if (b.flee < this.t && (k.target === b.id || Math.hypot(k.x - b.x, k.z - b.z) < 700)) {
            const close = Math.abs(wrap(bearing(k.x, k.z, b.x, b.z) - k.h)) < 0.6;
            if (close) {
              b.flee = this.t + 22;
              b.gx = k.h; // the way it is running
            }
          }
          if (!m.belief) {
            // They look back along its track
            const back = k.h + Math.PI,
              f = 700 + this.r() * 900;
            m.find(this.t, k.x + Math.sin(back) * f, k.z - Math.cos(back) * f, 420, 60, 70);
            this.told(m, 'heard', b, 'heard your torpedo and guessed where it came from', Math.hypot(b.x - y.x, b.z - y.z));
            m.firm = -999;
          }
        }
      }
    }
  }
  /** An enemy ping, answered by the rules in sound.ts. */
  private foePing(b: Boat, m: Mind, gap = 13) {
    const y = this.you,
      dir = bearing(y.x, y.z, b.x, b.z),
      d = Math.hypot(b.x - y.x, b.z - y.z);
    b.nextPing = this.t + (b.hunting ? gap + this.r() * 5 : b.pings || 1e9);
    this.pings.push({ x: b.x, z: b.z, t: this.t, mine: false, b: dir });
    this.say('foeping', `Ping from the ${wind(dir)}.`, {
      b: dir,
      x: b.x,
      z: b.z,
      id: b.id,
      size: clamp(1.2 - d / 3000, 0.15, 1),
    });
    // You hear it too, and can judge how far off it was
    const c = this.contacts.get(b.id);
    if (d < 7000) {
      if (c) {
        const f = d * Math.exp(gauss(this.r) * 0.12);
        c.belief.fix(y.x + Math.sin(dir) * f, y.z - Math.cos(dir) * f, 40 + d * 0.13);
        c.last = this.t;
      } else this.fixOn(b, 40 + d * 0.13);
    }
    if (y.sunk) return;
    const base = b.kind === 'hunter' ? 2200 : 1700,
      e = echoReach(
        this.sea,
        { x: b.x, z: b.z, depth: deep(b) },
        { x: y.x, z: y.z, depth: y.depth, h: y.h, v: y.v, small: true },
        base,
        this.trick(b, 'low') > 0,
      );
    const under = b.kind === 'hunter' ? 0 : y.depth;
    if (this.r() < echoOdds(d, e.r, under)) {
      const sd = 22 + d * 0.02,
        fx = y.x + gauss(this.r) * sd,
        fz = y.z + gauss(this.r) * sd;
      const fresh = m.find(this.t, fx, fz, sd, y.depth, 16);
      // What they write down is the echo, with its error, not the truth
      this.watch.found(this.t, fx, fz, m.depth, this.sea.layerAt(fx, fz));
      if (fresh) this.told(m, 'fixed', b, 'found you with a ping', d);
      return;
    }
    if (d < under * 0.9) this.say('info', 'The ping missed you. Their sonar cannot look straight down.');
    else if (d < base && e.hid) this.say('info', `The ping passed over you. Hidden by ${e.hid}.`);
    // A decoy sends back an echo too
    const k = this.decoys.find((k) => k.mine && Math.hypot(k.x - b.x, k.z - b.z) < base * 0.8);
    if (k) m.find(this.t, k.x + gauss(this.r) * 30, k.z + gauss(this.r) * 30, 45, k.depth, 25);
    else if (m.belief)
      m.belief.empty(
        (x, z) => echoOdds(Math.hypot(x - b.x, z - b.z), base * 0.7, m.depth) * (this.sea.floor(x, z) < 40 ? 0.4 : 1),
      );
  }
  // --- Enemy decisions, once a second
  private think(b: Boat, dt: number) {
    if (b.retired) {
      b.wantH = bearing(0, 0, b.x, b.z);
      b.wantV = 13;
      if (Math.hypot(b.x - this.you.x, b.z - this.you.z) > 4200) {
        b.gone = true;
        this.contacts.delete(b.id);
      }
      return;
    }
    if (b.kind === 'hunter') return this.hunterThink(b);
    if (!b.foe) return;
    const m = this.fleet;
    if (b.flee > this.t) {
      // Run from a torpedo: turn away and speed up
      b.wantH = wrap(b.gx + (b.id % 2 ? 0.5 : -0.5));
      b.wantV = PACE[b.kind];
      if (b.decoys > 0 && b.kind === 'escort' && this.r() < 0.25) {
        b.decoys--;
        this.decoys.push({ id: this.next++, x: b.x, z: b.z, depth: 8, born: this.t, mine: false });
        this.say('decoy', 'A warship dropped a decoy.', { x: b.x, z: b.z });
      }
      return;
    }
    if (b.kind !== 'escort') {
      this.follow(b, m.alarm >= 2 && b.pace ? PACE[b.kind] : b.pace);
      // Once they are sure of you, merchant ships turn away from where they think you are
      const B = m.belief;
      if (B && m.alarm >= 2 && b.pace > 2.5 && Math.hypot(B.mx - b.x, B.mz - b.z) < 4500) {
        const away = bearing(B.mx, B.mz, b.x, b.z);
        // A ping tells them for certain, so they give up their course and run straight away from it
        const most = this.t - this.heardPing < (this.level.id === 'easy' ? 25 : 75) ? 3.2 : 0.9;
        b.wantH = wrap(b.wantH + clamp(wrap(away - b.wantH), -most, most));
        // and weave, so a long shot is likely to miss
        b.wantH = wrap(b.wantH + 0.6 * Math.sign(Math.sin(this.t / 13 + b.id * 1.7)));
      }
      return;
    }
    // Those with charges left, and not too far from the ships they guard, may join the hunt
    const all = this.boats.filter((o) => {
        if (o.kind !== 'escort' || !this.alive(o) || o.charges <= 0 || o.retired) return false;
        const w = o.ward > 0 ? this.find(o.ward) : undefined;
        return !this.alive(w) || Math.hypot(w.x - o.x, w.z - o.z) < (w.kind === 'flagship' ? 3800 : 3200);
      }),
      B = m.belief;
    if (B) {
      const near = [...all].sort((p, q) => Math.hypot(p.x - B.mx, p.z - B.mz) - Math.hypot(q.x - B.mx, q.z - B.mz)),
        wards = this.boats.some((o) => this.alive(o) && isShip(o) && o.kind !== 'escort' && all.some((e) => e.ward === o.id)),
        close = B.spread < 260 && all.some((o) => Math.hypot(o.x - B.mx, o.z - B.mz) < 2200),
        // One stays with the ships it guards, unless they know quite well where you are and it is near
        n = m.alarm >= 2 ? Math.max(1, Math.min(3, all.length - (wards && all.length > 1 && !close ? 1 : 0))) : 1;
      const k = near.indexOf(b);
      b.hunting = k >= 0 && k < n;
      b.role = k;
    } else b.hunting = false;
    if (!b.hunting) {
      b.phase = '';
      this.follow(b, b.pace);
      if (b.pings && this.t > b.nextPing) this.foePing(b, m);
      return;
    }
    this.hunt(b, m, dt);
  }
  private hunt(b: Boat, m: Mind, dt: number) {
    const B = m.belief!,
      d = Math.hypot(B.mx - b.x, B.mz - b.z);
    if (!b.phase) {
      b.phase = 'run';
      b.until = this.t + 20;
      this.look(b, B);
    }
    if (b.phase === 'drop') {
      if (b.charges > 0) {
        b.charges--;
        if (!b.charges) this.say('info', 'That warship has used its last depth charge.');
        const sure = m.depthSure,
          bed = this.sea.floor(b.x, b.z) - 2,
          // Without a recent ping they do not know how deep you are, so they spread the charges
          set = clamp(
            sure > 38 ? 25 + this.r() * 130 : m.depth + gauss(this.r) * sure * 0.6 + this.trick(b, 'depth') * 24,
            14,
            bed,
          );
        // Thrown to the left, over the stern and to the right in turn
        const side = ((b.charges % 3) - 1) * 32;
        this.charges.push({
          x: b.x + Math.cos(b.h) * side + gauss(this.r) * 8,
          z: b.z + Math.sin(b.h) * side + gauss(this.r) * 8,
          depth: 2,
          set,
        });
        this.say('splash', `Splash, ${wind(bearing(this.you.x, this.you.z, b.x, b.z))}. Depth charge sinking.`, {
          x: b.x,
          z: b.z,
          b: bearing(this.you.x, this.you.z, b.x, b.z),
        });
      }
      if (this.t > b.until) {
        b.phase = 'open';
        b.until = this.t + 13;
      }
      return;
    }
    if (b.phase === 'open') {
      b.wantV = 11;
      if (this.t > b.until) {
        b.phase = 'drift';
        b.until = this.t + 13;
      }
      return;
    }
    if (B.spread < 140) m.alarm = 2;
    if (B.spread < 120 && b.charges > 0 && d < 900 && m.alarm >= 2) {
      // Close enough to be worth an attack: run in over the best guess
      // The charges need time to sink, so they aim for where you will be by then if you hold your course
      const sink = clamp(m.depth, 20, 200) / 9,
        s = d / 16 + sink;
      b.phase = 'attack';
      // With two of them, each takes one side of the guess
      const pal = this.boats.find((o) => o !== b && this.alive(o) && o.kind === 'escort' && o.hunting && o.charges > 0),
        // The Kestrel leads to the side you usually turn to
        wide = this.trick(b, 'turn')
          ? this.trick(b, 'turn') * Math.min(44, d * 0.5)
          : pal
            ? (b.id < pal.id ? -1 : 1) * Math.min(48, d * 0.4)
            : 0,
        run = bearing(b.x, b.z, B.mx + B.mvx * s, B.mz + B.mvz * s);
      b.wantH = bearing(b.x, b.z, B.mx + B.mvx * s + Math.cos(run) * wide, B.mz + B.mvz * s + Math.sin(run) * wide);
      b.wantV = PACE.escort;
      if (Math.hypot(B.mx + B.mvx * (sink + 2) - b.x, B.mz + B.mvz * (sink + 2) - b.z) < 40 + Math.abs(wide)) {
        b.phase = 'drop';
        b.until = this.t + 6;
        this.watch.attack(this.t, B, m.depth, m.depthSure < 30);
      } else if (this.t > b.nextPing && d > 90) this.foePing(b, m, 8); // keeps the echo fresh on the way in
      return;
    }
    if (b.phase === 'attack') {
      b.phase = 'drift';
      b.until = this.t + 12;
    }
    if (b.phase === 'run') {
      // Quiet enough to listen, unless the guesses say you are running
      b.wantV = B.spread < 420 && (Math.hypot(B.mvx, B.mvz) > 7 || d > 1100) ? 15 : 8.5;
      b.wantH = bearing(b.x, b.z, b.gx, b.gz);
      const there = Math.hypot(b.gx - b.x, b.gz - b.z) < 120;
      if (there || this.t > b.until) {
        b.phase = 'drift';
        b.until = this.t + 14;
      }
    } else {
      b.wantV = 2;
      if (this.t > b.until) {
        b.phase = 'run';
        b.until = this.t + 18 + this.r() * 12;
        this.look(b, B);
        // The nearest one searches; the others go and wait where you will be if you keep your course
        if (b.role > 0 && B.spread < 500) {
          const s = 55 + 25 * b.role;
          b.gx = B.mx + B.mvx * s;
          b.gz = B.mz + B.mvz * s;
        }
      }
    }
    if (m.alarm >= 2 && this.t > b.nextPing && B.spread < 1100) this.foePing(b, m);
    void dt;
  }
  /** Picks where to search next, from their own cloud of guesses. */
  private look(b: Boat, B: Belief) {
    const i = B.pick();
    b.gx = B.x[i];
    b.gz = B.z[i];
  }
  private follow(b: Boat, pace: number) {
    const w = b.ward > 0 ? this.find(b.ward) : undefined;
    if (this.alive(w)) {
      const s = Math.sin(w.h),
        c = Math.cos(w.h),
        x = w.x + s * (b.off[0] + w.v * 20) + c * b.off[1],
        z = w.z - c * (b.off[0] + w.v * 20) + s * b.off[1],
        d = Math.hypot(x - b.x, z - b.z);
      b.wantH = bearing(b.x, b.z, x, z);
      b.wantV = clamp(w.v + (d - w.v * 20) * 0.02, 2, 11);
      return;
    }
    const p = b.route[b.leg];
    if (!p) {
      b.wantV = b.route.length ? pace : b.pace;
      return;
    }
    b.wantH = bearing(b.x, b.z, p.x, p.z);
    b.wantV = pace;
    if (Math.hypot(p.x - b.x, p.z - b.z) < 90) {
      b.leg++;
      if (b.leg >= b.route.length) {
        if (b.loop) b.leg = 0;
        else {
          b.gone = true;
          this.contacts.delete(b.id);
        }
      }
    }
  }
  private hunterThink(b: Boat) {
    const m = this.minds.find((q) => q.who === b.id)!,
      B = m.belief;
    const layer = this.plan.sea.layer;
    // Torpedo coming: drop a decoy, turn away, change depth
    const danger = this.torps.find(
      (k) =>
        k.mine && !k.gone && Math.hypot(k.x - b.x, k.z - b.z) < 1500 && Math.abs(wrap(bearing(k.x, k.z, b.x, b.z) - k.h)) < 0.7,
    );
    if (danger) {
      if (b.flee < this.t) {
        b.flee = this.t + 24;
        b.wantD = b.depth > 90 ? 45 : 150;
        b.wantH = wrap(danger.h + (this.r() < 0.5 ? 1 : -1));
        if (b.decoys + 1 > 0 && this.r() < 0.8) {
          b.decoys--;
          this.decoys.push({ id: this.next++, x: b.x, z: b.z, depth: b.depth, born: this.t, mine: false });
          this.say('decoy', 'The other submarine dropped a decoy.', { x: b.x, z: b.z });
        }
      }
      b.wantV = 13;
      return;
    }
    if (b.flee > this.t) return;
    if (!B) {
      // Creep along the patrol line and stop now and then to listen
      const listen = this.t % 90 > 62;
      this.follow(b, b.pace);
      b.wantV = listen ? 1 : b.pace;
      if (this.t > b.until) {
        b.until = this.t + 100 + this.r() * 80;
        b.wantD = layer ? (this.r() < 0.6 ? layer + 25 : layer - 20) : 60 + this.r() * 70;
      }
      return;
    }
    const d = Math.hypot(B.mx - b.x, B.mz - b.z),
      dir = bearing(b.x, b.z, B.mx, B.mz);
    if (
      b.torps > 0 &&
      d < (B.a < 260 ? 3000 : 2300) &&
      d > 250 &&
      B.b < 60 + d * 0.05 &&
      B.a < 160 + d * 0.16 &&
      this.t > b.nextPing
    ) {
      const s = d / TORP_V,
        x = B.mx + B.mvx * s,
        z = B.mz + B.mvz * s;
      b.torps--;
      b.nextPing = this.t + (B.a < 260 ? 30 : 45);
      this.launch(b, false, this.you.id, x, z, clamp(b.depth, 20, 150), Math.max(220, d - 650));
      const w = bearing(this.you.x, this.you.z, b.x, b.z);
      this.say('foelaunch', `Torpedo in the water, ${wind(w)}!`, { b: w, x: b.x, z: b.z, size: 1 });
      const c = this.contacts.get(b.id);
      if (!c) this.fixOn(b, 300);
      // Very sure of the place, as after a ping: a second one straight after, aimed to one side
      if (B.a < 260 && d < (b.target ? 3000 : 1900) && b.torps > 0) {
        b.torps--;
        const e = (this.r() < 0.5 ? 1 : -1) * 110;
        this.launch(
          b,
          false,
          this.you.id,
          x + Math.cos(dir) * e,
          z + Math.sin(dir) * e,
          clamp(b.depth, 20, 150),
          Math.max(220, d - 650),
        );
      }
      // Move away from where it fired
      b.wantH = wrap(dir + 1.5 * (this.r() < 0.5 ? 1 : -1));
      b.wantV = 6;
      b.flee = this.t + 20;
      return;
    }
    // Cross the line of sound to judge the distance, closing slowly
    if (this.t > b.until) {
      b.until = this.t + 45 + this.r() * 20;
      b.phase = b.phase === 'left' ? 'right' : 'left';
      if (layer) b.wantD = this.r() < 0.5 ? layer - 15 : layer + 20;
    }
    const off = d > 1800 ? 0.55 : d < 700 ? 1.7 : 1.1;
    b.wantH = wrap(dir + (b.phase === 'left' ? -off : off));
    b.wantV = this.t - m.last > 12 ? 1.5 : 4;
  }
  // --- Weapons
  private launch(b: Boat, mine: boolean, target: number, x: number, z: number, wantD: number, wake: number) {
    const h = bearing(b.x, b.z, x, z);
    this.torps.push({
      id: this.next++,
      by: b.id,
      mine,
      target,
      x: b.x + Math.sin(h) * 30,
      z: b.z - Math.cos(h) * 30,
      depth: b.depth,
      wantD,
      h,
      born: this.t,
      run: 0,
      wake,
      awake: false,
      lock: 0,
      gone: false,
    });
  }
  private runTorpedoes(dt: number) {
    for (const k of this.torps) {
      if (k.gone) continue;
      k.run += TORP_V * dt;
      k.depth += clamp(k.wantD - k.depth, -5 * dt, 5 * dt);
      const ice = this.sea.ice(k.x, k.z);
      if (ice) k.depth = Math.max(k.depth, ice + 6);
      if (!k.awake && k.run > k.wake) {
        k.awake = true;
        if (k.mine) this.say('info', 'Your torpedo is now listening for its target.', { x: k.x, z: k.z });
      }
      if (k.awake) {
        let best = -1e9,
          T = null as unknown as { id: number; x: number; z: number; depth: number };
        const look = (id: number, x: number, z: number, depth: number, noise: number) => {
          const d = Math.hypot(x - k.x, z - k.z);
          if (d > HEARS || (d > 40 && Math.abs(wrap(bearing(k.x, k.z, x, z) - k.h)) > 1)) return;
          const s = noise - 20 * Math.log10(Math.max(d, 15)) + (id === k.lock ? 7 : 0);
          if (s > best) {
            best = s;
            T = { id, x, z, depth };
          }
        };
        for (const b of this.boats)
          if (this.alive(b) && b.id !== k.by && b.kind !== 'raft' && b.foe === k.mine)
            look(b.id, b.x, b.z, deep(b), Math.max(40, loud(b.kind as Voice, b.v)));
        for (const q of this.decoys) if (q.mine !== k.mine) look(q.id, q.x, q.z, q.depth, 57);
        if (T) {
          k.lock = T.id;
          k.wantD = T.depth;
          k.h = wrap(k.h + clamp(wrap(bearing(k.x, k.z, T.x, T.z) - k.h), -0.3 * dt, 0.3 * dt));
          const d = Math.hypot(T.x - k.x, T.z - k.z);
          if (d < 16 && Math.abs(T.depth - k.depth) < 16) {
            k.gone = true;
            const b = this.find(T.id);
            this.blast(k.x, k.z, k.depth, 0.9);
            if (!b) {
              const c = this.decoys.find((q) => q.id === T.id);
              if (c) c.born = -99;
              this.say('miss', k.mine ? 'Your torpedo blew up on a decoy.' : 'Their torpedo blew up on your decoy.', {
                x: k.x,
                z: k.z,
              });
            } else if (b === this.you) this.hurt(60, 'A torpedo hit you.');
            else this.strike(b);
            continue;
          }
        } else k.lock = 0;
      }
      k.x += Math.sin(k.h) * TORP_V * dt;
      k.z -= Math.cos(k.h) * TORP_V * dt;
      const floor = this.sea.floor(k.x, k.z) < k.depth;
      if (floor || k.run > TORP_RUN) {
        k.gone = true;
        if (floor) this.blast(k.x, k.z, k.depth, 0.6);
        if (k.mine)
          this.say('miss', floor ? 'Your torpedo hit the seabed.' : 'Your torpedo ran out of fuel and missed.', {
            x: k.x,
            z: k.z,
          });
        else this.say('info', 'Their torpedo is gone.');
      }
    }
    this.torps = this.torps.filter((k) => !k.gone);
  }
  private strike(b: Boat) {
    this.hits++;
    b.hull--;
    const c = this.contacts.get(b.id),
      n = b.rival ? 'The Kestrel' : c?.known ? c.label : NAMES[b.kind];
    if (b.hull <= 0 && b.slips) {
      b.hull = 1;
      b.retired = true;
      b.hunting = false;
      b.v *= 0.5;
      this.say('hit', 'Hit! The Kestrel is burning, and turns for home.', { x: b.x, z: b.z, id: b.id, size: 1 });
      return;
    }
    if (b.hull > 0) {
      b.v *= 0.5;
      b.pace *= 0.7;
      this.say('hit', `Hit! ${n} is damaged but still afloat.`, { x: b.x, z: b.z, id: b.id, size: 1 });
      return;
    }
    b.sunk = this.t;
    b.wantV = 0;
    this.say('sunk', `Hit! ${b.rival ? 'The Kestrel' : b.name === NAMES[b.kind] ? n : b.name} is sinking.`, {
      x: b.x,
      z: b.z,
      id: b.id,
      size: 1,
    });
  }
  private blast(x: number, z: number, depth: number, size: number) {
    this.roar = Math.max(this.roar, 26 * size);
    const y = this.you,
      b = bearing(y.x, y.z, x, z),
      d = Math.hypot(x - y.x, z - y.z);
    this.say('blast', `Explosion, ${wind(b)}, ${far(d)}.`, { x, z, depth, b, size: size * clamp(1.1 - d / 2500, 0.08, 1) });
    void BLAST;
  }
  private runCharges(dt: number) {
    const y = this.you;
    for (const c of this.charges) {
      c.depth += 9 * dt;
      if (c.depth < c.set && c.depth < this.sea.floor(c.x, c.z)) continue;
      const d = Math.hypot(c.x - y.x, c.z - y.z, c.depth - y.depth);
      c.set = -1;
      this.blast(c.x, c.z, c.depth, 0.75);
      if (d < 58) this.hurt(50 * (1 - d / 58) ** 1.2, 'A depth charge went off close by.');
    }
    this.charges = this.charges.filter((c) => c.set >= 0);
  }
  private runMines() {
    const y = this.you;
    for (const m of this.mines) {
      if (m.gone) continue;
      if (Math.hypot(m.x - y.x, m.z - y.z) < 17 && Math.abs(m.depth - y.depth) < 15) {
        m.gone = m.seen = true;
        this.blast(m.x, m.z, m.depth, 1);
        this.hurt(47, 'You hit a mine.');
        this.loudNoise(m.x, m.z, m.depth, PING, 'a mine go off');
      }
    }
  }
  private hurt(n: number, why: string) {
    const y = this.you;
    n *= this.level.hurt;
    if (n < 1 || y.sunk || this.result?.won) return;
    y.hull -= n;
    this.say('hurt', `${why} Hull at ${Math.max(0, Math.round(y.hull))}%.`, { size: clamp(n / 50, 0.15, 1) });
    if (y.hull <= 0) this.sinkYou(why);
  }
  private sinkYou(why: string) {
    const y = this.you;
    if (y.sunk) return;
    y.hull = 0;
    y.sunk = this.t;
    this.end(false, `${why} Your boat was lost.`);
  }
  // --- Orders from headquarters
  private goals(dt: number) {
    if (this.result) return;
    const y = this.you,
      G = this.plan.goals;
    for (let i = 0; i < G.length; i++) {
      const g = G[i];
      if (this.done[i]) continue;
      let ok = false;
      if (g.kind === 'sink') {
        const pool = this.boats.filter((b) => b.target),
          down = pool.filter((b) => b.sunk).length,
          able = pool.filter((b) => this.alive(b)).length;
        ok = down >= g.need;
        if (!ok && down + able < g.need)
          return this.end(false, able || down ? 'Too many targets got away.' : 'The target got away.');
        if (!ok && !this.left && !this.torps.some((k) => k.mine))
          return this.end(false, 'You have no torpedoes left, and the target is still afloat.');
      } else if (g.kind === 'reach') ok = Math.hypot(g.x - y.x, g.z - y.z) < g.r;
      else if (g.kind === 'home') ok = Math.hypot(g.x - y.x, g.z - y.z) < g.r || this.boats.some((b) => b.rival && b.sunk);
      else if (g.kind === 'rescue') {
        const raft = this.boats.find((b) => b.kind === 'raft' && this.alive(b) && Math.hypot(b.x - y.x, b.z - y.z) < 75);
        if (raft && y.v < 1.2 && y.depth < SCOPE + 2) {
          if (!this.holding)
            this.say(
              'info',
              g.supply ? 'Hatch open. Hold still while we load.' : 'Hatch open. Hold still while they climb aboard.',
            );
          this.holding += dt;
          if (this.holding >= 20) {
            raft.gone = true;
            this.contacts.delete(raft.id);
            this.saved++;
            this.holding = 0;
            this.say(
              'goal',
              g.supply
                ? 'Everything is aboard.'
                : this.saved < g.need
                  ? 'They are aboard. One more raft to find.'
                  : 'Everyone is aboard.',
            );
          }
        } else this.holding = 0;
        ok = this.saved >= g.need;
      } else if (this.done.slice(0, i).every(Boolean)) {
        const free = this.minds.every((m) => !m.belief) && !this.torps.some((k) => !k.mine);
        const clear = this.boats.every(
          (b) =>
            !this.alive(b) ||
            b.retired ||
            !b.foe ||
            (b.kind !== 'escort' && b.kind !== 'hunter') ||
            Math.hypot(b.x - y.x, b.z - y.z) > 2300,
        );
        this.slipped = free || clear || this.slipped >= 99 ? this.slipped + dt : 0;
        ok =
          this.slipped >= 12 ||
          !this.boats.some((b) => this.alive(b) && !b.retired && (b.kind === 'escort' || b.kind === 'hunter'));
      }
      if (ok) {
        this.done[i] = true;
        if (i < G.length - 1) this.say('goal', `Done: ${g.text}`);
      }
    }
    if (this.done.every(Boolean)) this.end(true, 'Mission complete.');
  }
  private end(won: boolean, why: string) {
    if (this.result) return;
    this.result = { won, why };
    this.endAt = this.t;
    this.say('end', why);
    this.shot();
  }
  get sinceEnd() {
    return this.result ? this.t - this.endAt : 0;
  }
  private shot() {
    const y = this.you;
    this.frames.push({
      t: this.t,
      you: { x: y.x, z: y.z, h: y.h, d: y.depth, v: y.v, far: this.heardAt() },
      boats: this.boats.filter((b) => b !== y && !b.gone && !b.sunk).map((b) => ({ id: b.id, x: b.x, z: b.z, h: b.h })),
      red: this.minds.filter((m) => m.belief).map((m) => ({ who: m.who, o: oval(m.belief!) })),
      teal: [...this.contacts.values()].map((c) => ({ id: c.id, o: oval(c.belief) })),
      torps: this.torps.map((k) => ({ x: k.x, z: k.z, mine: k.mine })),
    });
  }
  /** Three seals: finished, never pinned down, hull sound. */
  seals(): boolean[] {
    const won = !!this.result?.won;
    return [won, won && this.fixes === 0, won && this.you.hull >= 75];
  }
}
const oval = (b: Belief) => ({ x: b.mx, z: b.mz, a: b.a, b: b.b, turn: b.turn });
export const far = (d: number) => (d < 1000 ? `${Math.round(d / 50) * 50} m` : `${(d / 1000).toFixed(1)} km`);
export { TAU, clock };
