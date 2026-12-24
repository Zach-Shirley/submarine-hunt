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
      L = w.plan.sea.layer;
    this.bed = this.bed ? this.bed + (floor - this.bed) * (1 - Math.exp(-real * 5)) : floor;
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#1b4654');
    g.addColorStop(0.35, '#0d2731');
    g.addColorStop(1, '#040a0e');
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    if (L) {
      c.fillStyle = 'rgba(70,120,190,.16)';
      c.fillRect(0, this.y(L), W, H);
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
      c.moveTo(0, this.y(L));
      c.lineTo(W, this.y(L));
      c.stroke();
      c.setLineDash([]);
      c.fillStyle = '#b4d4ff';
      c.textAlign = 'left';
      c.fillText('Cold', 4, this.y(L) + 9);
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
/** Every sound against its direction, newest at the top, sliding down over half a minute. */
export class Strip {
  c: CanvasRenderingContext2D;
  private keep = document.createElement('canvas');
  private k: CanvasRenderingContext2D;
  private due = 0;
  w = 0;
  h = 0;
  canvas: HTMLCanvasElement;
  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.c = canvas.getContext('2d')!;
    this.k = this.keep.getContext('2d')!;
  }
  size(w: number, h: number) {
    const d = Math.min(2, devicePixelRatio || 1);
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * d);
    this.canvas.height = Math.round(h * d);
    this.c.setTransform(d, 0, 0, d, 0, 0);
    this.keep.width = Math.max(1, Math.round(w));
    this.keep.height = Math.max(1, Math.round(h));
  }
  clear() {
    this.k.clearRect(0, 0, this.w, this.h);
    this.due = 0;
  }
  flash(b: number, color: string, wide: number) {
    this.k.fillStyle = color;
    this.k.fillRect(this.x(b) - wide / 2, 0, wide, 3);
  }
  x(b: number) {
    return ((((b / (Math.PI * 2)) % 1) + 1.5) % 1) * this.w;
  }
  draw(w: World) {
    const c = this.c,
      k = this.k,
      W = this.w,
      H = this.h;
    if (w.t >= this.due) {
      this.due = w.t + 0.7;
      k.globalCompositeOperation = 'copy';
      k.drawImage(this.keep, 0, 1);
      k.globalCompositeOperation = 'source-over';
      for (let i = 0; i < W / 26; i++) {
        k.fillStyle = `rgba(95,216,200,${Math.random() * 0.13})`;
        k.fillRect(Math.random() * W, 0, 2 + Math.random() * 8, 1);
      }
      for (const q of w.contacts.values()) {
        if (w.t - q.last > 2.5) continue;
        const a = clamp(0.25 + q.q / 30, 0.25, 1),
          s = clamp((q.sd / 6.28) * W * 1.6, 2, 26);
        k.fillStyle = `rgba(150,255,236,${a})`;
        k.fillRect(this.x(q.b) - s / 2, 0, s, 1);
      }
    }
    c.fillStyle = '#04100f';
    c.fillRect(0, 0, W, H);
    c.drawImage(this.keep, 0, 0, W, H);
    c.font = '600 12px "Sofia Sans Condensed", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'bottom';
    ['South', 'West', 'North', 'East', 'South'].forEach((s, i) => {
      const x = (i / 4) * W;
      c.fillStyle = 'rgba(233,225,204,.16)';
      c.fillRect(x, 0, 1, H);
      c.fillStyle = 'rgba(233,225,204,.7)';
      c.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center';
      c.fillText(s, x + (i === 0 ? 4 : i === 4 ? -4 : 0), H - 2);
    });
    const h = this.x(w.you.h);
    c.fillStyle = BONE;
    c.beginPath();
    c.moveTo(h, 7);
    c.lineTo(h - 5, 0);
    c.lineTo(h + 5, 0);
    c.fill();
  }
}
