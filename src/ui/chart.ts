// The chart: what your crew knows, drawn over the seabed. The same drawing is used for the replay map.
import { TAU, bearing, clamp, lerp, noise, wrap } from '../sim/math.ts';
import { NAMES, type World } from '../sim/world.ts';
import type { Frame, Kind, Oval } from '../sim/types.ts';

export const TEAL = '#5fd8c8',
  RED = '#ff5a45',
  AMBER = '#f0a63c',
  BONE = '#e9e1cc';
export interface Arc {
  b: number;
  t: number;
  color: string;
  size: number;
  text?: string;
}
export class Chart {
  canvas: HTMLCanvasElement;
  c: CanvasRenderingContext2D;
  w = 0;
  h = 0;
  /** Middle of the view and metres for each pixel. */ x = 0;
  z = 0;
  k = 8;
  auto = true;
  picked = 0;
  arcs: Arc[] = [];
  /** Height of the line of figures over the top edge. */ top = 30;
  private foot = 0;
  private near = -99;
  eta = new Map<number, number>();
  /** Something has been heard, so the old report is out of date. */ private met = false;
  private bed: HTMLCanvasElement | null = null;
  private bedSize = 0;
  private big = 1;
  private blob: HTMLCanvasElement;
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.c = canvas.getContext('2d')!;
    const b = (this.blob = document.createElement('canvas'));
    b.width = b.height = 32;
    const g = b.getContext('2d')!,
      r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    r.addColorStop(0, 'rgba(110,232,214,.85)');
    r.addColorStop(0.35, 'rgba(95,216,200,.32)');
    r.addColorStop(1, 'rgba(95,216,200,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 32, 32);
  }
  size(w: number, h: number, big: boolean) {
    const d = Math.min(2, devicePixelRatio || 1);
    this.w = w;
    this.h = h;
    this.big = big ? 1.2 : 1;
    this.canvas.width = Math.round(w * d);
    this.canvas.height = Math.round(h * d);
    this.c.setTransform(d, 0, 0, d, 0, 0);
  }
  setWorld(w: World) {
    this.arcs = [];
    this.met = false;
    this.near = -99;
    this.auto = true;
    this.picked = 0;
    this.paintBed(w);
    this.fit(w, 1);
  }
  /** Shades the seabed once for each mission, with depth lines every 25 metres. */
  private paintBed(w: World) {
    const n = 640,
      s = (this.bedSize = w.plan.sea.size * 1.45),
      b = (this.bed = document.createElement('canvas'));
    b.width = b.height = n;
    const g = b.getContext('2d')!,
      im = g.createImageData(n, n),
      d = new Float32Array(n * n);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) d[j * n + i] = w.sea.floor((i / n - 0.5) * 2 * s, (j / n - 0.5) * 2 * s);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const q = j * n + i,
          v = d[q],
          sh = clamp(1 - v / 190, 0, 1),
          r = d[q + (i < n - 1 ? 1 : 0)],
          u = d[q + (j < n - 1 ? n : 0)],
          // How close this spot is to a depth line, measured in pixels, so lines come out smooth
          slope = Math.max(0.12, Math.hypot(r - v, u - v)),
          off = Math.abs(v / 25 - Math.round(v / 25)) * 25,
          line = clamp(1.25 - off / slope, 0, 1) * clamp(slope * 2.4, 0.25, 1),
          relief = clamp((r - v + (u - v)) * 1.7, -12, 12),
          grain = (noise(i * 0.9, j * 0.9, 3) - 0.5) * 3;
        let R = 9 + sh * 46 + relief + grain,
          G = 17 + sh * 44 + relief + grain,
          B = 23 + sh * 36 + relief + grain;
        // Blue where the cold line comes up high, when it slopes
        if (w.plan.sea.tilt) {
          const l = w.sea.layerAt((i / n - 0.5) * 2 * s, (j / n - 0.5) * 2 * s),
            k = clamp((w.plan.sea.layer - l) / w.plan.sea.tilt, -1, 1);
          R -= k > 0 ? 6 * k : 0;
          G += k > 0 ? 9 * k : 4 * k;
          B += k > 0 ? 34 * k : 6 * k;
        }
        R += 20 * line;
        G += 25 * line;
        B += 26 * line;
        const ice = w.sea.ice((i / n - 0.5) * 2 * s, (j / n - 0.5) * 2 * s);
        if (ice > 1) {
          const e = (i + j) % 6 < 1 ? 30 : 12 + ice * 0.9;
          R += e * 0.8;
          G += e;
          B += e * 1.15;
        }
        im.data.set([R, G, B, 255], q * 4);
      }
    g.putImageData(im, 0, 0);
  }
  sx(x: number) {
    return (x - this.x) / this.k + this.w / 2;
  }
  sy(z: number) {
    return (z - this.z) / this.k + this.h / 2;
  }
  world2(px: number, py: number) {
    return { x: (px - this.w / 2) * this.k + this.x, z: (py - this.h / 2) * this.k + this.z };
  }
  /** Keeps everything that matters in view. */
  private fit(w: World, e: number) {
    const y = w.you,
      p: [number, number, number][] = [[y.x, y.z, 420]],
      // Under attack, only what is close matters
      war = [...w.contacts.values()].some(
        (c) =>
          c.kind === 'escort' &&
          w.t - c.last < 8 &&
          c.belief.spread < 260 &&
          Math.hypot(c.belief.mx - y.x, c.belief.mz - y.z) < 550,
      );
    if (war || w.charges.some((c) => Math.hypot(c.x - y.x, c.z - y.z) < 500)) this.near = w.t;
    // and it stays close for a while, so the chart does not jump in and out
    const close = w.t - this.near < 8;
    if (close) p[0][2] = 560;
    for (const c of w.contacts.values())
      if (!c.lost && (!close || Math.hypot(c.belief.mx - y.x, c.belief.mz - y.z) < 900))
        p.push([c.belief.mx, c.belief.mz, Math.min(700, c.belief.a + 90)]);
    if (w.plan.report && !this.met) p.push([w.plan.report.x, w.plan.report.z, w.plan.report.r * 0.8]);
    for (const [i, g] of w.plan.goals.entries()) if (g.kind === 'reach' && !w.done[i] && !close) p.push([g.x, g.z, g.r]);
    let a = 1e9,
      b = -1e9,
      c = 1e9,
      d = -1e9;
    for (const [x, z, r] of p) {
      a = Math.min(a, x - r);
      b = Math.max(b, x + r);
      c = Math.min(c, z - r);
      d = Math.max(d, z + r);
    }
    const k = clamp(Math.max((b - a) / (this.w - 40), (d - c) / (this.h - 84)), 2.6, 42);
    this.x = lerp(this.x, (a + b) / 2, e);
    this.z = lerp(this.z, (c + d) / 2 - 15 * k, e);
    this.k = Math.exp(lerp(Math.log(this.k), Math.log(k), e));
  }
  zoom(f: number, px = this.w / 2, py = this.h / 2) {
    const a = this.world2(px, py);
    this.k = clamp(this.k * f, 1.2, 42);
    const b = this.world2(px, py);
    this.x += a.x - b.x;
    this.z += a.z - b.z;
    this.auto = false;
  }
  pan(dx: number, dy: number) {
    this.x -= dx * this.k;
    this.z -= dy * this.k;
    this.auto = false;
  }
  private text(s: string, x: number, y: number, color: string, size = 14, align: CanvasTextAlign = 'center') {
    const c = this.c;
    c.font = `600 ${size * this.big}px "Sofia Sans Condensed", sans-serif`;
    c.textAlign = align;
    c.textBaseline = 'middle';
    const m = c.measureText(s).width / 2;
    if (align === 'center') x = clamp(x, m + 6, Math.max(m + 6, this.w - m - 6));
    y = clamp(y, 10, this.h - 10);
    c.lineWidth = 4;
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(5,9,12,.85)';
    c.strokeText(s, x, y);
    c.fillStyle = color;
    c.fillText(s, x, y);
  }
  private oval(o: Oval, k: number) {
    const c = this.c;
    c.beginPath();
    c.ellipse(this.sx(o.x), this.sy(o.z), Math.max(5, (o.a * k) / this.k), Math.max(5, (o.b * k) / this.k), o.turn, 0, TAU);
  }
  private ground(w: World) {
    const c = this.c,
      s = this.bedSize,
      a = this.sx(-s),
      b = this.sy(-s),
      q = (s * 2) / this.k;
    c.fillStyle = '#070b0f';
    c.fillRect(0, 0, this.w, this.h);
    c.imageSmoothingEnabled = true;
    if (this.bed) c.drawImage(this.bed, a, b, q, q);
    // Squares of one kilometre
    c.strokeStyle = 'rgba(200,220,225,.07)';
    c.lineWidth = 1;
    c.beginPath();
    const A = this.world2(0, 0),
      B = this.world2(this.w, this.h);
    for (let x = Math.ceil(A.x / 1000) * 1000; x < B.x; x += 1000) {
      c.moveTo(this.sx(x), 0);
      c.lineTo(this.sx(x), this.h);
    }
    for (let z = Math.ceil(A.z / 1000) * 1000; z < B.z; z += 1000) {
      c.moveTo(0, this.sy(z));
      c.lineTo(this.w, this.sy(z));
    }
    c.stroke();
    const e = w.plan.sea.size;
    c.setLineDash([3, 7]);
    c.strokeStyle = 'rgba(233,225,204,.3)';
    c.strokeRect(this.sx(-e), this.sy(-e), (e * 2) / this.k, (e * 2) / this.k);
    c.setLineDash([]);
    for (const k of w.plan.sea.wrecks ?? []) {
      const x = this.sx(k.x),
        y = this.sy(k.z);
      c.save();
      c.translate(x, y);
      c.rotate(k.turn);
      c.strokeStyle = 'rgba(190,205,205,.55)';
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(0, -9);
      c.lineTo(0, 9);
      for (const q of [-5, 0, 5]) {
        c.moveTo(-4, q);
        c.lineTo(4, q);
      }
      c.stroke();
      c.restore();
      if (this.k < 9) this.tag('Wreck', x, y, 17, 'rgba(190,205,205,.75)', 12, 9);
    }
  }
  private marks(w: World, all: boolean) {
    const c = this.c;
    for (const m of w.mines) {
      if (!m.seen && !all) continue;
      const x = this.sx(m.x),
        y = this.sy(m.z);
      if (x < -9 || y < -9 || x > this.w + 9 || y > this.h + 9) continue;
      const r = clamp(17 / this.k, 2.2, 9);
      c.globalAlpha = m.gone ? 0.25 : m.seen ? 1 : 0.35;
      c.fillStyle = c.strokeStyle = '#ff8a6a';
      c.lineWidth = 1.2;
      c.beginPath();
      c.arc(x, y, r * 0.55, 0, TAU);
      c.fill();
      c.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 4;
        c.moveTo(x - Math.cos(a) * r, y - Math.sin(a) * r);
        c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      c.stroke();
      c.globalAlpha = 1;
    }
    for (const [i, g] of w.plan.goals.entries())
      if ((g.kind === 'reach' || g.kind === 'home') && !w.done[i]) {
        c.strokeStyle = BONE;
        c.lineWidth = 2;
        c.setLineDash([8, 6]);
        c.beginPath();
        c.arc(this.sx(g.x), this.sy(g.z), g.r / this.k, 0, TAU);
        c.stroke();
        c.setLineDash([]);
        this.tag(g.kind === 'home' ? 'Home' : 'Get here', this.sx(g.x), this.sy(g.z), g.r / this.k + 12, BONE, 15, 1);
      }
  }
  private sub(x: number, y: number, h: number, color: string, s = 1) {
    const c = this.c;
    c.save();
    c.translate(x, y);
    c.rotate(h);
    c.scale(s, s);
    c.fillStyle = color;
    c.strokeStyle = 'rgba(5,9,12,.9)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, -13);
    c.bezierCurveTo(4.6, -10, 4.4, 5, 1.4, 12);
    c.lineTo(4, 14);
    c.lineTo(-4, 14);
    c.lineTo(-1.4, 12);
    c.bezierCurveTo(-4.4, 5, -4.6, -10, 0, -13);
    c.stroke();
    c.fill();
    c.fillStyle = 'rgba(5,9,12,.75)';
    c.fillRect(-1.2, -5, 2.4, 6);
    c.restore();
  }
  private ship(x: number, y: number, h: number, kind: Kind, color: string) {
    const c = this.c,
      l = { flagship: 15, tanker: 12, freighter: 11, trawler: 8, escort: 11, raft: 4, hunter: 11, sub: 11 }[kind],
      w = kind === 'escort' ? 3 : 4.4;
    c.save();
    c.translate(x, y);
    c.rotate(h);
    c.fillStyle = color;
    c.strokeStyle = 'rgba(5,9,12,.9)';
    c.lineWidth = 2;
    c.beginPath();
    if (kind === 'raft') c.arc(0, 0, 4, 0, TAU);
    else {
      c.moveTo(0, -l);
      c.quadraticCurveTo(w, -l * 0.4, w, l * 0.2);
      c.lineTo(w * 0.8, l);
      c.lineTo(-w * 0.8, l);
      c.lineTo(-w, l * 0.2);
      c.quadraticCurveTo(-w, -l * 0.4, 0, -l);
    }
    c.stroke();
    c.fill();
    c.restore();
  }
  draw(w: World, now: number, real: number) {
    const c = this.c,
      y = w.you;
    // A raft or supply boat stays marked until it is the raft itself that is heard
    const waits = w.plan.goals.some((g, i) => g.kind === 'rescue' && !w.done[i]);
    this.met ||= waits ? [...w.contacts.values()].some((c) => w.friend(c) && c.belief.spread < 220) : w.contacts.size > 0;
    if (this.auto) this.fit(w, 1 - Math.exp(-real * 1.8));
    this.ground(w);
    const X = this.sx(y.x),
      Y = this.sy(y.z),
      R = w.plan.report;
    if (R && !this.met) {
      c.setLineDash([6, 8]);
      c.strokeStyle = 'rgba(233,225,204,.45)';
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(this.sx(R.x), this.sy(R.z), R.r / this.k, 0, TAU);
      c.stroke();
      c.setLineDash([]);
      this.tag(R.text, this.sx(R.x), this.sy(R.z), 0, 'rgba(233,225,204,.85)', 15, 2);
    }
    this.marks(w, false);
    // How far away your noise carries
    const far = w.heardAt() / this.k;
    if (far > 8) {
      const g = c.createRadialGradient(X, Y, far * 0.6, X, Y, far);
      g.addColorStop(0, 'rgba(240,166,60,0)');
      g.addColorStop(1, 'rgba(240,166,60,.13)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(X, Y, far, 0, TAU);
      c.fill();
      c.strokeStyle = 'rgba(240,166,60,.75)';
      c.lineWidth = 1.5;
      c.stroke();
    }
    // Where you have been
    c.strokeStyle = 'rgba(233,225,204,.28)';
    c.lineWidth = 1.5;
    c.setLineDash([2, 4]);
    c.beginPath();
    for (const f of w.frames) c.lineTo(this.sx(f.you.x), this.sy(f.you.z));
    c.lineTo(X, Y);
    c.stroke();
    c.setLineDash([]);
    // Clouds: every place each sound could be
    const list = [...w.contacts.values()];
    for (const q of list) {
      const b = q.belief,
        on = q.id === this.picked,
        old = clamp((w.t - q.last) / 60, 0, 1),
        s = clamp(60 / this.k, 5, 20);
      // The last few directions it was heard from
      for (const l of q.log.slice(-7)) {
        const age = (w.t - l.t) / 70;
        if (age > 1) continue;
        c.strokeStyle = `rgba(95,216,200,${(1 - age) * 0.3 * (on ? 1.4 : 0.8)})`;
        c.lineWidth = 1;
        const L = Math.hypot(b.mx - l.x, b.mz - l.z) + b.a;
        c.beginPath();
        c.moveTo(this.sx(l.x), this.sy(l.z));
        c.lineTo(this.sx(l.x + Math.sin(l.b) * L), this.sy(l.z - Math.cos(l.b) * L));
        c.stroke();
      }
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = (on ? 0.34 : 0.2) * (1 - old * 0.5) * clamp(s / 11, 0.7, 1.2);
      for (let i = 0; i < b.n; i += 2) c.drawImage(this.blob, this.sx(b.x[i]) - s / 2, this.sy(b.z[i]) - s / 2, s, s);
      c.globalAlpha = 1;
      c.globalCompositeOperation = 'source-over';
      const o = { x: b.mx, z: b.mz, a: b.a, b: b.b, turn: b.turn };
      this.oval(o, 1.5);
      c.strokeStyle = TEAL;
      c.lineWidth = on ? 2 : 1.2;
      c.globalAlpha = on ? 0.95 : 0.55;
      if (old > 0.15) c.setLineDash([5, 5]);
      c.stroke();
      c.setLineDash([]);
      c.globalAlpha = 1;
      const v = Math.hypot(b.mvx, b.mvz),
        px = this.sx(b.mx),
        py = this.sy(b.mz);
      if (b.spread < 420) {
        const h = Math.atan2(b.mvx, -b.mvz);
        if (v > 0.8) {
          c.strokeStyle = TEAL;
          c.lineWidth = 2;
          c.beginPath();
          c.moveTo(px, py);
          c.lineTo(this.sx(b.mx + b.mvx * 60), this.sy(b.mz + b.mvz * 60));
          c.stroke();
        }
        if (q.known) this.ship(px, py, v > 0.8 ? h : 0, q.kind, on ? '#aef5ea' : TEAL);
      }
      const g = Math.max(18, Math.min(60, (b.b * 1.5) / this.k + 12)),
        war = q.kind === 'escort' || q.kind === 'hunter';
      // Something you have not heard for a while keeps its shape, but fades
      this.tag(q.label, px, py, g, on ? '#c9fff6' : old > 0.6 ? 'rgba(95,216,200,.6)' : TEAL, on ? 15 : 14, on ? 0 : war ? 3 : 5);
    }
    // Where the shot would go
    const pick = w.contacts.get(this.picked);
    if (pick && w.left > 0 && !w.result) {
      const a = w.aim(pick);
      if (a.odds > 0.12) {
        c.setLineDash([4, 5]);
        c.strokeStyle = `rgba(233,225,204,${0.3 + a.odds * 0.5})`;
        c.lineWidth = 1.5;
        c.beginPath();
        c.moveTo(X, Y);
        c.lineTo(this.sx(a.x), this.sy(a.z));
        c.stroke();
        c.setLineDash([]);
        c.beginPath();
        c.arc(this.sx(a.x), this.sy(a.z), 5, 0, TAU);
        c.stroke();
      }
    }
    if (w.goto) {
      const gx = this.sx(w.goto.x),
        gy = this.sy(w.goto.z);
      c.strokeStyle = 'rgba(233,225,204,.6)';
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(X, Y);
      c.lineTo(gx, gy);
      c.moveTo(gx - 6, gy - 6);
      c.lineTo(gx + 6, gy + 6);
      c.moveTo(gx + 6, gy - 6);
      c.lineTo(gx - 6, gy + 6);
      c.stroke();
    }
    for (const k of w.torps) {
      if (!k.mine) {
        // Theirs is only heard, so it is only a direction
        const a = bearing(y.x, y.z, k.x, k.z),
          L = Math.hypot(this.w, this.h);
        if (Math.hypot(k.x - y.x, k.z - y.z) > 2600) continue;
        c.strokeStyle = `rgba(255,90,69,${0.55 + 0.35 * Math.sin(now * 8)})`;
        c.lineWidth = 2.5;
        c.setLineDash([10, 7]);
        c.lineDashOffset = now * 60;
        c.beginPath();
        c.moveTo(X + Math.sin(a) * 20, Y - Math.cos(a) * 20);
        c.lineTo(X + Math.sin(a) * L, Y - Math.cos(a) * L);
        c.stroke();
        c.setLineDash([]);
        c.lineDashOffset = 0;
        this.tag('Torpedo', X + Math.sin(a) * 80, Y - Math.cos(a) * 80, 0, '#ff9a88', 15, 1);
        continue;
      }
      const left = (this.eta.get(k.id) ?? 0) - w.t;
      if (left > 0.5) this.tag(`${Math.ceil(left)} s`, this.sx(k.x), this.sy(k.z), 14, BONE, 14, 2);
      const tx = this.sx(k.x),
        ty = this.sy(k.z);
      c.strokeStyle = 'rgba(233,225,204,.5)';
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(this.sx(k.x - Math.sin(k.h) * 190), this.sy(k.z + Math.cos(k.h) * 190));
      c.lineTo(tx, ty);
      c.stroke();
      c.fillStyle = BONE;
      c.beginPath();
      c.arc(tx, ty, 3.4, 0, TAU);
      c.fill();
      if (k.awake) {
        c.strokeStyle = `rgba(233,225,204,${0.5 + 0.4 * Math.sin(now * 9)})`;
        c.beginPath();
        c.arc(tx, ty, 7 + ((now * 14) % 7), 0, TAU);
        c.stroke();
      }
    }
    for (const k of w.decoys)
      if (k.mine) {
        c.strokeStyle = BONE;
        c.globalAlpha = 0.7;
        c.beginPath();
        c.arc(this.sx(k.x), this.sy(k.z), 4 + ((now * 6) % 9), 0, TAU);
        c.stroke();
        c.globalAlpha = 1;
      }
    // Pings spread as rings
    for (const p of w.pings) {
      const age = w.t - p.t;
      if (age > 6) continue;
      if (p.mine) {
        for (const o of [0, 0.35]) {
          const a = age - o;
          if (a < 0) continue;
          c.strokeStyle = `rgba(140,245,230,${(1 - age / 6) * (o ? 0.35 : 0.9)})`;
          c.lineWidth = 2.5;
          c.beginPath();
          c.arc(this.sx(p.x), this.sy(p.z), (a * 900) / this.k, 0, TAU);
          c.stroke();
        }
      }
    }
    // Depth charges on their way down: get out of the circle
    for (const k of w.charges) {
      if (Math.hypot(k.x - y.x, k.z - y.z) > 900) continue;
      const cx = this.sx(k.x),
        cy = this.sy(k.z),
        r = Math.max(7, 58 / this.k);
      c.fillStyle = 'rgba(255,70,50,.16)';
      c.strokeStyle = `rgba(255,90,69,${0.6 + 0.3 * Math.sin(now * 7)})`;
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(cx, cy, r, 0, TAU);
      c.fill();
      c.stroke();
      c.fillStyle = RED;
      c.beginPath();
      c.arc(cx, cy, 2.6, 0, TAU);
      c.fill();
    }
    this.sub(X, Y, y.h, BONE);
    c.strokeStyle = 'rgba(233,225,204,.55)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(X + Math.sin(y.h) * 17, Y - Math.cos(y.h) * 17);
    c.lineTo(X + Math.sin(y.h) * (17 + y.v * 5), Y - Math.cos(y.h) * (17 + y.v * 5));
    c.stroke();
    this.sounds(X, Y, now);
    this.scale();
    this.place([X - 16, Y - 16, X + 16, Y + 16], this.auto);
  }
  /** Every sound that just happened, drawn as an arc on the side it came from. */
  private sounds(X: number, Y: number, now: number) {
    const c = this.c;
    this.arcs = this.arcs.filter((a) => now - a.t < 4.5);
    for (const [i, a] of this.arcs.entries()) {
      const k = (now - a.t) / 4.5,
        r = 40 + (i % 3) * 9,
        m = a.b - Math.PI / 2,
        w = 0.24 + a.size * 0.22;
      c.globalAlpha = 1 - k * k;
      c.strokeStyle = a.color;
      c.lineWidth = 3 + a.size * 4;
      for (const g of [0, 9]) {
        c.beginPath();
        c.arc(X, Y, r + g + k * 9, m - w, m + w);
        c.stroke();
        c.lineWidth *= 0.5;
      }
      // Only the newest of each kind is named
      if (a.text && !this.arcs.slice(i + 1).some((o) => o.text === a.text))
        this.tag(a.text, X + Math.sin(a.b) * (r + 34), Y - Math.cos(a.b) * (r + 34), 0, a.color, 15, 2);
      c.globalAlpha = 1;
    }
  }
  private scale() {
    const c = this.c,
      m = [200, 500, 1000, 2000, 5000].find((v) => v / this.k > 46) ?? 5000,
      l = m / this.k,
      x = this.w - 14 - l,
      y = this.h - 14;
    c.strokeStyle = 'rgba(233,225,204,.6)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(x, y - 4);
    c.lineTo(x, y);
    c.lineTo(x + l, y);
    c.lineTo(x + l, y - 4);
    c.stroke();
    this.text(m < 1000 ? `${m} m` : `${m / 1000} km`, x + l / 2, y - 10, 'rgba(233,225,204,.8)', 12);
  }
  private used: [number, number, number, number][] = [];
  private tags: [number, string, number, number, number, string, number][] = [];
  /** Asks for a name to be written. Low ranks come first. */
  private tag(s: string, x: number, y: number, gap: number, color: string, size: number, rank: number) {
    if (x > -40 && y > -40 && x < this.w + 40 && y < this.h + 40) this.tags.push([rank, s, x, y, gap, color, size]);
  }
  /** Writes every name asked for, most important first, keeping clear of your boat, the figures and the scale. */
  private place(boat: [number, number, number, number], auto = true) {
    this.used = [
      boat,
      [0, 0, this.w, this.top],
      [0, this.h - this.foot, this.w, this.h],
      [this.w - 76, this.h - 34, this.w, this.h],
    ];
    if (!auto) this.used.push([this.w - 58, this.top, this.w, this.top + 58]);
    this.tags.sort((a, b) => a[0] - b[0]);
    for (const [rank, s, x, y, gap, color, size] of this.tags) this.label(s, x, y, gap, color, size, rank === 0);
    this.tags = [];
  }
  /** Writes a name where it does not cover another one; less important names give way. */
  private label(s: string, x: number, y: number, gap: number, color: string, size: number, must: boolean) {
    const c = this.c;
    c.font = `600 ${size * this.big}px "Sofia Sans Condensed", sans-serif`;
    const w = c.measureText(s).width + 8,
      h = size * this.big + 3;
    for (const [dx, dy] of [
      [0, gap],
      [0, -gap],
      [w / 2 + 14, 0],
      [-w / 2 - 14, 0],
      [w / 2 + 10, gap],
      [-w / 2 - 10, -gap],
      [-w / 2 - 10, gap],
      [w / 2 + 10, -gap],
      [0, gap + h],
      [0, -gap - h],
    ]) {
      const X = clamp(x + dx, w / 2 + 2, Math.max(w / 2 + 2, this.w - w / 2 - 2)),
        Y = clamp(y + dy, this.top + h / 2 + 1, this.h - 12 - this.foot),
        r: [number, number, number, number] = [X - w / 2, Y - h / 2, X + w / 2, Y + h / 2];
      if (this.used.some((u) => r[0] < u[2] && r[2] > u[0] && r[1] < u[3] && r[3] > u[1])) continue;
      this.used.push(r);
      this.text(s, X, Y, color, size);
      return;
    }
    if (must) this.text(s, x, clamp(y + gap, this.top + 14, this.h - 12 - this.foot), color, size);
  }
  /** Which contact is under a finger. */
  at(px: number, py: number, w: World) {
    let best = 0,
      least = 26;
    for (const q of w.contacts.values()) {
      const d = Math.hypot(this.sx(q.belief.mx) - px, this.sy(q.belief.mz) - py);
      if (d < least) {
        least = d;
        best = q.id;
      }
    }
    return best;
  }
  // --- The map afterwards: both sides at once
  fitAll(w: World) {
    let a = 1e9,
      b = -1e9,
      c = 1e9,
      d = -1e9;
    const add = (x: number, z: number, r = 200) => {
      a = Math.min(a, x - r);
      b = Math.max(b, x + r);
      c = Math.min(c, z - r);
      d = Math.max(d, z + r);
    };
    for (const f of w.frames) {
      add(f.you.x, f.you.z);
      for (const q of f.boats) if (Math.hypot(q.x - f.you.x, q.z - f.you.z) < 3400) add(q.x, q.z);
    }
    // The bottom edge is kept free for the key
    this.x = (a + b) / 2;
    this.k = clamp(Math.max((b - a) / (this.w - 20), (d - c) / (this.h - 60)), 2, 30);
    this.z = (c + d) / 2 + 20 * this.k;
  }
  replay(w: World, t: number, show: { teal: boolean; red: boolean }) {
    const c = this.c,
      F = w.frames,
      i = clamp(Math.floor(t / 2), 0, F.length - 1),
      f = F[i],
      g = F[Math.min(F.length - 1, i + 1)],
      k = clamp(t / 2 - i, 0, 1),
      kind = new Map(w.boats.map((b) => [b.id, b.kind]));
    this.ground(w);
    this.marks(w, true);
    const track = (get: (q: Frame) => { x: number; z: number } | undefined, color: string, dash: number[]) => {
      c.strokeStyle = color;
      c.setLineDash(dash);
      c.lineWidth = 1.6;
      c.beginPath();
      let on = false;
      for (let j = Math.max(0, i - 400); j <= i; j++) {
        const p = get(F[j]);
        if (!p) {
          on = false;
          continue;
        }
        if (on) c.lineTo(this.sx(p.x), this.sy(p.z));
        else c.moveTo(this.sx(p.x), this.sy(p.z));
        on = true;
      }
      c.stroke();
      c.setLineDash([]);
    };
    for (const b of f.boats) track((q) => q.boats.find((o) => o.id === b.id), 'rgba(255,120,100,.3)', [2, 4]);
    track((q) => q.you, 'rgba(233,225,204,.55)', []);
    const yx = lerp(f.you.x, g.you.x, k),
      yz = lerp(f.you.z, g.you.z, k),
      X = this.sx(yx),
      Y = this.sy(yz);
    c.strokeStyle = 'rgba(240,166,60,.8)';
    c.fillStyle = 'rgba(240,166,60,.05)';
    c.lineWidth = 1.5;
    c.beginPath();
    c.arc(X, Y, Math.max(3, lerp(f.you.far, g.you.far, k) / this.k), 0, TAU);
    c.fill();
    c.stroke();
    if (show.teal)
      for (const q of f.teal) {
        this.oval(q.o, 1.7);
        c.fillStyle = 'rgba(95,216,200,.13)';
        c.fill();
        c.strokeStyle = TEAL;
        c.lineWidth = 1.5;
        c.stroke();
      }
    if (show.red)
      for (const q of f.red) {
        this.oval(q.o, 1.7);
        c.fillStyle = 'rgba(255,70,50,.17)';
        c.fill();
        c.strokeStyle = RED;
        c.lineWidth = 2;
        c.stroke();
        this.tag('They think you are here', this.sx(q.o.x), this.sy(q.o.z), Math.min(70, q.o.b / this.k) + 12, '#ff9a88', 14, 1);
      }
    for (const b of f.boats) {
      const n = g.boats.find((o) => o.id === b.id) ?? b;
      this.ship(
        this.sx(lerp(b.x, n.x, k)),
        this.sy(lerp(b.z, n.z, k)),
        b.h + wrap(n.h - b.h) * k,
        kind.get(b.id) ?? 'freighter',
        kind.get(b.id) === 'raft' ? BONE : RED,
      );
      this.tag(
        NAMES[kind.get(b.id) ?? 'freighter'],
        this.sx(lerp(b.x, n.x, k)),
        this.sy(lerp(b.z, n.z, k)),
        20,
        '#ff9a88',
        13,
        3,
      );
    }
    for (const p of f.torps) {
      c.fillStyle = p.mine ? BONE : RED;
      c.beginPath();
      c.arc(this.sx(p.x), this.sy(p.z), 3.2, 0, TAU);
      c.fill();
    }
    for (const e of w.events) {
      const a = t - e.t;
      if (e.x === undefined || e.z === undefined || a < 0 || a > 14) continue;
      const x = this.sx(e.x),
        y = this.sy(e.z),
        q = a / 14;
      if (e.kind === 'ping' || e.kind === 'foeping') {
        c.strokeStyle = e.kind === 'ping' ? TEAL : RED;
        c.globalAlpha = 1 - q;
        c.lineWidth = 2;
        c.beginPath();
        c.arc(x, y, (a * 320) / this.k, 0, TAU);
        c.stroke();
        c.globalAlpha = 1;
      }
      if (e.kind === 'blast' || e.kind === 'sunk' || e.kind === 'hit') {
        c.globalAlpha = 1 - q;
        c.fillStyle = '#ffb36a';
        c.beginPath();
        c.arc(x, y, 5 + 12 * q, 0, TAU);
        c.fill();
        c.globalAlpha = 1;
      }
    }
    this.sub(X, Y, f.you.h + wrap(g.you.h - f.you.h) * k, BONE);
    this.tag('You', X, Y, 24, BONE, 14, 0);
    this.scale();
    this.top = 0;
    this.foot = 34;
    this.place([X - 12, Y - 12, X + 12, Y + 12]);
  }
}
export const relative = (w: World, x: number, z: number) => bearing(w.you.x, w.you.z, x, z);
