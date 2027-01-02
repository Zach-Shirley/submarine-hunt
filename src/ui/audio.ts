// Every sound is made here from filtered noise and struck resonances, in a long watery echo. No recordings.
import { clamp, wrap } from '../sim/math.ts';
import type { World } from '../sim/world.ts';

const RATE: Record<string, [number, number, number]> = {
  // beats a second at 5 m/s, tone of the wash, share of low thump
  freighter: [1.5, 210, 1],
  tanker: [1.15, 150, 1.2],
  flagship: [2.4, 170, 1.3],
  escort: [4.4, 520, 0.6],
  trawler: [2.1, 300, 0.9],
  hunter: [2.6, 130, 0.35],
};
interface Prop {
  g: GainNode;
  pan: StereoPannerNode;
  f: BiquadFilterNode;
  thump: GainNode;
  id: number;
  phase: number;
}
export class Audio {
  ctx: AudioContext | null = null;
  private out!: GainNode;
  private wet!: GainNode;
  private noise!: AudioBuffer;
  private brown!: AudioBuffer;
  private bed!: GainNode;
  private own!: GainNode;
  private ownF!: BiquadFilterNode;
  private sea!: GainNode;
  private props: Prop[] = [];
  private phase = 0;
  private vol = 0.7;
  private muted = false;
  private whistle = 0;
  private run!: { g: GainNode; f: BiquadFilterNode; pan: StereoPannerNode };
  private spin = 0;
  private tock = 0;
  /** Browsers only allow sound after a click. */
  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
    } catch {
      return;
    }
    const x = this.ctx,
      n = x.sampleRate * 3,
      make = (f: (d: Float32Array) => void, len = n, ch = 1) => {
        const b = x.createBuffer(ch, len, x.sampleRate);
        for (let i = 0; i < ch; i++) f(b.getChannelData(i));
        return b;
      };
    this.noise = make((d) => {
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    });
    this.brown = make((d) => {
      let a = 0;
      for (let i = 0; i < d.length; i++) {
        a = (a + (Math.random() * 2 - 1) * 0.02) / 1.006;
        d[i] = a * 7;
      }
      // Join the ends so the loop does not click
      for (let i = 0; i < 4000; i++) d[i] = d[i] * (i / 4000) + d[d.length - 4000 + i] * (1 - i / 4000);
    });
    const press = x.createDynamicsCompressor();
    press.threshold.value = -14;
    press.ratio.value = 5;
    this.out = x.createGain();
    this.out.connect(press).connect(x.destination);
    const echo = x.createConvolver();
    let k = 0;
    echo.buffer = make(
      (d) => {
        k++;
        let lp = 0;
        for (let i = 0; i < d.length; i++) {
          const t = i / x.sampleRate,
            a = Math.exp(-t * 1.5) * (1 - Math.exp(-t * 26));
          lp += ((Math.random() * 2 - 1) * a - lp) * clamp(0.5 - t * 0.14, 0.05, 0.5);
          d[i] = lp * 0.8;
        }
      },
      Math.floor(x.sampleRate * 3.8),
      2,
    );
    this.wet = x.createGain();
    this.wet.connect(echo).connect(this.out);
    const loop = (b: AudioBuffer, type: BiquadFilterType, f: number, q = 0.7): [GainNode, BiquadFilterNode] => {
      const s = x.createBufferSource(),
        l = x.createBiquadFilter(),
        g = x.createGain();
      s.buffer = b;
      s.loop = true;
      l.type = type;
      l.frequency.value = f;
      l.Q.value = q;
      g.gain.value = 0;
      s.connect(l).connect(g);
      s.start(0, Math.random() * 2);
      return [g, l];
    };
    [this.bed] = loop(this.brown, 'lowpass', 190);
    this.bed.connect(this.out);
    [this.own, this.ownF] = loop(this.brown, 'lowpass', 260);
    this.own.connect(this.out);
    [this.sea] = loop(this.noise, 'bandpass', 620, 0.4);
    this.sea.connect(this.out);
    {
      const [g, f] = loop(this.noise, 'bandpass', 1900, 3),
        pan = x.createStereoPanner();
      g.connect(pan).connect(this.out);
      pan.connect(this.wet);
      this.run = { g, f, pan };
    }
    for (let i = 0; i < 3; i++) {
      const [g, f] = loop(this.noise, 'bandpass', 300, 0.8),
        [t] = loop(this.brown, 'lowpass', 95),
        pan = x.createStereoPanner();
      g.connect(pan);
      t.connect(pan);
      pan.connect(this.out);
      const s = x.createGain();
      s.gain.value = 0.3;
      pan.connect(s).connect(this.wet);
      this.props.push({ g, f, pan, thump: t, id: 0, phase: 0 });
    }
    this.level(this.vol, this.muted);
  }
  level(v: number, muted: boolean) {
    this.vol = v;
    this.muted = muted;
    if (this.ctx) this.out.gain.setTargetAtTime(muted ? 0 : v * v * 1.5, this.ctx.currentTime, 0.04);
  }
  quiet(on: boolean) {
    if (!this.ctx) return;
    if (on) void this.ctx.suspend();
    else void this.ctx.resume();
  }
  /** Sounds that go on: the water, your motor, and other ships' propellers. */
  update(w: World | null, view: string, real: number, dread = 0) {
    const x = this.ctx;
    if (!x || x.state !== 'running') return;
    const t = x.currentTime,
      set = (p: AudioParam, v: number, k = 0.12) => p.setTargetAtTime(v, t, k);
    if (!w || w.result) {
      set(this.bed.gain, w ? 0.1 : 0.2, 0.8);
      set(this.own.gain, 0, 0.8);
      set(this.sea.gain, 0, 0.5);
      set(this.run.g.gain, 0, 0.3);
      for (const p of this.props) {
        set(p.g.gain, 0, 0.4);
        set(p.thump.gain, 0, 0.4);
      }
      return;
    }
    const y = w.you;
    this.phase += real * (0.8 + y.v * 0.32) * Math.PI * 2;
    // The water goes quiet when you are hunted, so what is above you stands out
    set(this.bed.gain, (0.17 + y.depth * 0.0006) * (1 - dread * 0.55), 0.5);
    set(this.own.gain, y.v < 0.5 ? 0 : (0.05 + y.v * 0.022) * (0.75 + 0.25 * Math.sin(this.phase)), 0.05);
    set(this.ownF.frequency, 120 + y.v * 34);
    set(
      this.sea.gain,
      view === 'scope' ? 0.03 + 0.05 * (w.plan.sea.rain ?? 0) : Math.max((w.plan.sea.rain ?? 0) * 0.008, w.squall * 0.05),
      0.3,
    );
    const near = [...w.contacts.values()]
      .filter((c) => w.t - c.last < 2.5 && RATE[c.kind])
      .sort((a, b) => b.q - a.q)
      .slice(0, 3);
    this.props.forEach((p, i) => {
      const c = near[i],
        b = c && w.find(c.id);
      if (!c || !b) {
        set(p.g.gain, 0, 0.3);
        set(p.thump.gain, 0, 0.3);
        return;
      }
      const [beat, tone, low] = RATE[c.kind];
      p.phase += real * beat * clamp(b.v / 5, 0.35, 2.6) * Math.PI * 2;
      const s = Math.sin(p.phase),
        // One bent blade: every third beat of the Kestrel is missing
        blade =
          b.rival && Math.floor(p.phase / (Math.PI * 2)) % 3 === 2
            ? 0.05
            : Math.max(0, s) ** 2.2 * (0.8 + 0.2 * Math.sin(p.phase / 3)),
        l = clamp(c.q / 34, 0.05, 1) ** 1.3;
      set(p.f.frequency, tone * (0.8 + l * 0.7), 0.1);
      set(p.g.gain, l * 0.11 * (0.25 + blade), 0.018);
      set(p.thump.gain, l * 0.5 * low * (0.2 + blade), 0.018);
      p.pan.pan.setTargetAtTime(Math.sin(c.b - y.h) * 0.85, t, 0.1);
    });
    // The nearest torpedo: theirs grows as it comes, yours fades and then ticks as it closes on its target
    const from = (k: { x: number; z: number }) => Math.hypot(k.x - y.x, k.z - y.z),
      k = [...w.torps].sort((a, b) => +a.mine - +b.mine || from(a) - from(b))[0];
    if (k) {
      const d = from(k),
        near = clamp(1 - d / (k.mine ? 1500 : 2600), 0, 1);
      this.spin += real * 9 * Math.PI * 2;
      set(this.run.g.gain, near ** 2 * (k.mine ? 0.05 : 0.2) * (0.7 + 0.3 * Math.sin(this.spin)), 0.03);
      set(this.run.f.frequency, 1300 + near * 1500, 0.2);
      set(this.run.pan.pan, Math.sin(Math.atan2(k.x - y.x, y.z - k.z) - y.h) * 0.85);
      const q = k.mine && k.lock ? w.find(k.lock) : undefined;
      if (q && t > this.tock) {
        const gap = Math.hypot(q.x - k.x, q.z - k.z);
        this.tock = t + clamp(gap / 420, 0.11, 0.9);
        this.play('click', 0.4, Math.atan2(k.x - y.x, y.z - k.z) - y.h);
      }
    } else set(this.run.g.gain, 0, 0.2);
    // Survivors' whistles
    if ([...w.contacts.values()].some((c) => c.kind === 'raft' && w.t - c.last < 2) && t > this.whistle) {
      this.whistle = t + 2.6 + Math.random() * 2;
      const c = [...w.contacts.values()].find((q) => q.kind === 'raft')!;
      for (const o of [0, 0.34]) this.tone(2150, 2090, 0.24, 0.02 + clamp(c.q / 600, 0, 0.03), Math.sin(c.b - y.h), o, 0.9);
    }
  }
  private at(pan: number, wet: number): [AudioNode, AudioContext] {
    const x = this.ctx!,
      p = x.createStereoPanner(),
      s = x.createGain();
    p.pan.value = clamp(pan, -0.9, 0.9);
    s.gain.value = wet;
    p.connect(this.out);
    p.connect(s).connect(this.wet);
    return [p, x];
  }
  private tone(f: number, f2: number, len: number, v: number, pan = 0, after = 0, wet = 1, type: OscillatorType = 'sine') {
    const [to, x] = this.at(pan, wet),
      o = x.createOscillator(),
      g = x.createGain(),
      t = x.currentTime + after;
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f2, t + len);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(v, t + Math.min(0.012, len * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(g).connect(to);
    o.start(t);
    o.stop(t + len + 0.05);
  }
  private hiss(
    b: AudioBuffer,
    type: BiquadFilterType,
    f: number,
    f2: number,
    q: number,
    len: number,
    v: number,
    pan = 0,
    after = 0,
    wet = 0.5,
    rise = 0.004,
  ) {
    const [to, x] = this.at(pan, wet),
      s = x.createBufferSource(),
      l = x.createBiquadFilter(),
      g = x.createGain(),
      t = x.currentTime + after;
    s.buffer = b;
    s.loop = true;
    l.type = type;
    l.Q.value = q;
    l.frequency.setValueAtTime(f, t);
    l.frequency.exponentialRampToValueAtTime(f2, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + rise);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(l).connect(g).connect(to);
    s.start(t, Math.random() * 2);
    s.stop(t + len + 0.05);
  }
  play(what: string, size = 0.5, rel = 0) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const pan = Math.sin(wrap(rel)),
      r = Math.random;
    switch (what) {
      case 'tick':
        this.hiss(this.noise, 'bandpass', 1900, 1200, 3, 0.035, 0.16, 0, 0, 0.02);
        this.hiss(this.brown, 'lowpass', 300, 160, 1, 0.06, 0.3, 0, 0, 0.05);
        break;
      case 'lever':
        this.hiss(this.noise, 'bandpass', 900, 500, 4, 0.06, 0.2, -0.3, 0, 0.12);
        this.hiss(this.noise, 'bandpass', 2300, 1500, 9, 0.09, 0.12, -0.3, 0.07, 0.2);
        break;
      case 'ping':
        this.tone(1180, 1165, 1.5, 0.2, 0, 0, 1.3);
        this.tone(2360, 2330, 0.35, 0.03, 0, 0, 1);
        break;
      case 'foeping': {
        const v = 0.05 + size * 0.2;
        this.tone(1560, 1530, 0.8, v, pan, 0, 1.5);
        this.tone(1562, 1531, 0.6, v * 0.3, pan * 0.4, 0.42, 1.8);
        // It rings on the hull
        if (size > 0.5) this.hiss(this.noise, 'bandpass', 3100, 2900, 30, 0.5, v * 0.7, pan, 0.02, 0.6);
        break;
      }
      case 'creak': {
        const n = 2 + Math.floor(size * 4);
        for (let i = 0; i < n; i++) {
          const f = 90 + r() * 210;
          this.hiss(
            this.brown,
            'bandpass',
            f,
            f * (0.72 + r() * 0.5),
            18,
            0.35 + r() * 0.9,
            (0.5 + size) * 1.5,
            r() * 1.4 - 0.7,
            i * (0.16 + r() * 0.3),
            0.9,
            0.07,
          );
          if (r() < 0.5)
            this.hiss(this.noise, 'bandpass', f * 5, f * 4.4, 26, 0.22, 0.08 + size * 0.12, r() - 0.5, i * 0.25, 0.8, 0.03);
        }
        break;
      }
      case 'launch':
        this.hiss(this.brown, 'lowpass', 420, 90, 1, 1.1, 1.6, 0, 0, 0.4, 0.02);
        this.hiss(this.noise, 'bandpass', 1500, 280, 0.8, 1.6, 0.18, 0, 0.05, 0.6, 0.05);
        break;
      case 'splash':
        this.hiss(this.noise, 'bandpass', 900, 260, 0.9, 0.6, 0.12, pan, 0, 0.8, 0.02);
        this.hiss(this.brown, 'lowpass', 220, 80, 1, 0.5, 0.6, pan, 0.02, 0.6);
        break;
      case 'click':
        this.hiss(this.noise, 'bandpass', 2600, 2200, 14, 0.05, 0.22, pan, 0, 0.5);
        break;
      case 'blast': {
        const v = 0.3 + size * 2.6;
        this.play('click', 0.5, rel);
        this.hiss(this.brown, 'lowpass', 900 * (0.3 + size), 55, 0.8, 1.6 + size * 2.4, v, pan * 0.6, 0.05, 0.9, 0.012);
        this.hiss(this.noise, 'lowpass', 1500 * size + 200, 90, 0.5, 0.7 + size, 0.4 * size, pan * 0.6, 0.05, 0.7, 0.01);
        this.tone(64, 26, 1.1, 0.5 * size, 0, 0.05, 0.2);
        if (size > 0.5) this.hiss(this.noise, 'bandpass', 3600, 2600, 6, 0.8, 0.09, 0.3, 0.25, 0.4, 0.05); // things rattle
        break;
      }
      case 'break':
        // A ship coming apart: long groans
        for (let i = 0; i < 6; i++) {
          const f = 60 + r() * 150;
          this.hiss(
            this.brown,
            'bandpass',
            f,
            f * (0.5 + r() * 0.4),
            14,
            1.2 + r() * 1.8,
            1.7 * size,
            pan,
            1.4 + i * 0.9 + r() * 0.4,
            1.4,
            0.3,
          );
        }
        break;
      case 'torpedo':
        for (let i = 0; i < 9; i++) this.hiss(this.noise, 'bandpass', 2400, 2700, 7, 0.07, 0.05, pan, i * 0.085, 0.6);
        this.tone(520, 540, 0.9, 0.018, pan, 0, 1, 'triangle');
        break;
      case 'decoy':
        this.hiss(this.noise, 'bandpass', 700, 2600, 0.8, 1.8, 0.16, 0, 0, 0.6, 0.1);
        break;
      case 'chain':
        for (let i = 0; i < 4; i++)
          this.hiss(this.noise, 'bandpass', 3000 + r() * 1400, 2600, 28, 0.16, 0.16, pan, i * 0.12 + r() * 0.05, 0.9);
        break;
      case 'contact':
        this.tone(392, 390, 0.5, 0.04, pan * 0.6, 0, 0.9);
        break;
      case 'good':
        this.tone(294, 293, 1.6, 0.06, -0.2, 0, 1);
        this.tone(440, 439, 1.8, 0.05, 0.2, 0.22, 1);
        break;
      case 'bad':
        this.tone(147, 139, 2.6, 0.1, 0, 0, 1.1);
        break;
      case 'scope':
        this.hiss(this.noise, 'bandpass', 500, 900, 5, 0.7, 0.07, 0, 0, 0.2, 0.15);
        this.hiss(this.noise, 'bandpass', 1700, 1400, 8, 0.07, 0.2, 0, 0.68, 0.2);
        break;
    }
  }
}
