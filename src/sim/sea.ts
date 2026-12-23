// The water: how deep it is, where the cold layer lies, and what can be hidden behind.
import { clamp, lerp, noise, smooth } from './math.ts';

export interface Hill {
  x: number;
  z: number;
  r: number;
  /** Depth of its top. */ top: number;
  /** Stretches it into a ridge: length and direction. */ long?: number;
  turn?: number;
}
export interface Wreck {
  x: number;
  z: number;
  turn: number;
  big?: boolean;
}
export interface SeaPlan {
  /** Half the width of the area. */ size: number;
  floor: number;
  rough: number;
  seed: number;
  /** Depth of the cold layer; 0 when there is none. */ layer: number;
  hills?: Hill[];
  wrecks?: Wreck[];
  /** Sea noise in the background: 20 calm, 30 storm. */ ambient: number;
  /** Ice overhead, with openings. */ ice?: { holes: { x: number; z: number; r: number }[] };
  rain?: number;
  fog?: number;
  moon?: number;
}
export class Sea {
  plan: SeaPlan;
  constructor(p: SeaPlan) {
    this.plan = p;
  }
  /** Depth of the seabed. */
  floor(x: number, z: number): number {
    const p = this.plan;
    let d =
      p.floor +
      (noise(x / 900, z / 900, p.seed) - 0.5) * p.rough * 1.6 +
      (noise(x / 260, z / 260, p.seed + 1) - 0.5) * p.rough * 0.6 +
      (noise(x / 70, z / 70, p.seed + 2) - 0.5) * p.rough * 0.14;
    for (const h of p.hills ?? []) {
      let u = x - h.x,
        v = z - h.z;
      if (h.long) {
        const c = Math.cos(h.turn ?? 0),
          s = Math.sin(h.turn ?? 0),
          a = u * s - v * c,
          b = u * c + v * s,
          l = h.long / 2;
        u = Math.max(0, Math.abs(a) - l);
        v = b;
      }
      const q = Math.hypot(u, v) / h.r;
      if (q < 1) d = lerp(d, Math.min(d, h.top + (noise(x / 90, z / 90, p.seed + 5) - 0.5) * 26), smooth(1, 0.25, q));
    }
    return Math.max(18, d);
  }
  /** How far the ice hangs down, or 0 in open water. */
  ice(x: number, z: number): number {
    const i = this.plan.ice;
    if (!i) return 0;
    let k = 1;
    for (const h of i.holes) k = Math.min(k, smooth(h.r * 0.8, h.r * 1.15, Math.hypot(x - h.x, z - h.z)));
    if (k <= 0) return 0;
    return (
      k * (4 + 34 * clamp(noise(x / 150, z / 150, this.plan.seed + 9) * 1.7 - 0.72, 0, 1) ** 1.4 + 3 * noise(x / 40, z / 40, 3))
    );
  }
  /** Whether the seabed or thick ice stands between two places. */
  blocked(ax: number, ad: number, az: number, bx: number, bd: number, bz: number): boolean {
    const r = Math.hypot(bx - ax, bz - az),
      n = clamp(Math.ceil(r / 110), 2, 40);
    for (let i = 1; i < n; i++) {
      const k = i / n,
        x = lerp(ax, bx, k),
        z = lerp(az, bz, k),
        d = lerp(ad, bd, k);
      if (this.floor(x, z) < d - 1) return true;
      if (this.plan.ice && this.ice(x, z) > d + 9) return true;
    }
    return false;
  }
  /** Whether the cold layer lies between two depths. */
  layered(a: number, b: number): boolean {
    const l = this.plan.layer;
    return l > 0 && a < l !== b < l;
  }
  /** Nearest wreck closer than `r`. */
  wreck(x: number, z: number, r = 90): Wreck | null {
    for (const w of this.plan.wrecks ?? []) if (Math.hypot(w.x - x, w.z - z) < r) return w;
    return null;
  }
}
