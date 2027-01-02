// The depth column beside the chart: surface, periscope depth, cold line, your boat, the order, and the seabed.
import { clamp } from '../sim/math.ts';
import { SAFE, SCOPE, type World } from '../sim/world.ts';
import { AMBER, BONE, RED } from './chart.ts';

export class Gauge {
  c: CanvasRenderingContext2D;
  w = 0;
  h = 0;
  canvas: HTMLCanvasElement;
  private bed = 0;
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.c = canvas.getContext('2d')!;
  }
  size(w: number, h: number) {
    const d = Math.min(2, devicePixelRatio || 1);
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * d);
    this.canvas.height = Math.round(h * d);
    this.c.setTransform(d, 0, 0, d, 0, 0);
  }
  /** Shallow depths get more room, because small changes matter most there. */
  y(d: number) {
    return 12 + (this.h - 20) * clamp(d / 240, 0, 1) ** 0.82;
  }
  depth(y: number) {
    return clamp((y - 12) / (this.h - 20), 0, 1) ** (1 / 0.82) * 240;
  }
  draw(w: World, real: number) {
    const c = this.c,
      W = this.w,
      H = this.h,
      y = w.you,
      floor = w.sea.floor(y.x, y.z),
      ice = w.sea.ice(y.x, y.z),
      L = w.sea.layerAt(y.x, y.z),
      // The line from behind the boat to ahead of it, so a slope shows
      slope = (k: number) => this.y(w.sea.layerAt(y.x + Math.sin(y.h) * k * 420, y.z - Math.cos(y.h) * k * 420)),
      echo = w.plan.sea.echo;
    this.bed = this.bed ? this.bed + (floor - this.bed) * (1 - Math.exp(-real * 5)) : floor;
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#1b4654');
    g.addColorStop(0.35, '#0d2731');
    g.addColorStop(1, '#040a0e');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    if (L) {
      c.fillStyle = 'rgba(70,120,190,.16)';
      c.beginPath();
      c.moveTo(0, slope(-1));
      c.lineTo(W / 2, this.y(L));
      c.lineTo(W, slope(1));
      c.lineTo(W, H);
      c.lineTo(0, H);
      c.fill();
    }
    if (echo) {
      const a = this.y(echo[0]),
        b = this.y(echo[1]);
      c.fillStyle = 'rgba(95,216,200,.2)';
      c.fillRect(0, a, W, b - a);
      c.strokeStyle = 'rgba(95,216,200,.75)';
      c.lineWidth = 1.5;
      for (const q of [a, b]) {
        c.beginPath();
        c.moveTo(0, q);
        c.lineTo(W, q);
        c.stroke();
      }
    }
    // Rain on the surface
    if (w.squall > 0.02 && !w.plan.sea.ice) {
      c.strokeStyle = `rgba(214,232,236,${0.75 * w.squall})`;
      c.lineWidth = 1;
      c.beginPath();
      for (let i = 0; i < 26; i++) {
        const q = (i * 0.618 + w.t * 0.9 * (1 + (i % 3) * 0.3)) % 1,
          x = ((i * 0.377) % 1) * W;
        c.moveTo(x, q * 22);
        c.lineTo(x - 1.5, q * 22 + 6);
      }
      c.stroke();
    }
    c.fillStyle = 'rgba(210,40,24,.22)';
    c.fillRect(0, this.y(SAFE), W, H);
    c.font = '600 12px "Sofia Sans Condensed", sans-serif';
    c.textBaseline = 'middle';
    c.textAlign = 'right';
    for (let d = 0; d <= 240; d += 25) {
      const v = this.y(d);
      c.fillStyle = 'rgba(233,225,204,.4)';
      c.fillRect(0, v, d % 50 ? 5 : 9, 1);
      if (d % 50 === 0 && d) c.fillText(String(d), W - 5, v);
    }
    if (ice > 0.5) {
      c.fillStyle = '#a9cbd8';
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(W, 0);
      for (let i = 6; i >= 0; i--) c.lineTo((W * i) / 6, this.y(ice) - (i % 2 ? 0 : 4));
      c.fill();
    }
    // Seabed under the boat
    const b = this.y(this.bed);
    c.fillStyle = '#4a4234';
    c.beginPath();
    c.moveTo(0, H);
    for (let i = 0; i <= 8; i++) c.lineTo((W * i) / 8, b + Math.sin(i * 1.9 + y.x * 0.01) * 2.2);
    c.lineTo(W, H);
    c.fill();
    if (L) {
      c.strokeStyle = '#8fc0ff';
      c.setLineDash([5, 4]);
      c.lineWidth = 1.5;
      c.beginPath();
      c.moveTo(0, slope(-1));
      c.lineTo(W / 2, this.y(L));
      c.lineTo(W, slope(1));
      c.stroke();
      c.setLineDash([]);
      c.fillStyle = '#b4d4ff';
      c.textAlign = 'left';
      c.fillText('Cold', 4, this.y(L) + 9);
    }
    if (echo) {
      c.fillStyle = '#a5efe4';
      c.textAlign = 'left';
      c.fillText('Echo', 4, this.y(echo[0]) + 9);
    }
    c.strokeStyle = 'rgba(233,225,204,.55)';
    c.lineWidth = 1;
    c.setLineDash([2, 3]);
    c.beginPath();
    c.moveTo(0, this.y(SCOPE));
    c.lineTo(W, this.y(SCOPE));
    c.stroke();
    c.setLineDash([]);
    // Depth charges sinking nearby
    w.charges.forEach((k, i) => {
      if (Math.hypot(k.x - y.x, k.z - y.z) > 500) return;
      c.fillStyle = RED;
      c.beginPath();
      c.roundRect(W * (0.2 + ((i * 0.37) % 0.65)), this.y(k.depth) - 5, 6, 10, 2);
      c.fill();
    });
    // The order, then the boat itself
    const o = this.y(Math.min(y.wantD, this.bed - 8)),
      p = this.y(y.depth);
    c.strokeStyle = AMBER;
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(W / 2, p);
    c.lineTo(W / 2, o);
    c.stroke();
    c.fillStyle = AMBER;
    c.beginPath();
    c.roundRect(3, o - 5, W - 6, 10, 5);
    c.globalAlpha = 0.9;
    c.fill();
    c.globalAlpha = 1;
    c.fillStyle = '#0a0e10';
    c.fillRect(W / 2 - 7, o - 0.75, 14, 1.5);
    c.fillStyle = y.depth > SAFE ? RED : BONE;
    c.beginPath();
    c.ellipse(W / 2, p, W * 0.36, 4.4, 0, 0, Math.PI * 2);
    c.roundRect(W / 2 - 4, p - 9, 8, 7, 2);
    c.fill();
  }
}
/** How each propeller looks: rows from one beat to the next, and how wide the trace is. The eye can tell them apart before the crew can. */
const BEAT: Record<string, [number, number]> = {
  freighter: [9, 1.5],
  tanker: [13, 1.9],
  flagship: [7, 2.1],
  escort: [3, 0.75],
  trawler: [6, 1.1],
  hunter: [5, 0.5],
  raft: [16, 0.6],
  kestrel: [3, 1],
};
const ROW = 0.3, // seconds at sea for one row
  FOOT = 17;
/** Listening by eye. Every sound against its direction, newest at the top, sliding down. Slow broad bands are traders, quick fine ticks are warships. */
export class Strip {
  c: CanvasRenderingContext2D;
  private keep = document.createElement('canvas');
  private k: CanvasRenderingContext2D;
  private due = 0;
  private row = 0;
  private d = 1;
  w = 0;
  h = 0;
  canvas: HTMLCanvasElement;
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.c = canvas.getContext('2d')!;
    this.k = this.keep.getContext('2d')!;
  }
  size(w: number, h: number) {
    const d = (this.d = Math.min(2, devicePixelRatio || 1)),
      W = Math.max(1, Math.round(w * d)),
      H = Math.max(1, Math.round((h - FOOT) * d));
    this.w = w;
    this.h = h;
    this.canvas.width = W;
    this.canvas.height = Math.round(h * d);
    this.c.setTransform(d, 0, 0, d, 0, 0);
    if (this.keep.width === W && this.keep.height === H) return;
    // What has been heard so far stays when the window changes
    const old = document.createElement('canvas');
    old.width = this.keep.width;
    old.height = this.keep.height;
    old.getContext('2d')!.drawImage(this.keep, 0, 0);
    this.keep.width = W;
    this.keep.height = H;
    if (old.width > 1) this.k.drawImage(old, 0, 0, old.width, old.height, 0, 0, W, old.height);
  }
  clear() {
    this.k.clearRect(0, 0, this.keep.width, this.keep.height);
    this.due = 0;
  }
  flash(b: number, color: string, wide: number) {
    this.k.fillStyle = color;
    this.k.fillRect((this.x(b) - wide / 2) * this.d, 0, wide * this.d, 3 * this.d);
  }
  x(b: number) {
    return ((((b / (Math.PI * 2)) % 1) + 1.5) % 1) * this.w;
  }
  /** The sound nearest to a place on the strip. */
  near(w: World, x: number): number {
    let id = 0,
      best = 34;
    for (const q of w.contacts.values()) {
      const d = Math.abs(this.x(q.b) - x),
        e = Math.min(d, this.w - d);
      if (e < best && w.t - q.last < 60) {
        best = e;
        id = q.id;
      }
    }
    return id;
  }
  draw(w: World, picked = 0) {
    const c = this.c,
      k = this.k,
      W = this.w,
      H = this.h - FOOT,
      d = this.d;
    if (this.due > w.t + 2) this.due = 0;
    for (let n = 0; w.t >= this.due && n < 12; n++) {
      this.due = Math.max(this.due + ROW, w.t - ROW * 11);
      this.row++;
      k.globalCompositeOperation = 'copy';
      k.drawImage(this.keep, 0, 1);
      k.globalCompositeOperation = 'source-over';
      // The sea itself: louder in rough weather, which is what hides everything else
      const sea = clamp((w.ambient - 15) / 20, 0.1, 1);
      for (let i = 0; i < this.keep.width / 9; i++) {
        k.fillStyle = `rgba(95,200,190,${Math.random() ** 2 * 0.42 * sea})`;
        k.fillRect(Math.random() * this.keep.width, 0, (1 + Math.random() * 5) * d, 1);
      }
      for (const q of w.contacts.values()) {
        if (w.t - q.last > 2.5) continue;
        // The Kestrel has one bent blade: two beats and a gap
        const limp = !!w.find(q.id)?.rival,
          [gap, wide] = BEAT[limp ? 'kestrel' : q.kind] ?? [6, 1],
          on = limp && this.row % 12 > 6 ? 0 : Math.cos((this.row / gap) * Math.PI * 2) * 0.5 + 0.5,
          a = clamp(0.3 + q.q / 24, 0.3, 1) * (0.22 + 0.78 * on ** 1.6),
          s = clamp((3 + q.q * 0.22) * wide, 2, 22) * d,
          x = this.x(q.b + (Math.random() - 0.5) * q.sd * 0.5) * d;
        for (const [f, g] of [
          [2.6, 0.2],
          [1, 0.95],
        ]) {
          k.fillStyle = q.id === picked ? `rgba(226,255,250,${a * g})` : `rgba(82,216,200,${a * g})`;
          k.fillRect(x - (s * f) / 2, 0, s * f, 1);
        }
      }
    }
    c.fillStyle = '#03100f';
    c.fillRect(0, 0, W, this.h);
    c.drawImage(this.keep, 0, 0, W, H);
    // Older sounds sink into the dark
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0.35, 'rgba(3,16,15,0)');
    g.addColorStop(1, 'rgba(3,16,15,.8)');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    c.fillStyle = '#0b0a09';
    c.fillRect(0, H, W, FOOT);
    c.font = '600 12.5px "Sofia Sans Condensed", sans-serif';
    c.textBaseline = 'middle';
    for (let i = 0; i <= 8; i++) {
      const x = (i / 8) * W;
      c.fillStyle = `rgba(233,225,204,${i % 2 ? 0.05 : 0.13})`;
      c.fillRect(x, 0, 1, H);
      if (i % 2) continue;
      c.fillStyle = 'rgba(233,225,204,.82)';
      c.textAlign = i === 0 ? 'left' : i === 8 ? 'right' : 'center';
      c.fillText(['South', 'West', 'North', 'East', 'South'][i / 2], x + (i === 0 ? 5 : i === 8 ? -5 : 0), H + FOOT / 2 + 1);
    }
    // Names under the newest sounds, where there is room for them
    const used: [number, number][] = [];
    if (H > 44)
      for (const q of [...w.contacts.values()].sort((a, b) => +(b.id === picked) - +(a.id === picked) || b.q - a.q)) {
        if (w.t - q.last > 4) continue;
        const wide = c.measureText(q.label).width + 10,
          x = clamp(this.x(q.b), wide / 2 + 2, W - wide / 2 - 2);
        if (used.some(([a, b]) => Math.abs(a - x) < (b + wide) / 2 + 3)) continue;
        used.push([x, wide]);
        c.fillStyle = 'rgba(2,10,10,.78)';
        c.beginPath();
        c.roundRect(x - wide / 2, H - 19, wide, 16, 4);
        c.fill();
        c.fillStyle = q.id === picked ? '#f2fffc' : '#8fe8db';
        c.textAlign = 'center';
        c.fillText(q.label, x, H - 10.5);
      }
    const h = this.x(w.you.h);
    c.fillStyle = BONE;
    c.beginPath();
    c.moveTo(h, H + 1);
    c.lineTo(h - 6, H - 7);
    c.lineTo(h + 6, H - 7);
    c.fill();
  }
}
