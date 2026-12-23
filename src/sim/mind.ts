// What an enemy crew knows. Surface ships share one mind by radio; an enemy submarine has its own.
// Nothing here reads your true position: it is only ever told what was heard, seen or found by a ping.
import { Belief } from './belief.ts';
import { clamp, gauss, type Rng } from './math.ts';
import { fade } from './sound.ts';

export class Mind {
  who: number;
  belief: Belief | null = null;
  notice = 0;
  /** 0 calm, 1 suspicious, 2 certain that a submarine is here. */ alarm = 0;
  last = -999;
  firm = -999;
  depth = 60;
  depthSure = 60;
  need: number;
  told = -999;
  private r: Rng;
  constructor(who: number, r: Rng, need: number) {
    this.who = who;
    this.r = r;
    this.need = need;
  }
  /** Something was heard. `received` is how loud it arrived; the crew guesses the distance from that. Returns true when it is new. */
  hear(t: number, dt: number, x: number, z: number, b: number, sd: number, q: number, received: number, known = 0): boolean {
    const guess = known || 37,
      room = guess - received;
    let far = 100;
    while (far < 8000 && fade(far) < room) far *= 1.08;
    if (!this.belief) {
      this.notice += known ? 99 : dt * clamp(0.35 + q / 9, 0.35, 1.6);
      if (this.notice < this.need) return false;
      this.belief = new Belief(this.r, 14);
      this.belief.fromBearing(x, z, b, sd, far * Math.exp(gauss(this.r) * (known ? 0.08 : 0.2)), known ? 0.16 : 0.5, 4);
      this.last = t;
      this.alarm = Math.max(this.alarm, known ? 2 : 1);
      this.depthSure = 70;
      return true;
    }
    this.belief.direction(x, z, b, sd, far);
    if (known) this.alarm = 2;
    this.last = t;
    return false;
  }
  /** Seen, or found by a ping. */
  find(t: number, x: number, z: number, sd: number, depth: number, sure: number): boolean {
    const fresh = !this.belief || t - this.firm > 60;
    if (!this.belief) {
      this.belief = new Belief(this.r, 14);
      this.belief.fromFix(x, z, sd, 4);
    } else this.belief.fix(x, z, sd);
    this.alarm = 2;
    this.last = this.firm = t;
    if (sure < 40) {
      this.depth = Math.max(8, depth + gauss(this.r) * sure);
      this.depthSure = sure;
    }
    return fresh;
  }
  /** Time passes. Returns true when they give up. */
  tick(t: number, dt: number): boolean {
    this.notice = Math.max(0, this.notice - dt * 0.12);
    const b = this.belief;
    if (!b) return false;
    b.drift(dt, 0.35);
    b.sum();
    this.depthSure = Math.min(70, this.depthSure + dt * 0.7);
    if (t - this.last > 120 || (b.spread > 1100 && t - this.last > 40)) {
      this.belief = null;
      this.notice = 0;
      this.alarm = Math.min(this.alarm, 1);
      return true;
    }
    return false;
  }
}
