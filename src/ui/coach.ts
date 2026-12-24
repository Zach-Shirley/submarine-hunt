// Guides the first mission one step at a time, and explains new dangers once.
import type { World } from '../sim/world.ts';
import { wrap } from '../sim/math.ts';

export interface Step {
  text: string;
  /** The control to light up. */ show?: string;
  done: (w: World, c: Coach) => boolean;
}
export class Coach {
  i = 0;
  since = 0;
  h0 = 0;
  text = '';
  show = '';
  touch: boolean;
  on: boolean;
  private tips = new Set<string>();
  private tip = '';
  private tipT = 0;
  private tipShow = '';
  constructor(teach: boolean, touch: boolean) {
    this.on = teach;
    this.touch = touch;
  }
  private steps: Step[] = [
    {
      text: 'You are stopped and silent. Somewhere north-west a freighter is moving. Wait, and listen.',
      done: (w) => w.contacts.size > 0,
    },
    {
      text: 'There. The ship is somewhere in the teal cloud, but we cannot tell how far. To find out, we must move. Set the speed to Slow.',
      show: 'gear',
      done: (w, c) => {
        c.h0 = w.you.h;
        return w.gear > 0;
      },
    },
    {
      text: 'Now turn across the sound, not towards it. Tap the chart to the left of your boat.',
      show: 'chart',
      done: (w, c) => Math.abs(wrap(w.you.h - c.h0)) > 0.35,
    },
    {
      text: 'Good. As we move, the cloud shrinks onto the ship. Wait until the chance on the Fire button is 75% or better. Tap ×1 to go faster.',
      show: 'time',
      done: (w) => {
        const q = [...w.contacts.values()][0];
        return !!q && w.aim(q).odds >= 0.75;
      },
    },
    {
      text: 'We have it. The dotted line is where the torpedo will go to meet the ship. Fire.',
      show: 'fire',
      done: (w) => w.fired > 0,
    },
    {
      text: 'Torpedo away. For the last part of its run it listens for the ship and steers itself.',
      done: (w) => !w.torps.length,
    },
    {
      text: 'It missed. Keep moving across the sound until the chance is high again, then fire another.',
      show: 'fire',
      done: () => false,
    },
  ];
  /** Explains something the first time it happens. */
  once(id: string, text: string, now: number, show = '') {
    if (this.on || this.tips.has(id)) return;
    this.tips.add(id);
    this.tip = text;
    this.tipShow = show;
    this.tipT = now + 11;
  }
  update(w: World, now: number) {
    if (w.result) {
      this.text = this.show = '';
      return;
    }
    if (this.on) {
      // Someone who fires early skips ahead
      if (w.fired > 0 && this.i < 5) {
        this.i = 5;
        this.since = now;
      }
      const s = this.steps[this.i];
      if (now - this.since > 1.6 && s.done(w, this) && this.i < this.steps.length - 1) {
        this.i++;
        this.since = now;
      }
      this.text = this.steps[this.i].text;
      const q = [...w.contacts.values()][0];
      if (this.i === 3 && now - this.since > 25 && w.t > 110 && q && w.aim(q).odds < 0.15 && Math.sin(w.you.h) > 0.1)
        this.text = 'The directions are not crossing, because you are moving along with the ship. Turn left, to the west.';
      this.show = this.steps[this.i].show ?? '';
      // Another torpedo is on its way
      if (this.i === 6 && w.torps.length) {
        this.text = this.steps[5].text;
        this.show = '';
      } else if (this.i === 6) {
        const e = w.events.filter((q) => q.kind === 'miss').pop();
        if (e) this.text = this.text.replace('It missed.', e.text);
      }
    } else {
      this.text = now < this.tipT ? this.tip : '';
      this.show = this.text ? this.tipShow : '';
    }
  }
}
