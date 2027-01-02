// One set of rules for who can hear whom. You and the enemy are both judged by it.
import { clamp } from './math.ts';
import type { Sea } from './sea.ts';

/** Loudness of each kind of vessel, 100 m away: when still, and more for each metre a second. */
export const VOICES = {
  sub: { still: 20, pace: 2.7, self: 8, selfPace: 2.7, ears: 14 },
  hunter: { still: 20, pace: 2.7, self: 8, selfPace: 2.7, ears: 14 },
  escort: { still: 26, pace: 2.9, self: 10, selfPace: 2, ears: 11 },
  flagship: { still: 52, pace: 1.6, self: 30, selfPace: 2, ears: 0 },
  freighter: { still: 50, pace: 1.7, self: 34, selfPace: 2, ears: -4 },
  tanker: { still: 52, pace: 1.6, self: 34, selfPace: 2, ears: -4 },
  trawler: { still: 40, pace: 2, self: 24, selfPace: 2, ears: 6 },
  torpedo: { still: 58, pace: 0, self: 30, selfPace: 0, ears: 0 },
  decoy: { still: 57, pace: 0, self: 30, selfPace: 0, ears: 0 },
  raft: { still: 39, pace: 0, self: 0, selfPace: 0, ears: -99 },
} as const;
export type Voice = keyof typeof VOICES;
/** What the cold layer and solid ground take away from a sound. */
export const LAYER = 13,
  WALL = 26,
  PING = 88,
  LAUNCH = 52,
  ECHO = 5,
  BLAST = 96;
export const loud = (k: Voice, v: number, extra = 0) => VOICES[k].still + VOICES[k].pace * Math.abs(v) + extra;
/** How much a sound fades over a distance. */
export const fade = (r: number) => 20 * Math.log10(Math.max(r, 20) / 100) + r * 0.0015;
export const mix = (a: number, b: number) => 10 * Math.log10(10 ** (a / 10) + 10 ** (b / 10));
export interface Ear {
  kind: Voice;
  x: number;
  z: number;
  depth: number;
  v: number;
  /** Difficulty and gear. */ sharp?: number;
  /** Has a sonar hanging below the cold layer. */ low?: boolean;
}
/** How far a sound stands above everything else a listener hears. Above 0 it can be noticed. */
export function excess(sea: Sea, e: Ear, x: number, z: number, depth: number, level: number, ambient: number): number {
  const v = VOICES[e.kind],
    r = Math.hypot(x - e.x, z - e.z, depth - e.depth);
  let q = level - fade(r) - mix(ambient, v.self + v.selfPace * Math.abs(e.v)) + v.ears + (e.sharp ?? 0);
  if (sea.echoes(e.depth)) q += ECHO;
  if (sea.echoes(depth)) q += ECHO;
  if (q < 0) return q;
  if (sea.layered(depth, e.depth, x, z, e.x, e.z)) q -= e.low ? LAYER * 0.35 : LAYER;
  if (q > 0 && sea.blocked(e.x, e.depth, e.z, x, depth, z)) q -= WALL;
  return q;
}
/** Distance at which a sound could just be noticed in open water. */
export function reach(level: number, kind: Voice, v: number, ambient: number, sharp = 0, layer = false): number {
  const k = VOICES[kind],
    room = level - mix(ambient, k.self + k.selfPace * v) + k.ears + sharp - (layer ? LAYER : 0);
  if (room <= fade(20)) return 0;
  let a = 20,
    b = 20000;
  for (let i = 0; i < 22; i++) {
    const m = (a + b) / 2;
    if (fade(m) < room) a = m;
    else b = m;
  }
  return a;
}
/** How wrong a direction may be, in radians: small for loud sounds, large for faint ones. */
export const blur = (q: number) => (1.1 + 9 * Math.exp(-Math.max(0, q) / 7)) * (Math.PI / 180);
/** How far a ping can find something. */
export function echoReach(
  sea: Sea,
  by: { x: number; z: number; depth: number },
  to: { x: number; z: number; depth: number; h: number; v: number; small: boolean },
  base: number,
  low = false,
): { r: number; hid: string } {
  let r = base,
    hid = '';
  const cut = (k: number, why: string) => {
    r *= k;
    if (k < 0.7) hid = why;
  };
  if (sea.layered(by.depth, to.depth, by.x, by.z, to.x, to.z)) cut(low ? 0.75 : to.small ? 0.36 : 0.6, 'the cold layer');
  if (to.small) {
    const up = sea.floor(to.x, to.z) - to.depth;
    if (up < 14 && Math.abs(to.v) < 1.2) cut(0.26, 'the seabed');
    else if (up < 26) cut(0.62, 'the seabed');
    if (sea.wreck(to.x, to.z) && Math.abs(to.v) < 2) cut(0.4, 'the wreck');
    if (sea.plan.ice && to.depth - sea.ice(to.x, to.z) < 22 && sea.ice(to.x, to.z) > 3) cut(0.5, 'the ice');
    const side = Math.abs(Math.sin(Math.atan2(to.x - by.x, by.z - to.z) - to.h));
    cut(0.76 + 0.24 * side, '');
  }
  if (sea.blocked(by.x, by.depth, by.z, to.x, to.depth, to.z)) return { r: 0, hid: 'high ground' };
  return { r, hid };
}
/** The chance that a ping finds something. A ship's sonar looks outwards, so it cannot see what is almost straight below it: `under` is how deep that is. */
export const echoOdds = (r: number, best: number, under = 0) =>
  best <= 0 || r < under * 0.9 ? 0 : clamp(1.3 - r / best, 0, 0.9);
