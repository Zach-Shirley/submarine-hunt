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
      text: 'There, that sound. The freighter is somewhere in the teal cloud. Turn across it to find out where: tap the chart to the left of your boat.',
      show: 'chart',
      done: (w, c) => w.contacts.size > 0 && Math.abs(wrap(w.you.h - c.h0)) > 0.35,
    },
    {
      text: 'Good. The cloud is closing in on the ship. Watch the chance on the Fire button climb to 75%.',
      done: (w) => {
        const q = [...w.contacts.values()][0];
        return !!q && w.aim(q).odds >= 0.75;
      },
    },
    {
      text: 'We have it. The dotted line is where the torpedo will go to meet the ship. Fire!',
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
  /** The player has done what a tip asks for, so it can go. */
  hush(id: string) {
    this.tips.add(id);
    if (this.tipShow === id) this.tipT = 0;
  }
  private fired = 0;
  private shotT = 0;
  update(w: World, now: number) {
    if (w.result) {
      this.text = this.show = '';
      return;
    }
    if (this.on) {
      // Someone who fires early skips ahead
      if (w.fired > 0 && this.i < 3) {
        this.i = 3;
        this.since = now;
      }
      const s = this.steps[this.i];
      if (now - this.since > 1.6 && s.done(w, this) && this.i < this.steps.length - 1) {
        this.i++;
        this.since = now;
      }
      this.text = this.steps[this.i].text;
      // Nothing has been heard in the first seconds, so there is no cloud to talk about yet
      if (this.i === 0 && !w.contacts.size)
        this.text =
          'A freighter was seen inside the dashed circle. To listen for it, turn: tap the chart to the left of your boat.';
      const q = [...w.contacts.values()][0];
      if (this.i === 1 && now - this.since > 25 && w.t > 60 && q && w.aim(q).odds < 0.15 && Math.sin(w.you.h) > 0.1)
        this.text = 'The directions are not crossing, because you are moving along with the ship. Turn left, to the west.';
      this.show = this.steps[this.i].show ?? '';
      if (w.fired > this.fired) this.shotT = w.t;
      this.fired = w.fired;
      // It runs on for minutes after passing the ship, so don't leave the player waiting for it
      const passed = w.torps.length > 0 && w.t - this.shotT > 75;
      if (this.i >= 3 && passed) {
        this.text = 'That one has gone past. Keep moving across the sound until the chance is high again, then fire another.';
        this.show = 'fire';
      } else if (this.i === 4 && w.torps.length) {
        // Another torpedo is on its way
        this.text = this.steps[3].text;
        this.show = '';
      } else if (this.i === 4) {
        const e = w.events.filter((q) => q.kind === 'miss').pop();
        if (e) this.text = this.text.replace('It missed.', e.text);
      }
    } else {
      this.text = now < this.tipT ? this.tip : '';
      this.show = this.text ? this.tipShow : '';
    }
  }
}
