// Living things outside the boat: kelp, jellyfish, lights on the seabed that wake as you pass, and one whale.
// The graphics chip moves all of them.
import * as THREE from 'three';
import { clamp, noise, rng } from '../sim/math.ts';
import type { World } from '../sim/world.ts';
import { skin } from './kit.ts';

const FOG = `vec3 c2 = uFogC * (1.0 + 1.6 * max(v.y, 0.0) - 0.55 * max(-v.y, 0.0)); float ff = 1.0 - exp(-pow(uFog * d, 1.5));`,
  END = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}';
export class Life {
  group = new THREE.Group();
  private u = {
    uTime: { value: 0 },
    uLight: { value: 1 },
    uFog: { value: 0.006 },
    uFogC: { value: new THREE.Color() },
    uEye: { value: new THREE.Vector3() },
    uBoat: { value: new THREE.Vector3() },
    uSpeed: { value: 0 },
  };
  private kelp: THREE.InstancedMesh;
  private jelly: THREE.InstancedMesh;
  private sparks: THREE.Points;
  private whale: THREE.Mesh;
  private song = 0;
  /** Which side it passes on: the far side, as seen when it starts. */ private side = 0;
  constructor() {
    // Kelp: one ribbon with leaves, bent by the swell
    const p: number[] = [],
      ix: number[] = [],
      N = 12;
    for (let i = 0; i <= N; i++) {
      const y = i / N;
      p.push(-0.035, y, 0, 0.035, y, 0);
      if (i < N) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    for (let i = 1; i < N * 2; i++) {
      const y = i / (N * 2),
        a = i * 2.4,
        l = 0.14 * (1.15 - y) + 0.05,
        n = p.length / 3,
        cx = Math.cos(a),
        cz = Math.sin(a);
      p.push(
        0,
        y,
        0,
        cx * l * 0.5 - cz * 0.022,
        y + 0.03,
        cz * l * 0.5 + cx * 0.022,
        cx * l,
        y + 0.045,
        cz * l,
        cx * l * 0.5 + cz * 0.022,
        y + 0.012,
        cz * l * 0.5 - cx * 0.022,
      );
      ix.push(n, n + 1, n + 2, n, n + 2, n + 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setIndex(ix);
    this.kelp = new THREE.InstancedMesh(
      g,
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: this.u,
        vertexShader: `uniform float uTime; varying vec3 vP; varying float vY, vR;
          void main() { vec3 o = instanceMatrix[3].xyz; float h = length(instanceMatrix[1].xyz), r = fract(o.x * 0.37 + o.z * 0.73); vY = position.y; vR = r;
            vec4 w = instanceMatrix * vec4(position.x * 9.0, position.y, position.z * 9.0, 1.0);
            float k = position.y * position.y * h * 0.16; w.x += (sin(uTime * 0.5 + o.x * 0.05 + position.y * 2.4) + 0.5) * k; w.z += cos(uTime * 0.37 + o.z * 0.06 + position.y * 2.0) * k * 0.7;
            vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: `varying vec3 vP; varying float vY, vR; uniform vec3 uFogC; uniform float uLight, uFog;
          void main() { vec3 v = vP - cameraPosition; float d = length(v); v /= d; ${FOG}
            vec3 n = normalize(cross(dFdx(vP), dFdy(vP))); float back = pow(max(dot(v, normalize(vec3(0.28, 0.93, 0.2))), 0.0), 3.0);
            vec3 c = mix(vec3(0.05, 0.08, 0.035), vec3(0.34, 0.33, 0.09), vY * 0.8 + vR * 0.3) * (0.2 + uLight * (0.35 + 0.65 * abs(n.y))) + vec3(0.25, 0.3, 0.08) * back * uLight * 0.6;
            gl_FragColor = vec4(mix(c, c2, ff), 1.0);${END}`,
      }),
      520,
    );
    this.kelp.frustumCulled = false;
    // Jellyfish: a bell, a frill and some threads
    const bell: number[] = [],
      bi: number[] = [],
      S = 14,
      prof: [number, number][] = [
        [0.02, 0.5],
        [0.3, 0.44],
        [0.5, 0.25],
        [0.56, 0],
        [0.5, -0.1],
        [0.36, -0.04],
      ];
    for (const [r, y] of prof)
      for (let j = 0; j <= S; j++) bell.push(Math.cos((j / S) * 6.2832) * r, y, Math.sin((j / S) * 6.2832) * r);
    for (let i = 0; i < prof.length - 1; i++)
      for (let j = 0; j < S; j++) {
        const a = i * (S + 1) + j,
          b = a + S + 1;
        bi.push(a, a + 1, b, a + 1, b + 1, b);
      }
    for (let t = 0; t < 7; t++) {
      const a = t * 0.9,
        r = t % 2 ? 0.16 : 0.42,
        n = bell.length / 3,
        l = t % 2 ? 1.1 : 2.3;
      for (let i = 0; i <= 6; i++) {
        const w = 0.028 * (1 - i / 7);
        bell.push(
          Math.cos(a) * r - w,
          -0.05 - (i / 6) * l,
          Math.sin(a) * r,
          Math.cos(a) * r + w,
          -0.05 - (i / 6) * l,
          Math.sin(a) * r,
        );
        if (i < 6) bi.push(n + i * 2, n + i * 2 + 1, n + i * 2 + 2, n + i * 2 + 1, n + i * 2 + 3, n + i * 2 + 2);
      }
    }
    const jg = new THREE.BufferGeometry();
    jg.setAttribute('position', new THREE.Float32BufferAttribute(bell, 3));
    jg.setIndex(bi);
    jg.computeVertexNormals();
    const r = rng(31),
      J = 26;
    jg.setAttribute(
      'aS',
      new THREE.InstancedBufferAttribute(
        Float32Array.from({ length: J * 4 }, () => r()),
        4,
      ),
    );
    this.jelly = new THREE.InstancedMesh(
      jg,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: this.u,
        vertexShader: `attribute vec4 aS; uniform float uTime; uniform vec3 uEye, uBoat; varying vec3 vN, vP; varying float vA, vY, vB;
          void main() { float beat = sin(uTime * (0.9 + aS.w * 0.5) + aS.x * 40.0), s = 0.8 + aS.w * 1.5; vec3 p = position;
            if (p.y > -0.11) p.xz *= 1.0 + 0.16 * beat * (0.6 - p.y); else p.x += sin(uTime * 0.9 + p.y * 2.3 + aS.x * 20.0) * 0.12 * -p.y;
            vec3 o = vec3(aS.x * 190.0 + uTime * 0.25, aS.y * 84.0 + uTime * 0.12 + beat * 0.25, aS.z * 190.0); vec3 b = vec3(uEye.x, uBoat.y, uEye.z), L = vec3(190.0, 84.0, 190.0);
            o = mod(o - b, L) - L * 0.5 + b; vec3 w = o + p * s; float d = distance(o, uEye); vA = smoothstep(94.0, 60.0, d) * smoothstep(5.0, 12.0, d) * smoothstep(14.0, 26.0, distance(o, uBoat)) * step(o.y, -5.0); vN = normal; vP = w; vY = p.y; vB = beat * 0.5 + 0.5;
            gl_Position = vA > 0.0 ? projectionMatrix * viewMatrix * vec4(w, 1.0) : vec4(2.0); }`,
        fragmentShader: `varying vec3 vN, vP; varying float vA, vY, vB; uniform float uLight, uFog;
          void main() { float d = distance(vP, cameraPosition), f = 1.0 - abs(dot(normalize(vN), (vP - cameraPosition) / d)); float bell = step(-0.11, vY);
            vec3 c = mix(vec3(0.1, 0.26, 0.3), vec3(0.3, 0.16, 0.26), f) * (0.1 + 0.9 * f * f) * bell + vec3(0.1, 0.24, 0.27) * (1.0 - bell) * 0.4; c += vec3(0.1, 0.4, 0.42) * smoothstep(0.12, 0.0, abs(vY + 0.03)) * vB * bell;
            gl_FragColor = vec4(c * (0.2 + 0.4 * uLight) * vA * exp(-pow(uFog * d * 1.1, 1.5)), 1.0);${END}`,
      }),
      J,
    );
    this.jelly.frustumCulled = false;
    // Tiny lights on the seabed. They glow where the boat has just passed
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(1800 * 3), 3));
    this.sparks = new THREE.Points(
      sg,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: this.u,
        vertexShader: `uniform float uTime, uSpeed, uLight; uniform vec3 uBoat; varying float vA; varying float vK;
          void main() { float r = fract(position.x * 1.37 + position.z * 0.71), d = distance(position.xz, uBoat.xz); vec4 v = viewMatrix * vec4(position, 1.0); float z = -v.z;
            float wake = smoothstep(75.0, 12.0, d) * (0.25 + 0.75 * min(1.0, uSpeed / 8.0)); vK = r;
            vA = (pow(0.5 + 0.5 * sin(uTime * (0.25 + r * 0.5) + r * 60.0), 6.0) * 0.35 + wake) * exp(-z * 0.011) * (1.0 - 0.8 * min(1.0, uLight * 1.4));
            gl_Position = projectionMatrix * v; gl_PointSize = clamp((70.0 + 110.0 * r) / z, 1.0, 7.0); }`,
        fragmentShader: `varying float vA, vK; void main() { float q = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(mix(vec3(0.1, 0.75, 0.9), vec3(0.3, 0.95, 0.6), vK) * smoothstep(1.0, 0.0, q) * vA, 1.0);${END}`,
      }),
    );
    this.sparks.frustumCulled = false;
    this.whale = this.makeWhale();
    this.group.add(this.kelp, this.jelly, this.sparks, this.whale);
  }
  private makeWhale() {
    const L = 27,
      // along, half width, half height, middle height
      rows = [
        [0, 0.15, 0.2, -0.1],
        [0.03, 1.15, 0.8, -0.2],
        [0.1, 1.9, 1.5, -0.25],
        [0.2, 2.35, 2.05, -0.2],
        [0.34, 2.5, 2.3, 0],
        [0.5, 2.1, 2.1, 0.1],
        [0.65, 1.4, 1.55, 0.25],
        [0.78, 0.8, 1, 0.35],
        [0.9, 0.35, 0.55, 0.4],
        [0.98, 0.16, 0.24, 0.4],
      ].map(([u, w, h, m]) =>
        Array.from({ length: 17 }, (_, j): [number, number, number] => {
          const a = (j / 16) * Math.PI * 2;
          return [Math.sin(a) * w, m + Math.cos(a) * h * (Math.cos(a) < 0 ? 1.05 : 0.92), u * L];
        }),
      ),
      parts = [skin(rows)],
      fin = (pts: [number, number, number][]) => {
        const g = new THREE.BufferGeometry(),
          ix: number[] = [];
        for (let i = 1; i < pts.length - 1; i++) ix.push(0, i, i + 1);
        g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
        g.setIndex(ix);
        g.computeVertexNormals();
        return g;
      };
    for (const q of [-1, 1]) {
      parts.push(
        fin([
          [q * 0.1, 0.4, L * 0.955],
          [q * 1.3, 0.42, L * 0.965],
          [q * 3.1, 0.45, L * 1.03],
          [q * 4.3, 0.4, L * 1.1],
          [q * 2.6, 0.42, L * 1.07],
          [q * 0.9, 0.42, L * 1.045],
          [0, 0.4, L * 1.02],
        ]),
        fin([
          [q * 2, -1, L * 0.23],
          [q * 3.6, -1.9, L * 0.27],
          [q * 6.6, -3.4, L * 0.37],
          [q * 7.1, -3.7, L * 0.42],
          [q * 5, -2.8, L * 0.38],
          [q * 2.2, -1.3, L * 0.31],
        ]),
      );
    }
    parts.push(
      fin([
        [0, 2, L * 0.62],
        [0, 2.9, L * 0.68],
        [0, 1.9, L * 0.7],
      ]),
    );
    const pos: number[] = [],
      nor: number[] = [];
    for (const g of parts) {
      const q = g.toNonIndexed();
      pos.push(...q.attributes.position.array);
      nor.push(...q.attributes.normal.array);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    const m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: this.u,
        vertexShader: `uniform float uTime; varying vec3 vN, vP, vO; void main() { vec3 p = position; float u = p.z / 27.0, k = smoothstep(0.25, 1.1, u); float s = sin(uTime * 0.75 - u * 2.6);
          p.y += s * k * k * 3.4 + sin(uTime * 0.75) * 0.3; if (abs(p.x) > 2.2 && u < 0.5) p.y += sin(uTime * 0.4) * (abs(p.x) - 2.2) * 0.22; vO = position; vN = mat3(modelMatrix) * normal; vec4 w = modelMatrix * vec4(p, 1.0); vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: `varying vec3 vN, vP, vO; uniform vec3 uFogC; uniform float uLight, uFog, uTime;
          void main() { vec3 v = vP - cameraPosition; float d = length(v); v /= d; ${FOG} vec3 n = normalize(vN); if (dot(n, v) > 0.0) n = -n;
            float pleat = vO.y < -0.3 && vO.z < 14.0 ? 0.72 + 0.28 * sin(vO.x * 11.0) : 1.0; vec3 skin = mix(vec3(0.075, 0.1, 0.115), vec3(0.34, 0.38, 0.38), smoothstep(0.1, -1.5, vO.y)) * pleat;
            vec3 c = skin * (0.14 + uLight * 1.5 * (0.35 + 0.65 * max(n.y, 0.0))) + uFogC * 2.2 * pow(1.0 - abs(dot(n, v)), 3.0);
            gl_FragColor = vec4(mix(c, c2, ff * 0.93), 1.0);${END}`,
      }),
    );
    m.frustumCulled = false;
    m.visible = false;
    return m;
  }
  /** Puts kelp and lights on the piece of seabed that is drawn. They belong to places, so they stay put as you pass. */
  plant(w: World, X: number, Z: number, bed: (x: number, z: number) => number) {
    const m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      e = new THREE.Euler(),
      C = 7,
      R = 190;
    let n = 0;
    if (!w.plan.sea.ice)
      for (let i = Math.floor((X - R) / C); i < (X + R) / C; i++)
        for (let j = Math.floor((Z - R) / C); j < (Z + R) / C && n < 520; j++) {
          if (noise(i * 0.085, j * 0.085, 91) < 0.5) continue;
          const a = noise(i * 3.1 + 0.5, j * 2.7, 92),
            b = noise(i * 2.3, j * 3.7 + 0.5, 93),
            x = (i + a) * C,
            z = (j + b) * C,
            d = -bed(x, z);
          if (d > 125 || a < 0.38) continue;
          const h = Math.min(d - 9, (11 + b * 17) * clamp((140 - d) / 60, 0.4, 1));
          m.compose(new THREE.Vector3(x, -d - 0.4, z), q.setFromEuler(e.set(0, a * 9, 0)), new THREE.Vector3(1, h, 1));
          this.kelp.setMatrixAt(n++, m);
        }
    this.kelp.count = n;
    this.kelp.instanceMatrix.needsUpdate = true;
    const p = this.sparks.geometry.attributes.position as THREE.BufferAttribute;
    const r = rng(Math.abs(Math.round(X * 7 + Z * 13)) + 5);
    for (let i = 0; i < p.count; i++) {
      const a = r() * 6.2832,
        d = Math.sqrt(r()) * 200,
        x = X + Math.cos(a) * d,
        z = Z + Math.sin(a) * d;
      p.setXYZ(i, x, bed(x, z) + 0.3 + r() * 0.8, z);
    }
    p.needsUpdate = true;
  }
  /** The whale keeps its distance, comes by now and then, and stays away from a fight. */
  update(w: World, t: number, dt: number, light: number, fog: THREE.Color, density: number, eye: THREE.Vector3) {
    const u = this.u,
      y = w.you;
    u.uTime.value = t;
    u.uLight.value = light;
    u.uFogC.value.copy(fog);
    u.uFog.value = density;
    u.uEye.value.copy(eye);
    u.uBoat.value.set(y.x, -y.depth, y.z);
    u.uSpeed.value = y.v;
    const fight = w.charges.length > 0 || w.torps.length > 0 || !!w.fleet.belief;
    if (fight) this.song = Math.min(this.song, 0.01);
    this.song += dt / 170;
    const k = this.song % 1,
      near = k < 0.62 && !fight;
    this.whale.visible = near;
    if (!near) {
      this.side = 0;
      return;
    }
    const s = k / 0.62 - 0.5,
      side = (this.side ||= (eye.x - y.x) * Math.cos(y.h) + (eye.z - y.z) * Math.sin(y.h) > 0 ? -1 : 1),
      h = y.h + 0.16 * side,
      along = 250 * s,
      off = side * (62 + 50 * (2 * s) ** 2),
      d = clamp(y.depth - 9 + 12 * s, 12, w.sea.floor(y.x, y.z) - 12);
    this.whale.position.set(y.x + Math.sin(h) * along + Math.cos(h) * off, -d, y.z - Math.cos(h) * along + Math.sin(h) * off);
    this.whale.rotation.set(0.05 * Math.sin(t * 0.2), -h, 0.12 * side, 'YXZ');
  }
  /** Used by the pictures on the title page and by tests. */
  call(at = 0.2) {
    this.song = at;
    this.side = 0;
  }
}
