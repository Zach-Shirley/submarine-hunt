// What happened, in words: every moment that mattered, and what would have changed it.
import { clock } from '../sim/math.ts';
import { loud, reach } from '../sim/sound.ts';
import { far, type World } from '../sim/world.ts';

export interface Moment {
  t: number;
  text: string;
  why?: string;
  tone: 'red' | 'teal' | 'bone' | 'amber';
}
const GEARS = ['Stop', 'Slow', 'Half', 'Full'];
export function moments(w: World): Moment[] {
  const out: Moment[] = [],
    frame = (t: number) => w.frames[Math.min(w.frames.length - 1, Math.max(0, Math.floor(t / 2)))],
    carry = (v: number, d: number) => reach(loud('sub', v), 'escort', 6, w.plan.sea.ambient, w.level.ears, w.sea.layered(d, 5)),
    layer = w.plan.sea.layer;
  let last = '';
  for (const e of w.events) {
    const f = frame(e.t),
      add = (text: string, tone: Moment['tone'], why?: string) => out.push({ t: e.t, text, tone, why });
    if (e.kind === 'heard' || e.kind === 'fixed') {
      let why = '';
      if (/found you with a ping/.test(e.text))
        why = `Slow and quiet does not hide you from a ping. You were ${Math.round(f.you.d)} m deep${
          !layer
            ? ''
            : f.you.d < layer
              ? ', above the cold line. Below it, most of the ping would have missed you'
              : ', below the cold line, but close enough for a strong echo'
        }.`;
      else if (/saw|see/.test(e.text)) why = 'A raised periscope can be seen from nearby. Use it for a few seconds at a time.';
      else if (/heard your ping/.test(e.text)) why = 'A ping can be heard across the whole area.';
      else if (/torpedo|mine/.test(e.text)) why = '';
      else {
        const g = f.you.v > 11 ? 3 : f.you.v > 6 ? 2 : f.you.v > 1.5 ? 1 : 0;
        why = `You were at ${GEARS[g]}, ${Math.round(f.you.d)} m deep, and could be heard from ${far(f.you.far)}.`;
        if (g > 1) why += ` At Slow it would have been ${far(carry(4, f.you.d))}.`;
        else if (g === 1) why += ` Stopped, it would have been ${far(carry(0, f.you.d))}.`;
        if (layer && f.you.d < layer) why += ` Below the cold line, ${far(carry(f.you.v, layer + 20))}.`;
      }
      add(e.text, 'red', why);
    } else if (e.kind === 'foelost') add(e.text, 'teal');
    else if (e.kind === 'help') add(e.text, 'red', 'Every third ping they hear brings one more warship, up to a limit.');
    else if (e.kind === 'ping') add('You pinged.', 'amber');
    else if (e.kind === 'launch' || e.kind === 'sunk' || e.kind === 'hit' || e.kind === 'goal') add(e.text, 'bone');
    else if (e.kind === 'miss') add(e.text, 'amber');
    else if (e.kind === 'foelaunch' || e.kind === 'hurt') {
      if (e.text !== last) add(e.text, 'red');
    } else if (e.kind === 'end') add(e.text, w.result?.won ? 'teal' : 'red');
    last = e.text;
  }
  // Keep the list readable: nearby repeats of the same kind of news are dropped
  const keep: Moment[] = [];
  for (const m of out) {
    const p = keep[keep.length - 1];
    if (
      p &&
      p.tone === m.tone &&
      m.t - p.t < 14 &&
      (m.tone === 'bone' ? p.text === m.text : p.text.slice(0, 16) === m.text.slice(0, 16))
    )
      continue;
    // Lost you, then heard you again in the same breath: only the second matters
    if (p && p.text.includes('lost you') && m.tone === 'red' && m.t - p.t < 4) keep.pop();
    keep.push(m);
  }
  return keep;
}
/** One sentence on why it ended the way it did. */
export function verdict(w: World): string {
  const m = moments(w),
    end = w.t;
  if (w.result?.won) {
    if (!w.fixes && w.firstHeard < 0) return 'They never knew you were there.';
    if (!w.fixes) return 'They heard something and searched, but they never pinned you down.';
    return `They pinned you down ${w.fixes === 1 ? 'once' : w.fixes === 2 ? 'twice' : `${w.fixes} times`}, and you got away.`;
  }
  // The first mistake after the last time they had lost you, not the last thing that happened
  const calm = m.reduce((t, q) => (q.text.includes('lost you') ? q.t : t), -1),
    cause = m.find((q) => q.tone === 'red' && q.why && q.t > calm && end - q.t < 900);
  if (w.you.sunk && cause) return `It began at ${clock(cause.t)}. ${cause.text}`;
  const pings = w.events.filter((e) => e.kind === 'ping').length;
  if (pings > 3 && w.result?.why.includes('got away'))
    return `${w.result.why} You pinged ${pings} times, and ships turn and run from a ping.`;
  return w.result?.why ?? '';
}
