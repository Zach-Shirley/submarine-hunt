// Captain Ravn of the Kestrel. Ravn learns how you behave, but only from what enemy crews really noticed:
// echoes that found you after an attack, and decoys they heard. Nothing here is told your true position.

/** Counts of what you did each time they could tell. */
export interface Habits {
  left: number;
  right: number;
  deeper: number;
  shallower: number;
  /** Found below the cold line, and above it. */ below: number;
  above: number;
  decoys: number;
}
export const noHabits = (): Habits => ({ left: 0, right: 0, deeper: 0, shallower: 0, below: 0, above: 0, decoys: 0 });
export type TrickId = 'turn' | 'depth' | 'low' | 'decoy';
export interface Trick {
  id: TrickId;
  /** -1 or 1 for a side or a depth. */ way: number;
  /** What Ravn noticed. */ saw: string;
  /** What Ravn does about it. */ does: string;
  /** What to do instead. */ so: string;
}
/** What Ravn has worked out. It takes at least two of the same thing, and clearly more than the opposite. */
export function tricks(h: Habits): Trick[] {
  const out: Trick[] = [],
    lean = (a: number, b: number) => (a >= 2 && a > b * 1.8 ? 1 : b >= 2 && b > a * 1.8 ? -1 : 0),
    t = lean(h.right, h.left),
    d = lean(h.deeper, h.shallower);
  if (t) {
    const s = t > 0 ? 'right' : 'left';
    out.push({
      id: 'turn',
      way: t,
      saw: `You turn ${s} when attacked.`,
      does: `Drops charges to your ${s}.`,
      so: `Turn ${t > 0 ? 'left' : 'right'}.`,
    });
  }
  if (d)
    out.push({
      id: 'depth',
      way: d,
      saw: `You go ${d > 0 ? 'deeper' : 'shallower'} when attacked.`,
      does: `Sets charges ${d > 0 ? 'deeper' : 'shallower'}.`,
      so: d > 0 ? 'Come up instead.' : 'Go down instead.',
    });
  if (h.below >= 3 && h.below > h.above * 1.5)
    out.push({
      id: 'low',
      way: 1,
      saw: 'You hide below the cold line.',
      does: 'Lowers a sonar through it.',
      so: 'The line hides you less from the Kestrel. Keep your distance, or lie still on the seabed.',
    });
  if (h.decoys >= 2)
    out.push({ id: 'decoy', way: 1, saw: 'You drop decoys.', does: 'Ignores them.', so: 'Decoys still fool the other ships.' });
  return out;
}
/** Watches the gap between where an attack was aimed and where you were found next. */
export class Watch {
  habits = noHabits();
  private aim: { t: number; x: number; z: number; vx: number; vz: number; depth: number; sure: boolean } | null = null;
  private foundAt = -99;
  private decoyAt = -99;
  /** An attack was made at this guess. */
  attack(t: number, b: { mx: number; mz: number; mvx: number; mvz: number }, depth: number, sure: boolean) {
    if (!this.aim || t - this.aim.t > 25) this.aim = { t, x: b.mx, z: b.mz, vx: b.mvx, vz: b.mvz, depth, sure };
  }
  /** An echo found the boat here. */
  found(t: number, x: number, z: number, depth: number, layer: number) {
    if (t - this.foundAt > 20) {
      this.foundAt = t;
      if (layer) this.habits[depth > layer ? 'below' : 'above']++;
    }
    const a = this.aim;
    if (!a || t - a.t < 9) return;
    this.aim = null;
    const s = t - a.t,
      v = Math.hypot(a.vx, a.vz);
    if (s > 80) return;
    if (v > 1) {
      // To the right of the line they expected, or to the left
      const side = ((x - a.x - a.vx * s) * -a.vz + (z - a.z - a.vz * s) * a.vx) / v;
      if (Math.abs(side) > 45) this.habits[side > 0 ? 'right' : 'left']++;
    }
    if (a.sure && Math.abs(depth - a.depth) > 16) this.habits[depth > a.depth ? 'deeper' : 'shallower']++;
  }
  decoy(t: number) {
    if (t - this.decoyAt < 40) return;
    this.decoyAt = t;
    this.habits.decoys++;
  }
}
/** Old habits count for less, so changing your ways works. */
export function learn(old: Habits, now: Habits): Habits {
  const h = noHabits();
  for (const k of Object.keys(h) as (keyof Habits)[]) h[k] = Math.round((old[k] * 0.7 + now[k]) * 100) / 100;
  return h;
}
