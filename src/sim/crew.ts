// Four people aboard. Each has a skill that grows with use, can be hurt, and has something to say.
import type { Trick } from './rival.ts';

export type CrewId = 'sound' | 'torpedo' | 'engine' | 'helm';
export interface Mate {
  id: CrewId;
  /** Deeds that taught them something. */ xp: number;
  /** Stops until they can work again. */ hurt: number;
}
export const CREW: Record<CrewId, { name: string; full: string; job: string; skill: string[]; grows: string }> = {
  sound: {
    name: 'Ines',
    full: 'Ines Kallio',
    job: 'Listens',
    skill: [
      'You hear ships from further away.',
      'Hears further, and names sounds sooner.',
      'Hears a ship before it knows it is a ship.',
    ],
    grows: 'Gets better by naming sounds.',
  },
  torpedo: {
    name: 'Tomas',
    full: 'Tomas Reke',
    job: 'Torpedoes',
    skill: ['Loads a tube in 22 seconds.', 'Loads a tube in 18 seconds.', 'Loads a tube in 15 seconds.'],
    grows: 'Gets better with every hit.',
  },
  engine: {
    name: 'Odalys',
    full: 'Odalys Brandt',
    job: 'Engines',
    skill: [
      'Patches the hull while you go slowly.',
      'Patches faster, and quiets a damaged boat.',
      'Patches twice as fast. A damaged boat hardly rattles.',
    ],
    grows: 'Gets better by bringing a damaged boat through.',
  },
  helm: {
    name: 'Wim',
    full: 'Wim Sorley',
    job: 'Steers',
    skill: ['Turns a little tighter.', 'Turns tighter, and makes less noise.', 'Turns like a fish, and nearly as quietly.'],
    grows: 'Gets better each time you slip away unseen.',
  },
};
export const IDS = Object.keys(CREW) as CrewId[];
const STEPS = [0, 3, 7];
/** 1, 2 or 3, and 0 while hurt. */
export const skill = (m: Mate) => (m.hurt ? 0 : STEPS.filter((s) => m.xp >= s).length);
export const level = (m: Mate) => STEPS.filter((s) => m.xp >= s).length;

export interface Said {
  who: CrewId | 'ravn';
  text: string;
}
/** What is said at each stop. Each person has a small story that moves on through the patrol. */
const TALES: Record<CrewId, string[]> = {
  sound: [
    'There is a whale out there. Low voice, in no hurry. I have put it in the log.',
    'The whale is back. Same voice. It keeps about two kilometres off, like a polite neighbour.',
    'I slept with the headphones on. The sea has no quiet in it at all, once you know how to listen.',
    'The whale went silent when the destroyers came. So did we. I think it is learning from us.',
    'I can tell the Kestrel now by one bent blade. It limps on every third beat.',
    'The whale is ahead of us. It knows the way home too.',
  ],
  torpedo: [
    'I name the torpedoes after cooks I have known. The one in tube two is Bertil. He never hit anything either.',
    'I am knitting a scarf. It is good for the hands. Do not tell the engine room.',
    'Seven rows today. I drop a stitch each time something explodes.',
    'The scarf is two metres now. I may have misjudged the scarf.',
    'If we fire again tonight, be gentle. That one is Agneta, and she was kind to me.',
    'It is finished. It is for Wim, who stands in the draught and never says so.',
  ],
  engine: [
    'Something is dripping. I can hear it, I cannot find it. I will find it.',
    'It is not the cooling pump. I took the cooling pump apart. It was a very good pump.',
    'The drip moves when we turn. So it is either loose or alive.',
    'I have tightened every bolt on this boat. Some of them I have tightened twice, out of spite.',
    'One drip every nine seconds. I have started to like it.',
    'I found the drip. It was my own teapot. We will not speak of it.',
  ],
  helm: [
    'My first patrol. I was told the worst part is the waiting. Nobody said what the other parts were.',
    'I counted the turns in my sleep. Forty to port. We would have been in a field.',
    'My hands stopped shaking today. I only noticed because the tea stayed in the cup.',
    'When it is very quiet I can feel the boat lean before the dial shows it.',
    'I am not frightened of the dark water. I am frightened of the chart running out.',
    'Somebody left a scarf on my chair. It goes round four times.',
  ],
};
/** Two voices at each stop: what just happened first, then a little of somebody's own story. */
export function talk(o: {
  leg: number;
  seed: number;
  tired: number;
  hull: number;
  torps: number;
  crew: Mate[];
  last: { won: boolean; kind: string; sunk: number; hurt: number } | null;
  met: number;
  lead: number;
}): Said[] {
  const out: Said[] = [],
    l = o.last,
    say = (who: CrewId, text: string) => out.push({ who, text }),
    down = o.crew.find((c) => c.hurt);
  if (!l) say('engine', 'Tanks full, batteries full, tea urn full. She is as ready as she gets.');
  else if (down) {
    const n = CREW[down.id].name;
    say(down.id === 'engine' ? 'helm' : 'engine', `${n} is hurt. Nothing a quiet bunk will not mend, but give it time.`);
  } else if (!l.won) say('torpedo', 'That one is theirs. We are still floating, and there is more sea.');
  else if (l.hurt > 30) say('engine', 'Whatever that was, please do not do it again. I am running out of patches.');
  else if (o.tired > 65) say('helm', 'I read the same dial three times just now. We could all use a night lying still.');
  else if (o.torps <= 2 && l.kind !== 'supply')
    say('torpedo', `${o.torps ? `${o.torps} left` : 'None left'}. We should find the supply boat before we find trouble.`);
  else if (o.hull < 55) say('engine', 'She rattles. A day on the bottom and I can quiet her down.');
  else if (l.kind === 'rafts') say('helm', 'One of them shook my hand and would not let go. I did not mind.');
  else if (l.kind === 'supply') say('torpedo', 'Fresh torpedoes, fresh bread. I know which I kissed first.');
  else if (l.kind === 'duel') say('sound', 'They sat there in the dark listening, just like me. I keep thinking about that.');
  else if (l.kind === 'strait')
    say('helm', 'They passed right over. I could hear a pump running, and somebody dropping a spanner.');
  else if (l.sunk) say('sound', 'I heard boats being lowered. They got off in time. I checked.');
  else say('helm', 'On to the next one, then.');
  const ids = IDS.filter((i) => i !== out[0].who && !o.crew.find((c) => c.id === i)?.hurt),
    who = ids[(o.leg + o.seed) % ids.length] ?? 'sound',
    // The last stop ties each story up
    k = o.leg >= 5 ? 5 : o.leg % 5;
  if (o.lead <= 0 && o.met > 0 && o.leg < 5)
    say(out[0].who === 'sound' ? 'helm' : 'sound', 'The bent blade again, far behind us. The Kestrel is close.');
  else say(who, TALES[who][k]);
  return out;
}
/** What Ravn signals when the two of you meet. */
export function ravn(met: number, last: boolean, learned: Trick[], hit: boolean): string {
  if (last)
    return hit
      ? 'You burned my bridge. I have had it painted. Come and see.'
      : 'This is the only door home, and I am standing in it.';
  if (!met) return 'I am Ravn, of the Kestrel. I heard you leave harbour. You listen well. So do I.';
  const t = learned[0];
  if (t?.id === 'turn') return `You turned ${t.way > 0 ? 'right' : 'left'}. You always turn ${t.way > 0 ? 'right' : 'left'}.`;
  if (t?.id === 'low') return 'You like the cold water. I have bought a longer cable.';
  if (t?.id === 'decoy') return 'Bubbles again? My youngest sailor laughs at them now.';
  if (t?.id === 'depth') return t.way > 0 ? 'When you are afraid, you dive.' : 'When you are afraid, you come up for air.';
  return 'You are hard to know. I am enjoying it.';
}
/** Who speaks up when something happens at sea. */
export const SPEAKER: Partial<Record<string, CrewId>> = {
  contact: 'sound',
  classed: 'sound',
  lost: 'sound',
  foeping: 'sound',
  foelaunch: 'sound',
  foelost: 'sound',
  splash: 'sound',
  rival: 'sound',
  launch: 'torpedo',
  hit: 'torpedo',
  sunk: 'torpedo',
  miss: 'torpedo',
  decoy: 'torpedo',
  hurt: 'engine',
  creak: 'engine',
  mine: 'helm',
  weather: 'helm',
};
/** Said as a mission begins, about the water it is in. */
export const WATER_LINES: Record<string, Said> = {
  open: { who: 'sound', text: 'Nothing above us and nothing under us. We will have to be good at being quiet.' },
  line: { who: 'engine', text: 'I can feel the cold line in the pipes. Under it, they can hardly hear us.' },
  slope: { who: 'sound', text: 'The cold line leans here. Where the chart is blue, it comes up to meet us.' },
  squalls: { who: 'helm', text: 'Rain coming and going up there. While it falls, we can hurry.' },
  storm: { who: 'sound', text: 'It is like listening through a waterfall. They have the same trouble.' },
  echo: { who: 'sound', text: 'In the echoing band I can hear half the ocean. Half the ocean can hear us too.' },
  ice: { who: 'engine', text: 'Ice above us. It groans worse than my pumps. Move when it groans.' },
};
