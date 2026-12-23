// What one side thinks about where something is: a cloud of guesses.
// Directions squeeze it, time spreads it, and a ping that finds nothing rubs part of it out.
import { TAU, bearing, clamp, gauss, wrap, type Rng } from './math.ts';

export const GUESSES = 480;
export class Belief {
  n = GUESSES;
  x = new Float32Array(this.n);
  z = new Float32Array(this.n);
  vx = new Float32Array(this.n);
  vz = new Float32Array(this.n);
  w = new Float32Array(this.n).fill(1 / this.n);
  /** Middle, speed and spread of the cloud. */ mx = 0;
  mz = 0;
  mvx = 0;
  mvz = 0;
  spread = 9999;
  /** The cloud as an oval: long half, short half, direction. */ a = 0;
  b = 0;
  turn = 0;
  private r: Rng;
  top: number;
  /** Seconds this cloud has existed, and the last two times something was placed exactly. */ private age = 0;
  private seen: { t: number; x: number; z: number; sd: number } | null = null;
  constructor(r: Rng, top: number) {
    this.r = r;
    this.top = top;
  }
  /** Starts from one direction and a rough guess of the distance. */
  fromBearing(ox: number, oz: number, b: number, sd: number, far: number, unsure: number, pace: number) {
    for (let i = 0; i < this.n; i++) {
      const q = b + gauss(this.r) * sd,
        d = clamp(far * Math.exp(gauss(this.r) * unsure), 60, 9000);
      this.x[i] = ox + Math.sin(q) * d;
      this.z[i] = oz - Math.cos(q) * d;
      this.steer(i, pace);
    }
    this.w.fill(1 / this.n);
    this.sum();
  }
  /** Starts from a known place. */
  fromFix(x: number, z: number, sd: number, pace: number) {
    for (let i = 0; i < this.n; i++) {
      this.x[i] = x + gauss(this.r) * sd;
      this.z[i] = z + gauss(this.r) * sd;
      this.steer(i, pace);
    }
    this.w.fill(1 / this.n);
    this.sum();
  }
  private steer(i: number, pace: number) {
    const h = this.r() * TAU,
      v = Math.min(this.top, Math.abs(pace + gauss(this.r) * (0.6 + pace * 0.35)));
    this.vx[i] = Math.sin(h) * v;
    this.vz[i] = -Math.cos(h) * v;
  }
  /** Moves every guess on; `wander` is how freely the thing may change course. */
  drift(dt: number, wander: number) {
    const k = wander * Math.sqrt(dt);
    this.age += dt;
    for (let i = 0; i < this.n; i++) {
      this.vx[i] += gauss(this.r) * k;
      this.vz[i] += gauss(this.r) * k;
      const v = Math.hypot(this.vx[i], this.vz[i]);
      if (v > this.top) {
        this.vx[i] *= this.top / v;
        this.vz[i] *= this.top / v;
      }
      this.x[i] += this.vx[i] * dt;
      this.z[i] += this.vz[i] * dt;
    }
  }
  direction(ox: number, oz: number, b: number, sd: number, far: number) {
    let t = 0;
    const k = 0.5 / (sd * sd);
    for (let i = 0; i < this.n; i++) {
      const d = wrap(bearing(ox, oz, this.x[i], this.z[i]) - b);
      t += this.w[i] *= Math.exp(-d * d * k) + 0.008;
    }
    if (t < 0.03) {
      // Nothing in the cloud fits any more: start again along the new direction, as far off as it sounds
      this.fromBearing(ox, oz, b, sd, far, 0.4, Math.hypot(this.mvx, this.mvz));
      return;
    }
    this.even(t);
  }
  fix(x: number, z: number, sd: number) {
    let t = 0;
    const k = 0.5 / (sd * sd);
    for (let i = 0; i < this.n; i++) t += this.w[i] *= Math.exp(-((this.x[i] - x) ** 2 + (this.z[i] - z) ** 2) * k) + 1e-5;
    if (t < 0.02) this.fromFix(x, z, sd, Math.hypot(this.mvx, this.mvz));
    else this.even(t);
    this.course(x, z, sd);
  }
  /** Two exact places a short time apart give a course and a speed. Turning in between spoils the sum. */
  private course(x: number, z: number, sd: number) {
    const p = this.seen,
      gap = p ? this.age - p.t : 0;
    if (p && gap < 3) return;
    this.seen = { t: this.age, x, z, sd };
    if (!p || gap > 50) return;
    const vx = (x - p.x) / gap,
      vz = (z - p.z) / gap,
      e = Math.hypot(sd, p.sd) / gap;
    if (e > 5 || Math.hypot(vx, vz) > this.top + e * 2) return;
    // Most guesses take the new course; the rest keep the old ones, in case it was a turn
    for (let i = 0; i < this.n; i++) {
      if (this.r() > 0.75) continue;
      this.vx[i] = vx + gauss(this.r) * (e + 0.5);
      this.vz[i] = vz + gauss(this.r) * (e + 0.5);
    }
    this.sum();
  }
  /** A search that found nothing: `odds` says how surely it would have found something at each place. */
  empty(odds: (x: number, z: number) => number) {
    let t = 0;
    for (let i = 0; i < this.n; i++) t += this.w[i] *= 1 - 0.9 * odds(this.x[i], this.z[i]);
    this.even(t);
  }
  private even(t: number) {
    let e = 0;
    for (let i = 0; i < this.n; i++) {
      this.w[i] /= t;
      e += this.w[i] * this.w[i];
    }
    if (1 / e < this.n * 0.5) this.renew();
    this.sum();
  }
  private renew() {
    const n = this.n,
      { x, z, vx, vz, w } = this,
      X = x.slice(),
      Z = z.slice(),
      VX = vx.slice(),
      VZ = vz.slice();
    this.sum();
    const j = Math.min(60, this.b * 0.16 + 2),
      l = Math.min(400, this.a * 0.16),
      cs = Math.cos(this.turn),
      sn = Math.sin(this.turn);
    let c = w[0],
      k = 0;
    const u = this.r() / n;
    for (let i = 0; i < n; i++) {
      while (u + i / n > c && k < n - 1) c += w[++k];
      const e = gauss(this.r) * l;
      x[i] = X[k] + gauss(this.r) * j + e * cs;
      z[i] = Z[k] + gauss(this.r) * j + e * sn;
      vx[i] = VX[k] + gauss(this.r) * 0.2;
      vz[i] = VZ[k] + gauss(this.r) * 0.2;
    }
    w.fill(1 / n);
  }
  sum() {
    let mx = 0,
      mz = 0,
      vx = 0,
      vz = 0;
    const n = this.n;
    for (let i = 0; i < n; i++) {
      const w = this.w[i];
      mx += w * this.x[i];
      mz += w * this.z[i];
      vx += w * this.vx[i];
      vz += w * this.vz[i];
    }
    let xx = 0,
      zz = 0,
      xz = 0;
    for (let i = 0; i < n; i++) {
      const w = this.w[i],
        a = this.x[i] - mx,
        b = this.z[i] - mz;
      xx += w * a * a;
      zz += w * b * b;
      xz += w * a * b;
    }
    this.mx = mx;
    this.mz = mz;
    this.mvx = vx;
    this.mvz = vz;
    this.spread = Math.sqrt(xx + zz);
    const m = (xx + zz) / 2,
      q = Math.hypot((xx - zz) / 2, xz);
    this.a = Math.sqrt(m + q);
    this.b = Math.sqrt(Math.max(1, m - q));
    this.turn = Math.atan2(2 * xz, xx - zz) / 2;
  }
  /** One guess, picked by how likely it is. */
  pick(): number {
    let u = this.r(),
      i = 0;
    while (i < this.n - 1 && (u -= this.w[i]) > 0) i++;
    return i;
  }
}
