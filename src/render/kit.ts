// Small tools for building models: gather shapes by material, then join them so each model is only a few draws.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rng } from '../sim/math.ts';

export type Place = { at?: [number, number, number]; turn?: [number, number, number]; size?: number | [number, number, number] };
const M = new THREE.Matrix4(),
  Q = new THREE.Quaternion(),
  E = new THREE.Euler(),
  P = new THREE.Vector3(),
  S = new THREE.Vector3(),
  C = new THREE.Color();
export class Kit {
  private parts = new Map<string, THREE.BufferGeometry[]>();
  add(mat: string, g: THREE.BufferGeometry, color: string | number, p: Place = {}) {
    const q = g.index ? g.toNonIndexed() : g.clone();
    for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k);
    const n = q.attributes.position.count;
    if (!q.attributes.uv) q.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    if (!q.attributes.normal) q.computeVertexNormals();
    const s = p.size ?? 1;
    M.compose(
      P.set(...(p.at ?? [0, 0, 0])),
      Q.setFromEuler(E.set(...(p.turn ?? [0, 0, 0]))),
      typeof s === 'number' ? S.setScalar(s) : S.set(...s),
    );
    q.applyMatrix4(M);
    C.set(color);
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) C.toArray(c, i * 3);
    q.setAttribute('color', new THREE.BufferAttribute(c, 3));
    const l = this.parts.get(mat);
    if (l) l.push(q);
    else this.parts.set(mat, [q]);
    return this;
  }
  /** Adds everything again on the other side. */
  box(mat: string, w: number, h: number, d: number, color: string | number, p: Place = {}, soft = 0.06) {
    return this.add(mat, bevel(w, h, d, Math.min(soft, w * 0.3, h * 0.3, d * 0.3)), color, p);
  }
  rod(mat: string, a: [number, number, number], b: [number, number, number], r: number, color: string | number, seg = 8, r2 = r) {
    const A = new THREE.Vector3(...a),
      B = new THREE.Vector3(...b),
      d = B.clone().sub(A),
      g = new THREE.CylinderGeometry(r2, r, d.length(), seg);
    g.applyMatrix4(
      new THREE.Matrix4().compose(
        A.add(B).multiplyScalar(0.5),
        new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()),
        new THREE.Vector3(1, 1, 1),
      ),
    );
    return this.add(mat, g, color);
  }
  pipe(mat: string, pts: [number, number, number][], r: number, color: string | number, seg = 8, round = 0.25) {
    const c = new THREE.CatmullRomCurve3(
      pts.map((q) => new THREE.Vector3(...q)),
      false,
      'catmullrom',
      round,
    );
    return this.add(mat, new THREE.TubeGeometry(c, Math.max(2, pts.length * 5), r, seg), color);
  }
  build(mats: Record<string, THREE.Material>, shadow = false): THREE.Group {
    const g = new THREE.Group();
    for (const [k, l] of this.parts) {
      const m = new THREE.Mesh(mergeGeometries(l), mats[k]);
      m.castShadow = m.receiveShadow = shadow;
      m.name = k;
      g.add(m);
    }
    return g;
  }
}
/** A box with cut edges, so it catches light. */
export function bevel(w: number, h: number, d: number, b: number): THREE.BufferGeometry {
  if (b <= 0.001) return new THREE.BoxGeometry(w, h, d);
  const s = new THREE.Shape(),
    x = w / 2 - b,
    y = h / 2 - b;
  s.moveTo(-x, -y).lineTo(x, -y).lineTo(x, y).lineTo(-x, y).closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth: d - b * 2,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 1,
  });
  g.translate(0, 0, -(d - b * 2) / 2);
  return g;
}
/** A skin over a row of outlines: every outline is a list of points at one place along the length. */
export function skin(rows: [number, number, number][][], closed = false): THREE.BufferGeometry {
  const n = rows[0].length,
    pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  rows.forEach((r, i) =>
    r.forEach((p, j) => {
      pos.push(...p);
      uv.push(i / (rows.length - 1), j / (n - 1));
    }),
  );
  for (let i = 0; i < rows.length - 1; i++)
    for (let j = 0; j < (closed ? n : n - 1); j++) {
      const a = i * n + j,
        b = i * n + ((j + 1) % n),
        c = a + n,
        d = b + n;
      idx.push(a, c, b, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
/** A tiling cloud texture: four layers of smooth noise. */
export function cloudTexture(size = 256, seed = 5): THREE.DataTexture {
  const d = new Uint8Array(size * size * 4),
    r = rng(seed);
  for (let ch = 0; ch < 4; ch++) {
    const f = new Float32Array(size * size);
    let amp = 1,
      sum = 0;
    for (let o = 0; o < 5; o++) {
      const n = (ch === 3 ? 16 : 4) << o,
        v = Float32Array.from({ length: n * n }, () => r());
      if (n > size) break;
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const u = (x / size) * n,
            w = (y / size) * n,
            i = Math.floor(u),
            j = Math.floor(w),
            a = u - i,
            b = w - j,
            s = a * a * (3 - 2 * a),
            t = b * b * (3 - 2 * b),
            g = (p: number, q: number) => v[((j + q) % n) * n + ((i + p) % n)];
          f[y * size + x] += amp * ((g(0, 0) * (1 - s) + g(1, 0) * s) * (1 - t) + (g(0, 1) * (1 - s) + g(1, 1) * s) * t);
        }
      sum += amp;
      amp *= 0.52;
    }
    for (let i = 0; i < f.length; i++) d[i * 4 + ch] = Math.min(255, Math.max(0, ((f[i] / sum - 0.5) * 1.7 + 0.5) * 255));
  }
  const t = new THREE.DataTexture(d, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
export function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
export function disposeAll(o: THREE.Object3D) {
  o.traverse((m) => {
    const q = m as THREE.Mesh;
    q.geometry?.dispose();
    const l = Array.isArray(q.material) ? q.material : q.material ? [q.material] : [];
    for (const x of l) if (!x.userData.shared) x.dispose();
  });
}
