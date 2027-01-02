import type { Belief } from './belief.ts';
import type { Habits } from './rival.ts';
import type { SeaPlan } from './sea.ts';

export type Kind = 'sub' | 'hunter' | 'escort' | 'flagship' | 'freighter' | 'tanker' | 'trawler' | 'raft';
export type LevelId = 'easy' | 'standard' | 'hard';
export interface Level {
  id: LevelId;
  name: string;
  note: string;
  /** Added to enemy hearing. */ ears: number;
  /** How hard hits land on you. */ hurt: number;
  /** Decoys each escort carries. */ decoys: number;
  /** Seconds of noise before they are sure they heard something. */ notice: number;
  /** Extra torpedoes for you. */ extra: number;
  /** Most warships that can be called in to help. */ help: number;
  /** Depth charges each warship carries. */ charges: number;
}
export const LEVELS: Record<LevelId, Level> = {
  easy: {
    id: 'easy',
    name: 'Easy',
    note: 'Enemy hearing is weaker, hits do about half the damage, their ships carry no decoys, and you get two spare torpedoes. Careless pinging brings one extra warship.',
    ears: -5,
    hurt: 0.5,
    decoys: 0,
    notice: 4,
    extra: 2,
    help: 1,
    charges: 16,
  },
  standard: {
    id: 'standard',
    name: 'Standard',
    note: 'Both sides play by the same rules. Their ships carry one decoy each. Careless pinging brings up to three extra warships.',
    ears: 0,
    hurt: 1,
    decoys: 1,
    notice: 2.5,
    extra: 0,
    help: 3,
    charges: 26,
  },
  hard: {
    id: 'hard',
    name: 'Hard',
    note: 'Enemy hearing is sharper, hits do half as much damage again, and their ships carry two decoys each. Careless pinging brings up to four extra warships.',
    ears: 3,
    hurt: 1.5,
    decoys: 2,
    notice: 1.5,
    extra: 0,
    help: 4,
    charges: 32,
  },
};
/** What the boat and its crew bring into a mission. Everything is plain unless a long patrol says otherwise. */
export interface Fit {
  hull: number;
  /** Exact numbers aboard, or -1 for what the mission gives. */ torps: number;
  decoys: number;
  /** Better hearing. */ ears: number;
  /** Seconds to load a tube. */ reload: number;
  /** Added to your noise. */ hush: number;
  /** How much tighter you turn. */ turn: number;
  /** Seconds of listening to name a sound. */ names: number;
  /** Hull mended each minute while slow and left alone. */ mend: number;
  /** How much of the noise of a damaged hull is left. */ rattle: number;
  habits: Habits | null;
}
export const PLAIN: Fit = {
  hull: 100,
  torps: -1,
  decoys: -1,
  ears: 0,
  reload: 26,
  hush: 0,
  turn: 1,
  names: 7,
  mend: 0,
  rattle: 1,
  habits: null,
};
export interface Boat {
  id: number;
  kind: Kind;
  name: string;
  foe: boolean;
  x: number;
  z: number;
  depth: number;
  h: number;
  v: number;
  wantH: number;
  wantV: number;
  wantD: number;
  /** Hits left, or hull out of 100 for your boat. */ hull: number;
  /** When it sank. */ sunk: number;
  gone: boolean;
  route: { x: number; z: number }[];
  leg: number;
  pace: number;
  loop: boolean;
  ward: number;
  /** Its place in the hunt: 0 is nearest to the guess. */ role: number;
  off: [number, number];
  pings: number;
  nextPing: number;
  decoys: number;
  charges: number;
  torps: number;
  sharp: number;
  phase: string;
  until: number;
  gx: number;
  gz: number;
  target: boolean;
  hunting: boolean;
  flee: number;
  /** The Kestrel. */ rival: boolean;
  /** Hit and sailing home: out of the fight. */ retired: boolean;
  /** Retires when beaten, to come back later. */ slips: boolean;
  /** Drawn as something else. */ look?: Kind;
}
export interface Contact {
  id: number;
  kind: Kind;
  /** What the crew calls it: "Ship 1". */ label: string;
  known: boolean;
  belief: Belief;
  q: number;
  trend: number;
  b: number;
  sd: number;
  first: number;
  last: number;
  heard: number;
  log: { t: number; x: number; z: number; b: number }[];
  /** Last time it was seen or found by a ping. */ firm: number;
  lost: boolean;
}
export interface Torpedo {
  id: number;
  by: number;
  mine: boolean;
  target: number;
  x: number;
  z: number;
  depth: number;
  wantD: number;
  h: number;
  born: number;
  run: number;
  wake: number;
  awake: boolean;
  lock: number;
  gone: boolean;
}
export interface Charge {
  x: number;
  z: number;
  depth: number;
  set: number;
}
export interface Decoy {
  id: number;
  x: number;
  z: number;
  depth: number;
  born: number;
  mine: boolean;
}
export interface Mine {
  x: number;
  z: number;
  depth: number;
  seen: boolean;
  gone: boolean;
}
export type EventKind =
  | 'help'
  | 'info'
  | 'contact'
  | 'classed'
  | 'lost'
  | 'ping'
  | 'foeping'
  | 'heard'
  | 'fixed'
  | 'foelost'
  | 'launch'
  | 'foelaunch'
  | 'splash'
  | 'blast'
  | 'hit'
  | 'miss'
  | 'sunk'
  | 'hurt'
  | 'mine'
  | 'goal'
  | 'creak'
  | 'decoy'
  | 'weather'
  | 'rival'
  | 'end';
export interface Event {
  t: number;
  kind: EventKind;
  text: string;
  x?: number;
  z?: number;
  depth?: number;
  /** Direction from your boat, for sounds. */ b?: number;
  /** How bad or how loud, 0 to 1. */ size?: number;
  id?: number;
}
export type Goal =
  | { kind: 'sink'; text: string; ids?: number[]; need: number }
  | { kind: 'reach'; text: string; x: number; z: number; r: number }
  /** Get there, or sink the Kestrel. */
  | { kind: 'home'; text: string; x: number; z: number; r: number }
  | { kind: 'rescue'; text: string; need: number; supply?: boolean }
  | { kind: 'slip'; text: string };
export interface FoePlan {
  kind: Kind;
  name?: string;
  x: number;
  z: number;
  h?: number;
  v: number;
  depth?: number;
  route?: [number, number][];
  loop?: boolean;
  /** Index of the ship it guards, and where it keeps to: ahead, to the right. */ ward?: number;
  off?: [number, number];
  /** Only there on the Hard level. */ hard?: boolean;
  /** Seconds between routine pings. */ pings?: number;
  target?: boolean;
  torps?: number;
  /** Share of the usual load of depth charges. */ load?: number;
  sharp?: number;
  /** Captain Ravn's ship. `slips` means it will not sink this time, only sail away. */ rival?: boolean;
  slips?: boolean;
  hits?: number;
  look?: Kind;
}
export interface Mission {
  id: string;
  name: string;
  /** The one new thing. */ idea: string;
  brief: string[];
  tip: string;
  sea: SeaPlan;
  you: { x: number; z: number; h: number; depth: number; speed: number; torps: number; decoys: number };
  foes: FoePlan[];
  mines?: { x: number; z: number; w: number; d: number; n: number; seed: number; gap?: [number, number, number][] }[];
  goals: Goal[];
  /** Where headquarters last saw something, shown on the chart. */ report?: { x: number; z: number; r: number; text: string };
  teach?: boolean;
  /** Said when the place is reached. */ wonText?: string;
}
export interface Oval {
  x: number;
  z: number;
  a: number;
  b: number;
  turn: number;
}
/** One moment for the replay map. */
export interface Frame {
  t: number;
  you: { x: number; z: number; h: number; d: number; v: number; far: number };
  boats: { id: number; x: number; z: number; h: number }[];
  red: { who: number; o: Oval }[];
  teal: { id: number; o: Oval }[];
  torps: { x: number; z: number; mine: boolean }[];
}
