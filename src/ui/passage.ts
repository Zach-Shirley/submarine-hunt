// The patrol chart: worn paper under a lamp, with the boat's track drawn on it in red pencil.
import { clamp, noise, rng, smooth } from '../sim/math.ts';
import { HARBOUR, HOME, KINDS, LEGS, WATERS, meets, places, type Tour } from '../sim/tour.ts';

let paper: HTMLCanvasElement | null = null,
  made = '';
/** The sea and the land, drawn once for each patrol and size. */
function sheet(seed: number, W: number, H: number) {
  const key = `${seed} ${W} ${H}`;
  if (paper && made === key) return paper;
  made = key;
  const c = (paper = document.createElement('canvas')),
    w = (c.width = Math.round(W)),
    h = (c.height = Math.round(H)),
    g = c.getContext('2d')!,
    im = g.createImageData(w, h),
    d = new Float32Array(w * h),
    k = 1 / Math.max(260, h);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = i / w,
        y = j / h,
        u = i * k,
        v = j * k,
        n =
          noise(u * 3.4, v * 3.4, seed + 1) * 0.6 + noise(u * 9, v * 9, seed + 2) * 0.28 + noise(u * 24, v * 24, seed + 3) * 0.12;
      // Land behind the harbour in the south-west, and round home in the north-east
      const a = smooth(0.3, 0.02, Math.hypot(x - 0.0, (y - 0.95) * 0.62)),
        b = smooth(0.25, 0.02, Math.hypot(x - 1.01, (y - 0.17) * 0.7)),
        low = smooth(0.86, 1.06, y + (noise(u * 2, 3, seed) - 0.5) * 0.2) * 0.75;
      d[j * w + i] = Math.max(a, b, low) * 1.25 + (n - 0.5) * 0.9;
    }
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const q = j * w + i,
        v = d[q],
        x = i / w,
        y = j / h,
        right = d[q + (i < w - 1 ? 1 : 0)],
        down = d[q + (j < h - 1 ? w : 0)],
        slope = Math.hypot(right - v, down - v) + 1e-5,
        land = v > 0.52,
        step = 0.13,
        line = clamp(1.1 - (Math.abs(v / step - Math.round(v / step)) * step) / slope, 0, 1),
        coast = clamp(1.7 - Math.abs(v - 0.52) / slope, 0, 1),
        grain = (noise(i * 0.8, j * 0.8, 5) - 0.5) * 9 + (noise(i * 0.02, j * 0.02, 6) - 0.5) * 26,
        ice = smooth(0.3, 0.2, y + (noise(x * 12, y * 7, seed + 8) - 0.5) * 0.12) * (1 - b2(x)),
        lamp = 1.12 - 0.62 * smooth(0.1, 0.95, Math.hypot(x - 0.5, (y - 0.45) * 0.8));
      let R = land ? 168 : 138 - smooth(0.3, -0.35, v) * 42,
        G = land ? 138 : 138 - smooth(0.3, -0.35, v) * 26,
        B = land ? 88 : 116 - smooth(0.3, -0.35, v) * 10;
      const ink = Math.max(coast * 0.9, land ? 0 : line * 0.2);
      if (land) {
        const hill = (right - v) * 260;
        R += hill;
        G += hill;
        B += hill;
      }
      if (ice && !land) {
        const crack = Math.abs(noise(i * k * 16, j * k * 16, seed + 30) - 0.5) < 0.025 ? 0.55 : 0;
        R += (196 - R) * ice * (0.8 - crack);
        G += (206 - G) * ice * (0.8 - crack);
        B += (204 - B) * ice * (0.8 - crack);
      }
      R = (R * (1 - ink) + 40 * ink + grain) * lamp;
      G = (G * (1 - ink) + 38 * ink + grain) * lamp;
      B = (B * (1 - ink) + 40 * ink + grain * 0.8) * lamp * 0.94;
      im.data.set([R, G, B, 255], q * 4);
    }
  g.putImageData(im, 0, 0);
  g.strokeStyle = 'rgba(45,38,30,.2)';
  g.lineWidth = 1;
  const s = Math.max(54, h / 6);
  for (let x = s / 2; x < w; x += s) g.strokeRect(Math.round(x) + 0.5, -2, s, h + 4);
  for (let y = s / 2; y < h; y += s) g.strokeRect(-2, Math.round(y) + 0.5, w + 4, s);
  // Depths in small figures
  const r = rng(seed + 4);
  g.fillStyle = 'rgba(38,40,44,.5)';
  g.font = `600 ${Math.round(clamp(h / 34, 9, 13))}px "Sofia Sans Condensed"`;
  for (let i = 0; i < (w * h) / 5200; i++) {
    const x = r() * w,
      y = r() * h,
      v = d[Math.floor(y) * w + Math.floor(x)];
    if (v < 0.36) g.fillText(String(Math.round(190 - v * 260)), x, y);
  }
  return c;
}
const b2 = (x: number) => smooth(0.72, 0.9, x);
export interface Pin {
  x: number;
  y: number;
}
/** Draws it all, and gives back where each choice is, so the page can put its buttons there. */
export function passage(canvas: HTMLCanvasElement, t: Tour, W: number, H: number, hot = -1): Pin[] {
  const d = Math.min(2, devicePixelRatio || 1),
    g = canvas.getContext('2d')!,
    X = (x: number) => 10 + x * (W - 20),
    Y = (y: number) => 10 + y * (H - 20),
    fs = clamp(H / 19, 13, 17);
  if (canvas.width !== Math.round(W * d) || canvas.height !== Math.round(H * d)) {
    canvas.width = Math.round(W * d);
    canvas.height = Math.round(H * d);
  }
  g.setTransform(d, 0, 0, d, 0, 0);
  g.drawImage(sheet(t.seed, W, H), 0, 0, W, H);
  g.lineCap = g.lineJoin = 'round';
  const r = rng(t.seed + 9),
    /** A hand-drawn line: it wanders a little. */
    draw = (ax: number, ay: number, bx: number, by: number, bow = 0) => {
      const l = Math.hypot(bx - ax, by - ay),
        nx = -(by - ay) / l,
        ny = (bx - ax) / l;
      g.beginPath();
      g.moveTo(ax, ay);
      for (let i = 1; i <= 12; i++) {
        const k = i / 12,
          o = Math.sin(k * Math.PI) * bow + (i < 12 ? (r() - 0.5) * 1.6 : 0);
        g.lineTo(ax + (bx - ax) * k + nx * o, ay + (by - ay) * k + ny * o);
      }
      g.stroke();
    },
    word = (s: string, x: number, y: number, size = fs, color = '#1c1310', align: CanvasTextAlign = 'center') => {
      g.font = `700 ${size}px "Sofia Sans Condensed"`;
      g.textAlign = align;
      g.textBaseline = 'middle';
      g.lineWidth = 4;
      g.strokeStyle = 'rgba(190,178,142,.72)';
      g.strokeText(s, x, y);
      g.fillStyle = color;
      g.fillText(s, x, y);
    };
  let at = HARBOUR as Pin;
  g.fillStyle = '#1c1310';
  for (const [p, s] of [
    [HARBOUR, 'Harbour'],
    [HOME, 'Home'],
  ] as const) {
    g.fillStyle = '#1c1310';
    g.beginPath();
    g.arc(X(p.x), Y(p.y), 5, 0, 7);
    g.fill();
    word(s, X(p.x) + (p === HOME ? 2 : 0), Y(p.y) + (p === HOME ? -15 : 17), fs);
  }
  // Where the boat has been
  for (const s of t.log) {
    g.strokeStyle = '#a3261a';
    g.lineWidth = 3;
    draw(X(at.x), Y(at.y), X(s.x), Y(s.y), 5);
    at = s;
  }
  for (const s of t.log) {
    const x = X(s.x),
      y = Y(s.y);
    g.strokeStyle = g.fillStyle = '#8e1c12';
    g.lineWidth = 2.6;
    g.beginPath();
    if (s.won) g.arc(x, y, 5, 0, 7);
    else {
      g.moveTo(x - 5, y - 5);
      g.lineTo(x + 5, y + 5);
      g.moveTo(x + 5, y - 5);
      g.lineTo(x - 5, y + 5);
    }
    s.won ? g.fill() : g.stroke();
    // A small broken ship for each one sunk
    for (let i = 0; i < Math.min(4, s.sunk); i++) {
      const a = x + 13 + i * 13,
        b = y + 9;
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(a - 5, b - 2);
      g.lineTo(a - 1, b + 2);
      g.lineTo(a + 3, b - 5);
      g.moveTo(a + 1, b + 3);
      g.lineTo(a + 6, b - 3);
      g.stroke();
    }
  }
  if (t.state === 'home') {
    g.strokeStyle = '#a3261a';
    g.lineWidth = 3;
    draw(X(at.x), Y(at.y), X(HOME.x), Y(HOME.y), 3);
    return [];
  }
  // The Kestrel, as many days behind as it is
  const path: Pin[] = [HARBOUR, ...t.log];
  {
    const b = path[Math.max(0, path.length - 1 - Math.max(0, !t.met && t.leg >= 2 ? 0 : t.lead))],
      x = X(b.x) - (path.length > 1 ? 16 : -62),
      y = Y(b.y) + (path.length > 1 ? 24 + (t.lead <= 0 ? 4 : 0) : 40);
    g.strokeStyle = 'rgba(20,26,34,.75)';
    g.setLineDash([2, 6]);
    g.lineWidth = 2;
    draw(x, y, X(at.x) - 9, Y(at.y) + 9, -7);
    g.setLineDash([]);
    g.fillStyle = '#141c26';
    g.beginPath();
    g.moveTo(x - 15, y);
    g.lineTo(x + 15, y);
    g.lineTo(x + 10, y + 6);
    g.lineTo(x - 12, y + 6);
    g.moveTo(x - 7, y);
    g.lineTo(x - 7, y - 6);
    g.lineTo(x + 4, y - 6);
    g.lineTo(x + 4, y);
    g.moveTo(x - 2, y - 6);
    g.lineTo(x - 1, y - 13);
    g.lineTo(x, y - 6);
    g.fill();
    word('Kestrel', x, y + 17, fs * 0.92, '#141c26');
  }
  const l = places(t),
    pins = l.map((p) => ({ x: X(p.x), y: Y(p.y) }));
  l.forEach((p, i) => {
    const { x, y } = pins[i],
      on = i === hot;
    g.strokeStyle = on ? '#a3261a' : 'rgba(40,26,20,.72)';
    g.lineWidth = on ? 3 : 2;
    g.setLineDash(on ? [] : [7, 7]);
    draw(X(at.x), Y(at.y), x, y, i % 2 ? 6 : -6);
    g.setLineDash([]);
    g.fillStyle = on ? '#b3281b' : 'rgba(206,194,158,.94)';
    g.strokeStyle = on ? '#5f1109' : '#2a1c16';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(x, y, 12, 0, 7);
    g.fill();
    g.stroke();
    g.fillStyle = on ? '#fff2e2' : '#1c1310';
    g.font = `700 15px "Sofia Sans Condensed"`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(i + 1), x, y + 1);
    const right = x > W - 90;
    word(KINDS[p.kind].name, x + (right ? -18 : 18), y - (W > 560 ? 8 : 0), fs, '#1c1310', right ? 'right' : 'left');
    if (W > 560)
      word(
        WATERS[p.water].name,
        x + (right ? -18 : 18),
        y + 9,
        fs * 0.84,
        meets(t, p) ? '#1c1310' : '#2c3c44',
        right ? 'right' : 'left',
      );
  });
  // The boat itself
  const x = X(at.x),
    y = Y(at.y),
    to = pins[Math.max(0, hot)] ?? pins[0];
  g.save();
  g.translate(x, y);
  g.rotate(Math.atan2(to.y - y, to.x - x));
  g.fillStyle = '#e9e1cc';
  g.strokeStyle = '#140d0a';
  g.lineWidth = 2;
  g.beginPath();
  g.ellipse(0, 0, 15, 4.6, 0, 0, 7);
  g.fill();
  g.stroke();
  g.fillStyle = '#140d0a';
  g.fillRect(-2, -2, 7, 4);
  g.restore();
  void LEGS;
  return pins;
}
