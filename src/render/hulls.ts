// Every vessel in the game, built from shaped hulls. One unit is one metre; bows point to -z and the waterline is y = 0.
import * as THREE from 'three';
import { Kit, skin } from './kit.ts';
import { rng } from '../sim/math.ts';
import type { Kind } from '../sim/types.ts';

export interface Model {
  group: THREE.Group;
  length: number;
  /** Things that turn: propellers and radar. */ spin: { o: THREE.Object3D; axis: 'x' | 'y' | 'z'; k: number }[];
  /** Where smoke leaves. */ smoke: [number, number, number][];
}
export function hullMaterials(tex: THREE.Texture): Record<string, THREE.Material> {
  const light = { uCaus: { value: 0 }, uSeaT: { value: 0 } },
    wear = (m: THREE.MeshStandardMaterial) => {
      m.onBeforeCompile = (s) => {
        s.uniforms.uWear = { value: tex };
        Object.assign(s.uniforms, light);
        s.vertexShader = s.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vON; varying vec3 vWp;')
          .replace(
            '#include <begin_vertex>',
            '#include <begin_vertex>\nvO = position; vON = normal; vWp = (modelMatrix * vec4(position, 1.0)).xyz;',
          );
        s.fragmentShader = s.fragmentShader
          .replace(
            '#include <common>',
            '#include <common>\nvarying vec3 vO; varying vec3 vON; varying vec3 vWp; uniform sampler2D uWear; uniform float uCaus, uSeaT;',
          )
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
            vec3 an = abs(vON); vec2 wu = an.x > 0.6 ? vO.zy : an.y > 0.6 ? vO.xz : vO.xy;
            vec4 w1 = texture2D(uWear, wu / 23.0), w2 = texture2D(uWear, vec2(wu.x / 3.1, wu.y / 24.0));
            // Plates, streaks of rust under the edges, salt near the waterline
            vec2 pl = abs(fract(vec2(wu.x / 7.0 + step(0.5, fract(wu.y / 5.2)) * 0.5, wu.y / 2.6)) - 0.5);
            diffuseColor.rgb *= 0.86 + 0.28 * w1.r; diffuseColor.rgb *= 1.0 - 0.16 * smoothstep(0.485, 0.5, max(pl.x, pl.y)) * step(an.y, 0.7);
            float rust = smoothstep(0.56, 0.74, w2.g * 0.62 + w1.b * 0.42) * step(an.y, 0.75);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.07, 0.036), rust * 0.34);
            float salt = smoothstep(1.7, 0.2, abs(vO.y - 0.4)) * smoothstep(0.4, 0.62, w1.g); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.44, 0.4), salt * 0.12);
            // Moonlight, broken up by the waves, running over the hull
            vec2 cp = vWp.xz + vWp.y * 0.3; float ca = pow(1.0 - abs(texture2D(uWear, cp / 27.0 + uSeaT * 0.016).r + texture2D(uWear, cp / 19.0 - uSeaT * 0.02).g - 1.0) * 1.8, 6.0);
            diffuseColor.rgb *= 1.0 + max(ca, 0.0) * uCaus * smoothstep(-0.1, 0.7, vON.y);`,
          );
      };
      return m;
    },
    paint = wear(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68, metalness: 0.25, side: THREE.DoubleSide }),
    ),
    steel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.85 }),
    glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  for (const m of [paint, steel, glow]) m.userData.shared = true;
  paint.userData.light = light;
  return { paint, steel, glow };
}
interface Lines {
  length: number;
  beam: number;
  draft: number;
  side: number;
  /** Extra height at the bow and stern. */ bow: number;
  stern: number;
  /** How far the bow leans forward. */ rake: number;
  /** Fullness of the ends: 0 sharp, 1 blunt. */ full: number;
}
/** A ship's hull in two paints, and its deck. */
function hull(k: Kit, l: Lines, top: string, under: string, deck: string) {
  const N = 34,
    half = (u: number) => {
      const a = Math.min(1, u / (0.36 - l.full * 0.2)),
        b = Math.min(1, (1 - u) / (0.24 - l.full * 0.1));
      return (l.beam / 2) * Math.pow(Math.sin((a * Math.PI) / 2), 0.8) * (0.62 + 0.38 * Math.sin((b * Math.PI) / 2));
    },
    sheer = (u: number) => l.side + l.bow * Math.max(0, 1 - u / 0.4) ** 2 + l.stern * Math.max(0, (u - 0.72) / 0.28) ** 2,
    up: [number, number, number][][] = [],
    low: [number, number, number][][] = [],
    lid: [number, number, number][][] = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N,
      w = Math.max(0.02, half(u)),
      h = sheer(u),
      z = (u - 0.5) * l.length,
      fine = Math.min(1, u / 0.3),
      lean = (y: number) => (u < 0.3 ? -l.rake * (1 - u / 0.3) * Math.max(0, (y + l.draft) / (h + l.draft)) : 0),
      flare = (y: number) =>
        w *
        (y >= 0
          ? 1 + 0.12 * (1 - fine) * (y / h)
          : Math.pow(Math.max(0, 1 - (-y / l.draft) ** 3.4), 0.5) * (0.55 + 0.45 * fine) + 0.02),
      keel = u > 0.86 ? 1 - ((u - 0.86) / 0.14) * 0.62 : 1,
      side = (ys: number[], q: 1 | -1) => ys.map((y): [number, number, number] => [q * flare(y), y, z + lean(y)]),
      Y = [0, 0.34, 0.68, 1].map((f) => f * h),
      D = [-1, -0.92, -0.72, -0.45, -0.2, 0].map((f) => f * l.draft * keel);
    up.push([...side([...Y].reverse(), -1), ...side(Y, 1)]);
    low.push([...side([...D].reverse(), -1), ...side(D, 1)]);
    lid.push([
      [-flare(h) + 0.05, h - 0.9, z + lean(h)],
      [0, h - 0.75, z + lean(h)],
      [flare(h) - 0.05, h - 0.9, z + lean(h)],
    ]);
  }
  // The two halves are separate strips so the keel and deck edges stay sharp
  const half2 = (r: [number, number, number][][], a: number, b: number) => r.map((q) => q.slice(a, b));
  k.add('paint', skin(half2(up, 0, 4)), top).add('paint', skin(half2(up, 4, 8)), top);
  k.add('paint', skin(half2(low, 0, 6)), under).add('paint', skin(half2(low, 6, 12)), under);
  k.add('paint', skin(lid.map((r) => [...r].reverse())), deck);
  const end = up[N],
    s = new THREE.Shape();
  end.forEach((p, i) => (i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1])));
  low[N].slice(6)
    .reverse()
    .forEach((p) => s.lineTo(p[0], p[1]));
  low[N].slice(0, 6)
    .reverse()
    .forEach((p) => s.lineTo(p[0], p[1]));
  k.add('paint', new THREE.ShapeGeometry(s), top, { at: [0, 0, end[0][2]] });
  return { half, sheer, z: (u: number) => (u - 0.5) * l.length };
}
const rails = (
  k: Kit,
  half: (u: number) => number,
  sheer: (u: number) => number,
  len: number,
  a: number,
  b: number,
  c: string,
) => {
  for (const q of [-1, 1]) {
    let last: [number, number, number] | null = null;
    for (let u = a; u <= b + 1e-6; u += 0.025) {
      const p: [number, number, number] = [q * half(u) * 0.985, sheer(u), (u - 0.5) * len];
      k.rod('steel', p, [p[0], p[1] + 1.05, p[2]], 0.035, c, 4);
      if (last)
        for (const h of [0.55, 1.05]) k.rod('steel', [last[0], last[1] + h, last[2]], [p[0], p[1] + h, p[2]], 0.025, c, 3);
      last = p;
    }
  }
};
const ports = (k: Kit, x: number, y: number, z0: number, z1: number, n: number, lit: number, r: () => number) => {
  for (let i = 0; i < n; i++)
    for (const q of [-1, 1]) {
      const on = r() < lit;
      k.add(on ? 'glow' : 'steel', new THREE.CircleGeometry(0.24, 8), on ? '#ffb765' : '#0c1013', {
        at: [q * x, y, z0 + ((z1 - z0) * i) / Math.max(1, n - 1)],
        turn: [0, (q * Math.PI) / 2, 0],
      });
    }
};
const windows = (k: Kit, w: number, y: number, z: number, n: number, lit: number, r: () => number, h = 0.75) => {
  for (let i = 0; i < n; i++) {
    const on = r() < lit;
    k.add(on ? 'glow' : 'steel', new THREE.PlaneGeometry((w / n) * 0.72, h), on ? '#ffc27a' : '#0d1318', {
      at: [(i - (n - 1) / 2) * (w / n), y, z],
      turn: [0, Math.PI, 0],
    });
  }
};
function funnel(k: Kit, x: number, y: number, z: number, r: number, h: number, c: string, band: string) {
  k.add('paint', new THREE.CylinderGeometry(r * 0.9, r, h, 18, 1, true), c, {
    at: [x, y + h / 2, z],
    size: [0.8, 1, 1.25],
    turn: [0.08, 0, 0],
  });
  k.add('paint', new THREE.CylinderGeometry(r * 0.93, r * 0.95, h * 0.17, 18, 1, true), band, {
    at: [x, y + h * 0.7, z + 0.14],
    size: [0.81, 1, 1.26],
    turn: [0.08, 0, 0],
  });
  k.add('paint', new THREE.TorusGeometry(r * 0.9, 0.1, 6, 18), '#15181a', {
    at: [x, y + h, z + h * 0.08],
    turn: [Math.PI / 2 + 0.08, 0, 0],
    size: [0.8, 1.25, 1],
  });
  k.add('paint', new THREE.CircleGeometry(r * 0.88, 16), '#050505', {
    at: [x, y + h - 0.35, z + h * 0.07],
    turn: [-Math.PI / 2, 0, 0],
    size: [0.8, 1.25, 1],
  });
  k.rod('steel', [x + r * 0.75, y, z - r], [x + r * 0.7, y + h + 1, z - r * 0.8], 0.09, '#6a6f70', 6);
}
function mast(k: Kit, x: number, y: number, z: number, h: number, c: string, arms = 2) {
  k.rod('paint', [x, y, z], [x, y + h, z], 0.2, c, 7, 0.09);
  for (let i = 0; i < arms; i++)
    k.rod('paint', [x - 2.4 + i * 0.6, y + h * (0.6 + i * 0.2), z], [x + 2.4 - i * 0.6, y + h * (0.6 + i * 0.2), z], 0.07, c, 5);
  for (const q of [-1, 1]) k.rod('steel', [x, y + h * 0.9, z], [x + q * 3.4, y, z + 3.4], 0.025, '#555a5c', 3);
}
function derrick(k: Kit, z: number, y: number, c: string, h = 13) {
  for (const q of [-1, 1]) {
    k.rod('paint', [q * 2.6, y, z], [q * 2.6, y + h, z], 0.36, c, 9, 0.24);
    for (const s of [-1, 1]) {
      k.rod('paint', [q * 2.6, y + 1.6, z + s * 0.4], [q * 3.8, y + h * 0.72, z + s * 9], 0.17, c, 6, 0.1);
      k.rod('steel', [q * 2.6, y + h - 0.4, z], [q * 3.8, y + h * 0.72, z + s * 9], 0.03, '#4c5052', 3);
      k.rod('steel', [q * 3.8, y + h * 0.72, z + s * 9], [q * 3.5, y + 1.2, z + s * 8.6], 0.03, '#4c5052', 3);
    }
  }
  k.box('paint', 6.2, 0.5, 0.6, c, { at: [0, y + h - 0.6, z] });
}
const boat = (k: Kit, x: number, y: number, z: number) => {
  k.add('paint', new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), '#8d8570', {
    at: [x, y + 0.9, z],
    size: [1, 0.95, 3.3],
  });
  k.add('paint', new THREE.CircleGeometry(1, 12), '#4f4a3d', {
    at: [x, y + 0.9, z],
    turn: [-Math.PI / 2, 0, 0],
    size: [1, 3.3, 1],
  });
  for (const q of [-1, 1])
    k.pipe(
      'steel',
      [
        [x * 0.86, y - 0.6, z + q * 2.2],
        [x * 0.9, y + 2.1, z + q * 2.2],
        [x, y + 2.3, z + q * 2.2],
      ],
      0.08,
      '#6a6e6f',
      5,
    );
};
function screw(r: number, blades: number): THREE.Group {
  const k = new Kit(),
    g = new THREE.Shape();
  g.moveTo(-0.12, 0)
    .quadraticCurveTo(-0.55, 0.5, -0.24, 1)
    .quadraticCurveTo(0.1, 1.08, 0.34, 0.85)
    .quadraticCurveTo(0.42, 0.4, 0.12, 0);
  for (let i = 0; i < blades; i++) {
    const b = new THREE.ExtrudeGeometry(g, {
      depth: 0.05,
      bevelEnabled: true,
      bevelSize: 0.02,
      bevelThickness: 0.02,
      bevelSegments: 1,
      curveSegments: 6,
    });
    b.rotateY(0.6);
    b.scale(r, r, r);
    b.rotateZ((i / blades) * Math.PI * 2);
    k.add('steel', b, '#8a6a35');
  }
  k.add('steel', new THREE.ConeGeometry(r * 0.2, r * 0.6, 10), '#7a5d30', { turn: [Math.PI / 2, 0, 0], at: [0, 0, r * 0.2] });
  return k.build(shared!);
}
let shared: Record<string, THREE.Material> | null = null;

function submarine(foe: boolean): Model {
  const k = new Kit(),
    L = 68,
    R = 3.3,
    body = foe ? '#2e3534' : '#262b30',
    dark = '#14171a';
  // Pressure hull: a long smooth body with a full nose and a drawn-out tail
  const rows: [number, number, number][][] = [],
    ring = (u: number) =>
      u < 0.16
        ? Math.sqrt(1 - (1 - u / 0.16) ** 2.1)
        : u > 0.62
          ? Math.cos((((u - 0.62) / 0.38) * Math.PI) / 2) ** 0.72 * 0.96 + 0.04
          : 1;
  for (let i = 0; i <= 44; i++) {
    const u = (i / 44) ** 1.12,
      r = Math.max(0.03, ring(u)) * R,
      z = (u - 0.47) * L;
    rows.push(
      Array.from({ length: 23 }, (_, j) => {
        const a = (j / 22) * Math.PI * 2;
        return [Math.sin(a) * r, -Math.cos(a) * r * 1.04, z];
      }),
    );
  }
  k.add('paint', skin(rows), body);
  // The deck casing along the top, with drain slots
  const deck: [number, number, number][][] = [];
  for (let i = 0; i <= 24; i++) {
    const u = i / 24,
      z = lerpN(-28.5, 23, u),
      w = 1.75 * Math.min(1, Math.sin(Math.min(1, u / 0.14) * 1.57), 0.12 + Math.sin(Math.min(1, (1 - u) / 0.4) * 1.57)),
      y = R + 0.75 - 0.5 * Math.max(0, (u - 0.7) / 0.3) ** 2;
    deck.push([
      [-w - 0.55, R * 0.74 - (u > 0.8 ? (u - 0.8) * 5 : 0), z],
      [-w, y - 0.12, z],
      [-w * 0.8, y, z],
      [w * 0.8, y, z],
      [w, y - 0.12, z],
      [w + 0.55, R * 0.74 - (u > 0.8 ? (u - 0.8) * 5 : 0), z],
    ]);
  }
  k.add('paint', skin(deck), foe ? '#39413f' : '#30363c');
  for (let i = 0; i < 30; i++)
    for (const q of [-1, 1])
      k.box('paint', 0.05, 0.26, 0.72, dark, { at: [q * 2.02, R + 0.2, -22 + i * 1.32], turn: [0, 0, q * 0.42] }, 0);
  for (let i = 0; i < 34; i++) k.box('paint', 2.3, 0.03, 0.06, dark, { at: [0, R + 0.77, -24 + i * 1.3] }, 0);
  // Tower: a rounded wing shape with a raised bridge
  const foil = (w: number, a: number, b: number) =>
    Array.from({ length: 25 }, (_, j): [number, number] => {
      const t = (j / 24) * Math.PI * 2,
        c = Math.cos(t);
      return [Math.sin(t) * w * (c < 0 ? 1 : 1 - 0.32 * c ** 2), c < 0 ? c * a : c * b];
    });
  const tower: [number, number, number][][] = [
    [0, 1.12, 5.1, 7.2],
    [1.2, 1.02, 4.7, 6.6],
    [4.4, 0.96, 4.4, 5.6],
    [4.9, 0.8, 4.1, 5.1],
    [5, 0.02, 0.4, 0.6],
  ].map(([y, w, a, b]) => foil(w * 1.25, a, b).map(([x, z]): [number, number, number] => [x, R + 0.5 + y, z - 5]));
  k.add('paint', skin(tower), foe ? '#333b3a' : '#2b3137');
  k.box('paint', 1.5, 0.9, 2, dark, { at: [0, R + 5.4, -7.4] }, 0.2);
  for (const q of [-1, 1]) {
    k.box('steel', 0.5, 0.26, 0.06, '#0a1014', { at: [q * 0.42, R + 5.5, -8.43] }, 0.02);
    // Diving planes, front and back
    const plane = (x: number, y: number, z: number, w: number, d: number) => {
      const s = new THREE.Shape();
      s.moveTo(0, -d / 2)
        .lineTo(w, -d * 0.28)
        .quadraticCurveTo(w + 0.3, 0, w, d * 0.36)
        .lineTo(0, d / 2);
      const g = new THREE.ExtrudeGeometry(s, {
        depth: 0.14,
        bevelEnabled: true,
        bevelSize: 0.1,
        bevelThickness: 0.1,
        bevelSegments: 2,
      });
      g.rotateX(Math.PI / 2);
      if (q < 0) g.scale(-1, 1, 1);
      k.add('paint', g, body, { at: [q * x, y, z] });
    };
    plane(2.6, 1.1, -23, 3.1, 2.5);
    plane(0.9, 0, 27.5, 3.4, 2.6);
    // Torpedo doors
    for (const y of [0.55, -0.75])
      k.add('paint', new THREE.TorusGeometry(0.46, 0.06, 6, 18), dark, { at: [q * 1.05, y, -30.6], turn: [0.1, q * 0.5, 0] });
  }
  for (const y of [1, -1]) {
    const s = new THREE.Shape();
    s.moveTo(-1.5, 0).lineTo(-0.8, 3.4).lineTo(1.1, 3.4).lineTo(1.5, 0);
    const g = new THREE.ExtrudeGeometry(s, {
      depth: 0.16,
      bevelEnabled: true,
      bevelSize: 0.1,
      bevelThickness: 0.1,
      bevelSegments: 2,
    });
    g.rotateY(-Math.PI / 2);
    k.add('paint', g, body, { at: [0.08, y * 0.7, 27.6], turn: [y < 0 ? Math.PI : 0, 0, 0] });
  }
  // Masts: periscope, radio, breathing pipe
  k.rod('steel', [0, R + 5, -5.6], [0, R + 10.4, -5.6], 0.17, '#5b6468', 10);
  k.box('steel', 0.34, 0.5, 0.42, '#454d51', { at: [0, R + 10.5, -5.62] }, 0.1);
  k.rod('steel', [0.1, R + 5, -3.9], [0.1, R + 8.2, -3.9], 0.1, '#50585c', 8);
  k.rod('steel', [0, R + 5, -2.4], [0, R + 7, -2.4], 0.28, '#3c4346', 10);
  k.box('steel', 0.7, 0.7, 1, '#3c4346', { at: [0, R + 7.2, -2.4] }, 0.15);
  for (const [a, b] of [
    [-8.6, -27.6],
    [2.2, 22],
  ])
    k.rod('steel', [0, R + 5.2, a], [0, R + 1, b], 0.025, '#4c5456', 4);
  k.rod('steel', [-1.6, R + 1.7, -11], [1.6, R + 1.7, -11], 0.03, '#4c5456', 4);
  const group = k.build(shared!),
    p = screw(1.55, 5);
  p.position.set(0, 0, 33.9);
  group.add(p);
  return { group, length: L, spin: [{ o: p, axis: 'z', k: 1.4 }], smoke: [] };
}
const lerpN = (a: number, b: number, k: number) => a + (b - a) * k;
function freighter(r: () => number): Model {
  const k = new Kit(),
    L = 112,
    B = 15.5,
    coat = ['#3b4044', '#2f3a3f', '#46413c'][Math.floor(r() * 3)],
    house = ['#7a7466', '#6d706c', '#857f6e'][Math.floor(r() * 3)],
    h = hull(
      k,
      { length: L, beam: B, draft: 6.6, side: 5.6, bow: 3.6, stern: 1.6, rake: 5, full: 0.55 },
      coat,
      '#552019',
      '#4d4438',
    );
  const D = 4.8;
  for (const [z, w] of [
    [-33, 9],
    [-17, 10],
    [21, 10],
    [35, 9],
  ]) {
    k.box('paint', w, 1.5, 10.5, '#3d3a34', { at: [0, D + 0.7, z] }, 0.12);
    for (let i = 0; i < 5; i++) k.box('paint', w + 0.12, 0.12, 0.4, '#5b574c', { at: [0, D + 1.5, z - 4 + i * 2] }, 0.02);
  }
  for (const z of [-25, 28]) derrick(k, z, D, '#8a8470');
  // Deck cargo under canvas
  for (let i = 0; i < 9; i++)
    k.box(
      'paint',
      2 + r() * 1.4,
      1.4 + r() * 1.2,
      2.6 + r(),
      ['#4c4a34', '#5a4c38', '#3f463e'][i % 3],
      { at: [(i % 2 ? 1 : -1) * (5.4 - r()), D + 0.9, [-36, -30, -20, -13, 17, 24, 32, 38, 41][i]] },
      0.2,
    );
  k.box('paint', 12.6, 3, 16, house, { at: [0, D + 1.5, 2] }, 0.14);
  k.box('paint', 11, 2.8, 11, house, { at: [0, D + 4.4, 0.6] }, 0.14);
  k.box('paint', 14.8, 0.22, 4.4, '#4a463c', { at: [0, D + 5.85, -4] }, 0.04);
  k.box('paint', 9.6, 2.6, 5, house, { at: [0, D + 7.1, -2.2] }, 0.14);
  k.box('paint', 10.2, 0.25, 5.8, '#35332d', { at: [0, D + 8.5, -2.2] }, 0.05);
  windows(k, 8.8, D + 7.4, -4.72, 7, 0.12, r);
  windows(k, 9.6, D + 4.5, -4.92, 6, 0.1, r, 0.6);
  ports(k, 6.32, D + 1.7, -4.6, 8.8, 7, 0.14, r);
  ports(k, 5.52, D + 4.6, -3.6, 5, 5, 0.14, r);
  funnel(k, 0, D + 5.8, 4, 1.75, 7.4, '#24272a', ['#8a2a22', '#a58a4a', '#38596a'][Math.floor(r() * 3)]);
  for (const q of [-1, 1]) {
    boat(k, q * 6.7, D + 3, 5.4);
    k.add('paint', new THREE.CylinderGeometry(0.34, 0.42, 2.1, 9), house, { at: [q * 3.6, D + 6.8, 5.6] });
    k.add('paint', new THREE.SphereGeometry(0.62, 9, 7), house, { at: [q * 3.6, D + 8, 5.4] });
  }
  k.box('paint', 9, 2.6, 7, house, { at: [0, D + 1.6, 47.5] }, 0.14);
  mast(k, 0, D + 1.4, -41, 13, '#8a8470', 1);
  mast(k, 0, D + 8.5, -1, 8, '#8a8470');
  rails(k, h.half, h.sheer, L, 0.05, 0.98, '#737772');
  k.rod('steel', [0, h.sheer(0) - 0.5, -53], [0, h.sheer(0) + 3.6, -54], 0.06, '#777b78', 5);
  for (const q of [-1, 1]) k.box('steel', 0.3, 1.8, 1.4, '#1b1d1f', { at: [q * 3.4, 4.6, -48], turn: [0, q * 0.42, 0] }, 0.08);
  return finish(k, L, [[0, D + 13.6, 4.8]], 2.4, 5, 53);
}
function tanker(r: () => number): Model {
  const k = new Kit(),
    L = 150,
    B = 20,
    h = hull(
      k,
      { length: L, beam: B, draft: 9, side: 4.2, bow: 4.2, stern: 2.6, rake: 5, full: 0.8 },
      '#2b2f33',
      '#5a2019',
      '#53291f',
    ),
    D = 3.4,
    house = '#7f7c70';
  // Pipes, valves and a raised walkway the length of the deck
  for (const x of [-3.4, -2.6, -1.8, 1.8, 2.6, 3.4])
    k.rod('steel', [x, D + 0.8, -48], [x, D + 0.8, 38], 0.21, x < 0 ? '#6a4a38' : '#66696a', 7);
  for (let z = -44; z < 40; z += 7) {
    k.box('paint', 8.4, 0.3, 0.36, '#494c4a', { at: [0, D + 0.45, z] }, 0.03);
    for (const x of [-6.6, 6.6]) {
      k.add('paint', new THREE.CylinderGeometry(0.75, 0.75, 0.9, 12), '#5c3025', { at: [x, D + 0.45, z + 2] });
      k.add('steel', new THREE.TorusGeometry(0.36, 0.05, 5, 12), '#8a2c22', {
        at: [x, D + 1.35, z + 2],
        turn: [Math.PI / 2, 0, 0],
      });
      k.rod('steel', [x, D + 0.8, z + 2], [x, D + 1.35, z + 2], 0.06, '#7b7f7c', 5);
    }
    k.rod('paint', [0, D, z], [0, D + 3, z], 0.12, '#66695f', 5);
  }
  k.box('paint', 1.5, 0.14, 88, '#5b5e58', { at: [0, D + 3, -4] }, 0.02);
  for (const x of [-0.7, 0.7]) k.rod('steel', [x, D + 4, -48], [x, D + 4, 40], 0.035, '#777b76', 4);
  k.box('paint', 11, 5.2, 7, house, { at: [0, D + 2.6, -20] }, 0.15);
  k.box('paint', 9, 2.7, 5.4, house, { at: [0, D + 6.5, -20.4] }, 0.15);
  windows(k, 8.4, D + 6.8, -23.12, 7, 0.12, r);
  k.box('paint', 16, 0.2, 3.4, '#494740', { at: [0, D + 5.3, -21.6] }, 0.03);
  k.box('paint', 16.5, 5.6, 20, house, { at: [0, D + 3.2, 55] }, 0.16);
  k.box('paint', 13, 2.8, 13, house, { at: [0, D + 7.3, 54] }, 0.16);
  ports(k, 8.27, D + 3.8, 47, 63, 9, 0.18, r);
  ports(k, 6.52, D + 7.4, 49, 59, 6, 0.18, r);
  windows(k, 12, D + 7.6, 47.45, 8, 0.12, r);
  funnel(k, 0, D + 8.6, 57, 2.3, 8.2, '#1f2224', '#9a6a2a');
  for (const q of [-1, 1]) boat(k, q * 8.4, D + 6, 56);
  derrick(k, 6, D, '#7c796c', 11);
  mast(k, 0, D + 7.8, -19.6, 10, '#7c796c');
  mast(k, 0, D + 2, -56, 9, '#7c796c', 1);
  rails(k, h.half, h.sheer, L, 0.04, 0.98, '#6b6f6b');
  return finish(k, L, [[0, D + 17, 57.8]], 3, 4, 71);
}
function gun(k: Kit, z: number, y: number, s: number, barrels: number, back = false, c = '#4a5358') {
  const q = back ? -1 : 1,
    sh = new THREE.Shape();
  sh.moveTo(-1.5, 0).lineTo(-1.5, 1.05).lineTo(-0.4, 1.75).lineTo(1.6, 1.75).lineTo(1.7, 0);
  const g = new THREE.ExtrudeGeometry(sh, {
    depth: 2.2,
    bevelEnabled: true,
    bevelSize: 0.12,
    bevelThickness: 0.12,
    bevelSegments: 1,
  });
  g.translate(0, 0, -1.1);
  g.rotateY(-Math.PI / 2);
  k.add('paint', g, c, { at: [0, y + 0.35 * s, z], size: [s * (0.7 + barrels * 0.22), s, s], turn: [0, back ? Math.PI : 0, 0] });
  k.add('paint', new THREE.CylinderGeometry(1.5 * s, 1.6 * s, 0.5 * s, 20), '#3b4347', {
    at: [0, y + 0.2 * s, z],
    size: [0.8 + barrels * 0.12, 1, 1],
  });
  for (let i = 0; i < barrels; i++) {
    const x = (i - (barrels - 1) / 2) * 0.85 * s;
    k.rod('steel', [x, y + 1.35 * s, z - q * 1.3 * s], [x, y + 1.9 * s, z - q * 5.6 * s], 0.16 * s, '#39424a', 9, 0.11 * s);
    k.rod('steel', [x, y + 1.35 * s, z - q * 1.2 * s], [x, y + 1.55 * s, z - q * 2.6 * s], 0.25 * s, '#4a5358', 9);
  }
}
function escort(r: () => number): Model {
  const k = new Kit(),
    L = 94,
    B = 10.4,
    h = hull(
      k,
      { length: L, beam: B, draft: 4, side: 3.8, bow: 3.4, stern: -0.6, rake: 7, full: 0.05 },
      '#4b555b',
      '#4f1f1b',
      '#3a4144',
    ),
    D = 3,
    c = '#57626a';
  // Broken-up paint, so her outline is hard to read
  for (const [z, w, y, t] of [
    [-26, 10, 2.2, 0.5],
    [-4, 9, 1.8, -0.6],
    [18, 12, 2, 0.6],
    [35, 7, 1.6, -0.4],
  ] as const)
    for (const q of [-1, 1]) {
      const s = new THREE.Shape();
      s.moveTo(-w / 2, -1.5)
        .lineTo(w / 2 - 2, -1.5)
        .lineTo(w / 2 + 2 * t, 1.5)
        .lineTo(-w / 2 + 3 * t, 1.5);
      k.add('paint', new THREE.ShapeGeometry(s), '#2c3439', {
        at: [q * (h.half((z + L / 2) / L) + 0.04), y, z],
        turn: [0, (q * Math.PI) / 2, 0],
      });
    }
  gun(k, -31, D + 1.4, 1, 1);
  gun(k, -23, D + 2.6, 1, 1);
  k.box('paint', 6.4, 2.6, 6, c, { at: [0, D + 1.4, -22] }, 0.15);
  k.box('paint', 8.2, 3.2, 15, c, { at: [0, D + 1.6, -11] }, 0.18);
  k.box('paint', 6.8, 2.6, 8.6, c, { at: [0, D + 4.5, -12.6] }, 0.18);
  k.box('paint', 9.6, 0.2, 3.6, '#3a4246', { at: [0, D + 5.9, -14] }, 0.03);
  k.box('paint', 5.6, 2.1, 5.4, c, { at: [0, D + 6.8, -12.6] }, 0.18);
  windows(k, 5.2, D + 7, -15.33, 7, 0.1, r, 0.55);
  windows(k, 6, D + 4.7, -16.93, 6, 0.06, r, 0.5);
  ports(k, 4.12, D + 2, -17, -5, 7, 0.1, r);
  k.add('paint', new THREE.CylinderGeometry(1, 1.1, 1.3, 14), c, { at: [0, D + 8.4, -12.4] });
  // Lattice mast
  for (const x of [-0.9, 0.9])
    for (const z of [-0.8, 0.8]) k.rod('paint', [x, D + 7, -8.4 + z], [x * 0.25, D + 18, -8.4 + z * 0.25], 0.12, c, 5);
  for (let i = 1; i < 6; i++) {
    const s = 1 - (i / 6) * 0.72,
      y = D + 7 + i * 1.8;
    for (const q of [-1, 1]) {
      k.rod('steel', [-0.9 * s, y, -8.4 + q * 0.8 * s], [0.9 * s, y, -8.4 + q * 0.8 * s], 0.05, c, 4);
      k.rod('steel', [q * 0.9 * s, y, -8.4 - 0.8 * s], [q * 0.9 * s, y, -8.4 + 0.8 * s], 0.05, c, 4);
    }
  }
  k.rod('paint', [-3, D + 14, -8.4], [3, D + 14, -8.4], 0.08, c, 5);
  funnel(k, 0, D + 1, 3, 1.55, 7.6, c, '#20262a');
  funnel(k, 0, D + 1, 13, 1.4, 6.4, c, '#20262a');
  k.box('paint', 5, 2.4, 9, c, { at: [0, D + 1.2, 24] }, 0.15);
  gun(k, 24.5, D + 2.3, 0.9, 1, true);
  for (const q of [-1, 1]) {
    boat(k, q * 4.5, D + 1.4, 1);
    for (const z of [-3, 9, 18]) {
      k.add('paint', new THREE.CylinderGeometry(0.9, 1, 0.8, 12), '#3b4347', { at: [q * 3.6, D + 0.6, z] });
      for (const x of [-0.14, 0.14])
        k.rod('steel', [q * 3.6 + x, D + 1.2, z], [q * 5.4 + x, D + 2.6, z - 1.2], 0.05, '#23292d', 6);
    }
    // Racks and throwers for depth charges
    for (let i = 0; i < 6; i++)
      k.add('paint', new THREE.CylinderGeometry(0.34, 0.34, 0.9, 10), '#2a2e2c', {
        at: [q * 2.2, D + 0.5 + i * 0.06, 38 + i * 0.78],
        turn: [0, 0, Math.PI / 2],
      });
    for (const x of [1.7, 2.75]) k.rod('steel', [q * x, D + 0.35, 37], [q * x, D + 0.15, 43.5], 0.06, '#646b6e', 5);
  }
  rails(k, h.half, h.sheer, L, 0.04, 0.97, '#6e777b');
  const m = finish(
      k,
      L,
      [
        [0, D + 9.4, 3.6],
        [0, D + 8.2, 13.6],
      ],
      1.6,
      3,
      44.5,
    ),
    dish = new Kit();
  dish.box('steel', 3.6, 1, 0.14, '#7c878c', {}, 0.03);
  for (let i = -3; i < 4; i++) dish.rod('steel', [i * 0.5, -0.6, 0.1], [i * 0.5, 0.6, 0.1], 0.03, '#a0a8aa', 4);
  const o = dish.build(shared!);
  o.position.set(0, D + 18.4, -8.4);
  m.group.add(o);
  m.spin.push({ o, axis: 'y', k: 0.12 });
  return m;
}
function flagship(r: () => number): Model {
  const k = new Kit(),
    L = 226,
    B = 31,
    h = hull(
      k,
      { length: L, beam: B, draft: 10, side: 6.8, bow: 4.6, stern: -0.4, rake: 12, full: 0.12 },
      '#454d53',
      '#4c1c19',
      '#4b4335',
    ),
    D = 6,
    c = '#535d64',
    step = (w: number, H: number, d: number, y: number, z: number) => k.box('paint', w, H, d, c, { at: [0, y + H / 2, z] }, 0.3);
  gun(k, -72, D + 0.6, 2.7, 3);
  k.add('paint', new THREE.CylinderGeometry(6, 6.4, 5, 24), c, { at: [0, D + 2, -53] });
  gun(k, -53, D + 4.6, 2.7, 3);
  gun(k, 66, D + 0.4, 2.7, 3, true);
  k.add('paint', new THREE.CylinderGeometry(5.6, 6, 4, 24), c, { at: [0, D + 1.6, 48] });
  step(24, 4.4, 66, D, 0);
  step(18, 4, 44, D + 4.4, -6);
  step(13, 4, 20, D + 8.4, -26);
  step(10.5, 4.4, 13, D + 12.4, -28);
  k.box('paint', 17, 0.4, 6, '#363e42', { at: [0, D + 16.6, -31] }, 0.06);
  step(8, 5, 9, D + 16.8, -27);
  step(6, 5, 7, D + 21.8, -26);
  k.box('paint', 9.4, 1.5, 2.4, c, { at: [0, D + 27.5, -26] }, 0.4);
  windows(k, 9.8, D + 15, -34.55, 9, 0.14, r, 0.9);
  windows(k, 7.2, D + 19.6, -31.55, 7, 0.1, r, 0.8);
  ports(k, 12.02, D + 2.6, -30, 30, 22, 0.1, r);
  ports(k, 9.02, D + 6.6, -26, 14, 14, 0.12, r);
  funnel(k, 0, D + 8, -4, 4.1, 15, c, '#23292d');
  funnel(k, 0, D + 6, 16, 3.6, 13, c, '#23292d');
  step(11, 9, 11, D + 4, 32);
  step(6, 8, 6, D + 13, 33);
  mast(k, 0, D + 26, -22, 16, c, 3);
  mast(k, 0, D + 20, 34, 17, c, 3);
  for (const q of [-1, 1])
    for (let i = 0; i < 5; i++) {
      const g = new Kit();
      void g;
      const z = -20 + i * 11.5;
      k.add('paint', new THREE.CylinderGeometry(2, 2.2, 1.6, 16), '#3b4347', { at: [q * 12.6, D + 1, z] });
      k.box('paint', 3.4, 2.4, 4, c, { at: [q * 12.6, D + 2.9, z] }, 0.5);
      for (const x of [-0.5, 0.5])
        k.rod('steel', [q * 13.6, D + 3.2, z + x], [q * 18, D + 5, z + x - 1], 0.18, '#343c43', 8, 0.13);
      if (i < 4) boat(k, q * 9.8, D + 9, -2 + i * 7.5);
      for (let j = 0; j < 2; j++) {
        k.add('paint', new THREE.CylinderGeometry(0.8, 0.9, 1, 10), '#3b4347', { at: [q * 7.6, D + 9, -14 + i * 7 + j * 2.4] });
        k.rod('steel', [q * 7.6, D + 9.6, -14 + i * 7 + j * 2.4], [q * 9.6, D + 11.2, -14 + i * 7 + j * 2.4], 0.07, '#23292d', 5);
      }
    }
  rails(k, h.half, h.sheer, L, 0.03, 0.98, '#6a7377');
  return finish(
    k,
    L,
    [
      [0, D + 23.6, -2.6],
      [0, D + 19.6, 17.4],
    ],
    3.4,
    4,
    108,
  );
}
function trawler(r: () => number): Model {
  const k = new Kit(),
    L = 58,
    B = 10,
    h = hull(
      k,
      { length: L, beam: B, draft: 4.2, side: 3.4, bow: 3.4, stern: 0.6, rake: 3.4, full: 0.45 },
      '#30393a',
      '#4e201a',
      '#4c4639',
    ),
    D = 2.6;
  k.box('paint', 7, 2.8, 12, '#6f7168', { at: [0, D + 1.4, -2] }, 0.14);
  k.box('paint', 5.6, 2.5, 5, '#777a70', { at: [0, D + 4, -5] }, 0.14);
  windows(k, 5.2, D + 4.3, -7.53, 6, 0.3, r, 0.65);
  ports(k, 3.52, D + 1.6, -6, 3, 5, 0.3, r);
  funnel(k, 0, D + 2.6, 2, 1.1, 5, '#2a2d2e', '#7a6a3a');
  // Mines waiting on rails
  for (const q of [-1, 1]) {
    k.rod('steel', [q * 2.4, D + 0.3, 6], [q * 2.4, D + 0.1, 28], 0.07, '#70757a', 5);
    for (let i = 0; i < 7; i++)
      k.add('paint', new THREE.SphereGeometry(0.72, 12, 9), '#23221d', { at: [q * 2.1, D + 1, 8 + i * 2.7] });
  }
  mast(k, 0, D + 0.4, -17, 12, '#77745f');
  mast(k, 0, D + 5.2, -4, 7, '#77745f');
  rails(k, h.half, h.sheer, L, 0.05, 0.9, '#6b6f6b');
  return finish(k, L, [[0, D + 8.2, 2.5]], 1.4, 4, 27);
}
function raft(): Model {
  const k = new Kit();
  k.add('paint', new THREE.TorusGeometry(1.5, 0.42, 9, 20), '#b5722a', {
    turn: [Math.PI / 2, 0, 0],
    at: [0, 0.25, 0],
    size: [1, 1.4, 1],
  });
  k.add('paint', new THREE.CircleGeometry(1.5, 16), '#4a3018', {
    turn: [-Math.PI / 2, 0, 0],
    at: [0, 0.12, 0],
    size: [1, 1.4, 1],
  });
  for (const [x, z, a] of [
    [-0.6, -0.9, 0.3],
    [0.55, -0.2, -0.3],
    [-0.4, 0.9, 0.1],
  ]) {
    k.add('paint', new THREE.CapsuleGeometry(0.28, 0.5, 4, 9), '#3a3f38', { at: [x, 0.75, z], turn: [0.15, a, a * 0.5] });
    k.add('paint', new THREE.SphereGeometry(0.19, 10, 8), '#a37d60', { at: [x, 1.32, z - 0.05] });
    k.add('paint', new THREE.SphereGeometry(0.21, 10, 6, 0, 6.3, 0, 1.5), '#2a2520', { at: [x, 1.36, z - 0.03] });
  }
  k.add('glow', new THREE.SphereGeometry(0.1, 8, 6), '#ffd9a0', { at: [0.2, 1.5, 1.6] });
  k.rod('steel', [0.2, 0.4, 1.6], [0.2, 1.45, 1.6], 0.03, '#777', 5);
  return { group: k.build(shared!), length: 4, spin: [], smoke: [] };
}
/** Adds rudder and propellers. */
function finish(k: Kit, L: number, smoke: [number, number, number][], r: number, blades: number, z: number): Model {
  k.box('paint', 0.4, r * 2.2, r * 1.2, '#4c1c19', { at: [0, -r * 1.35, z + r * 1.1] }, 0.1);
  const group = k.build(shared!),
    p = screw(r, blades);
  p.position.set(0, -r * 1.3, z);
  group.add(p);
  return { group, length: L, spin: [{ o: p, axis: 'z', k: 1 }], smoke };
}
export function makeModel(kind: Kind, seed: number, mats: Record<string, THREE.Material>): Model {
  shared = mats;
  const r = rng(seed * 77 + 5);
  switch (kind) {
    case 'sub':
      return submarine(false);
    case 'hunter':
      return submarine(true);
    case 'freighter':
      return freighter(r);
    case 'tanker':
      return tanker(r);
    case 'escort':
      return escort(r);
    case 'flagship':
      return flagship(r);
    case 'trawler':
      return trawler(r);
    default:
      return raft();
  }
}
export function makeTorpedo(mats: Record<string, THREE.Material>): Model {
  shared = mats;
  const k = new Kit(),
    p = new THREE.Vector2(),
    pts = Array.from({ length: 24 }, (_, i) => {
      const u = i / 23;
      return p
        .clone()
        .set(
          0.27 * (u < 0.12 ? Math.sqrt(1 - (1 - u / 0.12) ** 2) : u > 0.76 ? 1 - ((u - 0.76) / 0.24) ** 1.6 * 0.86 : 1),
          (u - 0.5) * 6.6,
        );
    }),
    g = new THREE.LatheGeometry(pts, 20);
  g.rotateX(Math.PI / 2);
  k.add('steel', g, '#7f7a62');
  k.add('steel', new THREE.CylinderGeometry(0.275, 0.275, 0.5, 20), '#7a1c18', { at: [0, 0, -2.2], turn: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 4; i++)
    k.box(
      'steel',
      0.03,
      0.42,
      0.6,
      '#5a5748',
      { at: [Math.sin((i * Math.PI) / 2) * 0.28, Math.cos((i * Math.PI) / 2) * 0.28, 2.75], turn: [0, 0, (-i * Math.PI) / 2] },
      0.01,
    );
  const group = k.build(mats),
    s = screw(0.26, 4);
  s.position.set(0, 0, 3.3);
  group.add(s);
  return { group, length: 6.6, spin: [{ o: s, axis: 'z', k: 30 }], smoke: [] };
}
export function makeMine(mats: Record<string, THREE.Material>): THREE.Group {
  const k = new Kit();
  k.add('paint', new THREE.SphereGeometry(0.95, 22, 16), '#25231d');
  k.add('paint', new THREE.TorusGeometry(0.96, 0.05, 6, 26), '#3a362b', { turn: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 11; i++) {
    const y = 0.85 - i * 0.13,
      a = i * 2.4,
      s = Math.sqrt(1 - y * y),
      d: [number, number, number] = [Math.cos(a) * s, y, Math.sin(a) * s];
    k.rod('steel', [d[0] * 0.9, d[1] * 0.9, d[2] * 0.9], [d[0] * 1.27, d[1] * 1.27, d[2] * 1.27], 0.07, '#5b5340', 7, 0.045);
  }
  for (let i = 0; i < 60; i++)
    k.add('steel', new THREE.TorusGeometry(0.13, 0.035, 5, 9), '#3b352a', {
      at: [Math.sin(i * 0.17) * 0.12, -1.05 - i * 0.24, 0],
      turn: [0, (i % 2) * 1.57, 0],
      size: [0.7, 1.3, 1],
    });
  return k.build(mats);
}
