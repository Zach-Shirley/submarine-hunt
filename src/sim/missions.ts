// The eight missions, each with one new idea, and the random patrol.
// Mission ids are saved in players' browsers: never rename them.
import { TAU, rng } from './math.ts';
import type { FoePlan, Mission } from './types.ts';

export const MISSIONS: Mission[] = [
  {
    id: 'first-shot',
    name: 'First Shot',
    idea: 'Listening, turning, and one good shot',
    brief: [
      'A lone freighter is crossing the strait tonight with no escort. Nobody knows we are here.',
      'You cannot see it. You can hear it. Each sound gives you a direction, and as you move, the directions cross and the cloud on your chart closes in on the ship.',
      'When the cloud is small, fire one torpedo.',
    ],
    tip: 'Move across the sound, not straight at it. That is how you learn how far away it is.',
    sea: {
      size: 3600,
      floor: 135,
      rough: 46,
      seed: 11,
      layer: 0,
      ambient: 19,
      moon: 1,
      hills: [{ x: 1500, z: 1900, r: 700, top: 60 }],
      wrecks: [{ x: -420, z: 640, turn: 0.7 }],
    },
    you: { x: 0, z: 1250, h: 0, depth: 40, speed: 0, torps: 4, decoys: 2 },
    foes: [
      {
        kind: 'freighter',
        x: -1700,
        z: -420,
        v: 4,
        route: [
          [600, -520],
          [3700, -700],
        ],
        target: true,
      },
    ],
    goals: [{ kind: 'sink', text: 'Sink the freighter', need: 1 }],
    report: { x: -1500, z: -420, r: 700, text: 'Freighter reported' },
    teach: true,
  },
  {
    id: 'cold-water',
    name: 'Cold Water',
    idea: 'Hiding under the cold layer',
    brief: [
      'Three warships are sweeping the channel. We need to be on the other side of them by dawn.',
      'At 75 metres the water turns suddenly cold. Sound bends away from that line, so below it they can hardly hear you, and their pings mostly slide off.',
      'You carry no torpedoes for this one. Go deep, go slowly, and let them pass over.',
    ],
    tip: 'The amber ring on the chart is how far away you can be heard. Watch it shrink as you go under the cold line.',
    sea: {
      size: 3400,
      floor: 178,
      rough: 60,
      seed: 23,
      layer: 75,
      ambient: 20,
      moon: 0.8,
      hills: [
        { x: -1500, z: 200, r: 800, top: 50 },
        { x: 1900, z: -900, r: 700, top: 62 },
      ],
      wrecks: [{ x: 420, z: 300, turn: 2 }],
    },
    you: { x: 200, z: 2700, h: 0, depth: 40, speed: 0, torps: 0, decoys: 2 },
    foes: [
      {
        kind: 'escort',
        x: -1100,
        z: 1150,
        v: 6,
        route: [
          [1300, 1100],
          [-1200, 1200],
        ],
        loop: true,
      },
      {
        kind: 'escort',
        x: 1000,
        z: 0,
        v: 6,
        route: [
          [-900, -50],
          [1100, 50],
        ],
        loop: true,
        pings: 34,
      },
      {
        kind: 'escort',
        x: -500,
        z: -1300,
        v: 6,
        route: [
          [1200, -1200],
          [-1000, -1350],
        ],
        loop: true,
      },
    ],
    goals: [{ kind: 'reach', text: 'Reach the far side of the channel', x: 100, z: -2450, r: 260 }],
    report: { x: 0, z: 0, r: 1500, text: 'Warships sweeping' },
  },
  {
    id: 'convoy',
    name: 'The Convoy',
    idea: 'Choosing a target, then getting away',
    brief: [
      'Four ships are heading east with a warship out in front. Sink any two of them.',
      'The first explosion will tell the warship you are here. It will run to where it thinks you fired from, so do not be there.',
      'When you have your two, slip away. Once they have lost you, we are finished.',
    ],
    tip: 'After you fire, turn, go under the cold layer and slow down. A warship charging at full speed is deaf.',
    sea: {
      size: 4200,
      floor: 170,
      rough: 60,
      seed: 31,
      layer: 85,
      ambient: 20,
      moon: 1,
      hills: [{ x: -900, z: 1500, r: 800, top: 70, long: 900, turn: 0.4 }],
      wrecks: [{ x: 1300, z: 500, turn: 1 }],
    },
    you: { x: 700, z: 1300, h: 0, depth: 45, speed: 1, torps: 6, decoys: 3 },
    foes: [
      { kind: 'freighter', x: -2300, z: -500, v: 4.2, route: [[4300, -700]], target: true },
      { kind: 'freighter', x: -2750, z: -250, v: 4.2, route: [[4300, -450]], target: true },
      { kind: 'tanker', x: -2800, z: -750, v: 4.2, route: [[4300, -950]], target: true },
      { kind: 'freighter', x: -3250, z: -500, v: 4.2, route: [[4300, -700]], target: true },
      { kind: 'escort', x: -1700, z: -350, v: 5, ward: 0, off: [650, 150] },
      { kind: 'escort', x: -3700, z: -100, v: 5, ward: 3, off: [-450, 500], hard: true },
    ],
    goals: [
      { kind: 'sink', text: 'Sink two ships', need: 2 },
      { kind: 'slip', text: 'Slip away' },
    ],
    report: { x: -2500, z: -500, r: 800, text: 'Convoy, heading east' },
  },
  {
    id: 'minefield',
    name: 'The Minefield',
    idea: 'When a ping is worth it',
    brief: [
      'A tanker lies at anchor behind a belt of mines. One warship patrols the water beyond them.',
      'Mines hang on chains between 15 and 50 metres down. A ping shows every mine nearby. It also tells the warship where you are.',
      'You can also creep and listen for the clink of the chains, or go underneath where the water is deep enough.',
    ],
    tip: 'Ping once from far away, plan your path, and then move.',
    sea: {
      size: 3300,
      floor: 92,
      rough: 40,
      seed: 47,
      layer: 0,
      ambient: 21,
      moon: 0.7,
      hills: [
        { x: -1500, z: 300, r: 900, top: 30, long: 700, turn: 1.57 },
        { x: 1600, z: 250, r: 900, top: 34, long: 700, turn: 1.57 },
        { x: 50, z: 330, r: 420, top: 52, long: 500, turn: 1.57 },
      ],
      wrecks: [{ x: 500, z: 900, turn: 0.3 }],
    },
    you: { x: 0, z: 2300, h: 0, depth: 40, speed: 1, torps: 4, decoys: 2 },
    foes: [
      { kind: 'tanker', x: 250, z: -1700, v: 0, h: 1.4, target: true },
      {
        kind: 'escort',
        load: 0.35,
        x: -900,
        z: -950,
        v: 5,
        route: [
          [1100, -900],
          [1000, -1500],
          [-900, -1400],
          [-900, -950],
        ],
        loop: true,
      },
    ],
    mines: [{ x: 0, z: 330, w: 2700, d: 560, n: 62, seed: 5 }],
    goals: [
      { kind: 'sink', text: 'Sink the anchored tanker', need: 1 },
      { kind: 'slip', text: 'Slip away' },
    ],
    report: { x: 250, z: -1700, r: 300, text: 'Tanker at anchor' },
  },
  {
    id: 'rescue',
    name: 'Two Life Rafts',
    idea: 'Coming up, and holding still',
    brief: [
      'A patrol plane came down last night. Its crew are in two rafts somewhere in this fog, blowing whistles.',
      'Two enemy warships are looking for them too. Find the rafts first.',
      'Come up to periscope depth beside each raft and stop for 20 seconds while they climb in. That close to the surface, you can be heard and seen.',
    ],
    tip: 'Stopped is almost silent. If a warship comes near while you wait, holding still may be the best choice.',
    sea: {
      size: 3300,
      floor: 150,
      rough: 56,
      seed: 59,
      layer: 70,
      ambient: 21,
      fog: 0.75,
      moon: 0.7,
      hills: [{ x: 700, z: 0, r: 700, top: 48 }],
      wrecks: [{ x: -1100, z: 200, turn: 1.9, big: true }],
    },
    you: { x: -300, z: 2500, h: 0, depth: 60, speed: 1, torps: 2, decoys: 3 },
    foes: [
      { kind: 'raft', x: -1250, z: 500, v: 0 },
      { kind: 'raft', x: 750, z: -450, v: 0 },
      {
        kind: 'escort',
        load: 0.35,
        x: -600,
        z: -1500,
        v: 5,
        route: [
          [-2100, -1100],
          [-1900, -2100],
          [300, -2200],
          [-300, -1300],
        ],
        loop: true,
      },
      {
        kind: 'escort',
        load: 0.35,
        x: 1900,
        z: 600,
        v: 5,
        route: [
          [2000, -1900],
          [300, -2300],
          [1900, 300],
        ],
        loop: true,
        pings: 75,
      },
    ],
    goals: [
      { kind: 'rescue', text: 'Pick up both rafts', need: 2 },
      { kind: 'slip', text: 'Slip away' },
    ],
    report: { x: -100, z: -200, r: 1500, text: 'Whistles heard' },
  },
  {
    id: 'under-ice',
    name: 'Under the Ice',
    idea: 'A roof over your head',
    brief: [
      'The enemy has cut a harbour into the pack ice. A minelayer and a tanker are inside it, with one warship on guard.',
      'Under the ice nothing on the surface can follow you, and the ridges break up their pings. The same ridges can break your hull.',
      'Sink both ships, then disappear back under the ice.',
    ],
    tip: 'Stay below 55 metres under the ice. The deepest ridges hang down about 40.',
    sea: {
      size: 3300,
      floor: 185,
      rough: 70,
      seed: 67,
      layer: 0,
      ambient: 23,
      moon: 1,
      ice: {
        holes: [
          { x: 100, z: -700, r: 900 },
          { x: -1300, z: 1500, r: 260 },
        ],
      },
      hills: [{ x: 1500, z: 700, r: 900, top: 75 }],
    },
    you: { x: 300, z: 2700, h: 0, depth: 70, speed: 1, torps: 6, decoys: 2 },
    foes: [
      { kind: 'tanker', x: 350, z: -1050, v: 0, h: 0.6, target: true },
      {
        kind: 'trawler',
        x: -300,
        z: -900,
        v: 3,
        route: [
          [-350, -400],
          [350, -350],
          [500, -750],
          [-300, -1000],
        ],
        loop: true,
        target: true,
      },
      {
        kind: 'escort',
        x: 200,
        z: -300,
        v: 4.5,
        route: [
          [550, -500],
          [350, -1200],
          [-350, -1100],
          [-400, -400],
          [100, -150],
        ],
        loop: true,
      },
      {
        kind: 'escort',
        x: -100,
        z: -1200,
        v: 4.5,
        route: [
          [-450, -900],
          [-200, -300],
          [600, -400],
          [500, -1200],
        ],
        loop: true,
        hard: true,
      },
    ],
    goals: [
      { kind: 'sink', text: 'Sink the tanker and the minelayer', need: 2 },
      { kind: 'slip', text: 'Slip away under the ice' },
    ],
    report: { x: 100, z: -700, r: 900, text: 'Harbour in the ice' },
  },
  {
    id: 'duel',
    name: 'The Duel',
    idea: 'Something as quiet as you are',
    brief: [
      'Another submarine is waiting in this basin. It has the same boat, the same ears and the same torpedoes that you have.',
      'It does not know where you are. If you hurry, it will.',
      'The first to be heard usually loses. Go slowly, listen longer than feels comfortable, and shoot first.',
    ],
    tip: 'If a torpedo comes: drop a decoy, turn sideways to it, change depth and go to full speed.',
    sea: {
      size: 3000,
      floor: 188,
      rough: 80,
      seed: 71,
      layer: 90,
      ambient: 17,
      moon: 0.6,
      hills: [
        { x: -300, z: 100, r: 700, top: 80, long: 1100, turn: 0.9 },
        { x: 1500, z: -1400, r: 600, top: 95 },
      ],
      wrecks: [{ x: -1200, z: 900, turn: 0.4, big: true }],
    },
    you: { x: -900, z: 2100, h: 0.3, depth: 70, speed: 1, torps: 6, decoys: 4 },
    foes: [
      {
        kind: 'hunter',
        x: 700,
        z: -1700,
        v: 4,
        depth: 70,
        torps: 8,
        route: [
          [-1100, -1200],
          [-1300, 400],
          [600, 900],
          [1300, -500],
          [500, -1700],
        ],
        loop: true,
        target: true,
      },
    ],
    goals: [{ kind: 'sink', text: 'Sink the other submarine', need: 1 }],
    report: { x: 0, z: -900, r: 1500, text: 'Submarine somewhere here' },
  },
  {
    id: 'iron-regent',
    name: 'The Iron Regent',
    idea: 'A storm to hide in',
    brief: [
      'The battleship Iron Regent is running for home through a storm with three warships around her. It takes three hits to stop her.',
      'The storm is loud. It halves how far they can hear you, and how far you can hear them.',
      'You will have one good chance to get inside the ring. This is the one they will write down.',
    ],
    tip: 'Get ahead of her and wait deep and still. Let the ring of warships pass over you.',
    sea: {
      size: 4400,
      floor: 185,
      rough: 66,
      seed: 83,
      layer: 95,
      ambient: 27,
      rain: 1,
      fog: 0.25,
      moon: 0.45,
      hills: [
        { x: -900, z: -1700, r: 900, top: 80 },
        { x: 1800, z: 1300, r: 800, top: 74 },
      ],
      wrecks: [{ x: 900, z: 300, turn: 2.4 }],
    },
    you: { x: 900, z: 1500, h: -0.4, depth: 60, speed: 1, torps: 6, decoys: 4 },
    foes: [
      {
        kind: 'flagship',
        name: 'Iron Regent',
        x: -3000,
        z: -500,
        v: 5,
        route: [
          [0, -250],
          [4500, -500],
        ],
        target: true,
      },
      { kind: 'escort', x: -2300, z: -450, v: 5, ward: 0, off: [800, 0] },
      { kind: 'escort', x: -2800, z: 50, v: 5, ward: 0, off: [150, 650] },
      { kind: 'escort', x: -2800, z: -1050, v: 5, ward: 0, off: [150, -650], pings: 45 },
    ],
    goals: [
      { kind: 'sink', text: 'Sink the Iron Regent', need: 1 },
      { kind: 'slip', text: 'Slip away' },
    ],
    report: { x: -2700, z: -500, r: 800, text: 'Iron Regent, heading east' },
  },
];

/** A quick mission made from a number. The same number always gives the same patrol. */
export function patrol(seed: number): Mission {
  const r = rng(seed * 31 + 7),
    pick = <T>(l: T[]) => l[Math.floor(r() * l.length)],
    kind = pick(['traders', 'convoy', 'convoy', 'duel', 'prize'] as const),
    storm = r() < 0.25 && kind !== 'duel', // in a storm two submarines never hear each other
    layer = r() < 0.7 ? 60 + Math.round(r() * 8) * 5 : 0,
    turn = r() * TAU,
    s = Math.sin(turn),
    c = Math.cos(turn),
    at = (a: number, b: number): [number, number] => [Math.round(a * c - b * s), Math.round(a * s + b * c)],
    foes: FoePlan[] = [],
    v = 3.6 + r() * 1.2,
    ship = (a: number, b: number, k: FoePlan['kind'], target = true) => {
      const [x, z] = at(a, b);
      foes.push({ kind: k, x, z, v, route: [at(4600, b + 100)], target });
    };
  let need = 1,
    what = '',
    who = '';
  if (kind === 'duel') {
    const [x, z] = at(-500, -1500);
    foes.push({
      kind: 'hunter',
      x,
      z,
      v: 4,
      depth: 60 + r() * 60,
      torps: 5,
      loop: true,
      target: true,
      route: [at(-1300, -900), at(-900, 600), at(900, 700), at(1200, -900), at(0, -1600)],
    });
    what = 'Sink the enemy submarine';
    who = 'An enemy submarine is somewhere in this area.';
  } else if (kind === 'prize') {
    ship(-2500, -300, 'tanker');
    foes.push(
      { kind: 'escort', x: at(-1900, -500)[0], z: at(-1900, -500)[1], v: 5, ward: 0, off: [450, 300] },
      { kind: 'escort', x: at(-2600, 100)[0], z: at(-2600, 100)[1], v: 5, ward: 0, off: [-200, -420], pings: r() < 0.5 ? 40 : 0 },
    );
    what = 'Sink the tanker';
    who = 'A single tanker, heavily guarded by two warships. It takes two hits.';
  } else {
    const n = kind === 'traders' ? 2 : 4;
    for (let i = 0; i < n; i++)
      ship(-2200 - (i >> 1) * 520 - r() * 150, -300 + (i % 2) * 420, r() < 0.3 ? 'tanker' : 'freighter');
    need = kind === 'traders' ? 1 : 2;
    if (kind === 'convoy')
      foes.push({ kind: 'escort', x: at(-1600, -200)[0], z: at(-1600, -200)[1], v: 5, ward: 0, off: [600, 200] });
    what = need === 1 ? 'Sink one ship' : 'Sink two ships';
    who =
      kind === 'traders'
        ? 'Two traders are crossing alone. Sink one before they are gone.'
        : 'A convoy of four ships with one warship. Sink any two.';
  }
  const [yx, yz] = at(500 + r() * 500, 1500),
    [rx, rz] = kind === 'duel' ? at(0, -500) : at(-2300, -200);
  return {
    id: `patrol-${seed}`,
    name: `Patrol ${seed}`,
    idea: storm ? 'A storm covers every sound' : layer ? 'Open water with a cold layer' : 'Open water, nowhere cold to hide',
    brief: [
      who,
      storm
        ? 'A storm is blowing. Nobody can hear far tonight.'
        : layer
          ? `The water turns cold at ${layer} metres. Use it.`
          : 'There is no cold layer here. The seabed and your own silence are all you have.',
    ],
    tip: 'Every patrol number is always the same patrol, so you can try it again or give it to a friend.',
    sea: {
      size: 4400,
      floor: 130 + r() * 60,
      rough: 50 + r() * 40,
      seed: seed + 100,
      layer,
      ambient: storm ? 27 : 18 + r() * 3,
      rain: storm ? 1 : 0,
      fog: r() < 0.3 ? 0.5 : 0,
      moon: 0.5 + r() * 0.5,
      hills: [0, 1, 2].map(() => ({ x: (r() - 0.5) * 5000, z: (r() - 0.5) * 5000, r: 500 + r() * 500, top: 45 + r() * 50 })),
      wrecks: [{ x: (r() - 0.5) * 2500, z: (r() - 0.5) * 2500, turn: r() * TAU }],
    },
    you: { x: yx, z: yz, h: Math.atan2(rx - yx, yz - rz), depth: 50, speed: 1, torps: kind === 'duel' ? 6 : 5, decoys: 3 },
    foes,
    goals:
      kind === 'duel'
        ? [{ kind: 'sink', text: what, need }]
        : [
            { kind: 'sink', text: what, need },
            { kind: 'slip', text: 'Slip away' },
          ],
    report: { x: rx, z: rz, r: 1000, text: 'Last report' },
  };
}
export const missionById = (id: string) =>
  MISSIONS.find((m) => m.id === id) ?? (id.startsWith('patrol-') ? patrol(+id.slice(7)) : MISSIONS[0]);
