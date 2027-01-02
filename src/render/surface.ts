// The night sea as seen through the periscope: waves, moonlight, clouds, ships, fire and smoke.
import * as THREE from 'three';
import { bearing, noise, rng, wrap } from '../sim/math.ts';
import type { World } from '../sim/world.ts';
import { makeModel, type Model } from './hulls.ts';
import { disposeAll } from './kit.ts';

const WAVES: [number, number, number, number][] = [
  // direction, length, height, speed
  [0.3, 78, 0.62, 1],
  [0.95, 43, 0.36, 1.05],
  [-0.5, 27, 0.21, 1.1],
  [1.7, 15.5, 0.11, 1.2],
];
export function waveAt(x: number, z: number, t: number, k: number): number {
  let y = 0;
  for (const [a, l, h, s] of WAVES) {
    const q = (Math.PI * 2) / l;
    y += h * k * Math.sin((x * Math.cos(a) + z * Math.sin(a)) * q + t * Math.sqrt(9.8 * q) * s);
  }
  return y;
}
const SKY = /* glsl */ `
uniform vec3 uMoon, uHaze; uniform float uMoonlight, uFog, uTime, uStorm; uniform sampler2D uCloud;
vec3 skyBase(vec3 d) { float y = max(d.y, 0.0), m = max(dot(d, uMoon), 0.0);
  vec3 c = mix(uHaze, vec3(0.012, 0.02, 0.036), 1.0 - exp(-y * 5.5));
  c += vec3(0.5, 0.6, 0.72) * (pow(m, 7.0) * 0.032 + pow(m, 60.0) * 0.13 + pow(m, 600.0) * 0.4) * uMoonlight * (1.0 - uFog * 0.6);
  return mix(c, uHaze * 1.15, uFog * exp(-y * 2.5)); }`;
interface Shown {
  m: Model;
  roll: number;
  fire: number;
}
export class Surface {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(30, 1, 0.5, 9000);
  u: Record<string, THREE.IUniform>;
  /** Where the periscope points, as a compass direction. */ yaw = 0;
  pitch = 0;
  zoom = 1.4;
  height = 1.35;
  wet = 0;
  private sea: THREE.Mesh;
  private dome: THREE.Mesh;
  private shown = new Map<number, Shown>();
  private mats: Record<string, THREE.Material>;
  private puffs: Puffs;
  private ice: THREE.Mesh | null = null;
  private moonlight: THREE.DirectionalLight;
  private fill: THREE.HemisphereLight;
  /** Sky light from the side you look from, so ships have shape and are not flat cut-outs. */ private sky =
    new THREE.DirectionalLight('#a9c2e0', 0.75);
  private flash = new THREE.PointLight('#ff9a4a', 0, 900, 1.4);
  private swell = 1;
  private t = 0;
  private wet0 = 0;
  private rain: THREE.LineSegments;
  constructor(tex: THREE.Texture, mats: Record<string, THREE.Material>) {
    this.mats = mats;
    this.u = {
      uMoon: { value: new THREE.Vector3(-0.35, 0.3, -0.9).normalize() },
      uHaze: { value: new THREE.Color(0.024, 0.036, 0.052) },
      uMoonlight: { value: 1 },
      uFog: { value: 0 },
      uTime: { value: 0 },
      uStorm: { value: 0 },
      uCloud: { value: tex },
      uSwell: { value: 1 },
      uEye: { value: new THREE.Vector3() },
    };
    this.dome = new THREE.Mesh(
      new THREE.SphereGeometry(7000, 48, 24),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: this.u,
        vertexShader:
          'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `varying vec3 vD; ${SKY}
        float hash(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        void main() { vec3 d = normalize(vD); vec3 c = skyBase(d); float m = dot(d, uMoon);
          float clear = 1.0 - uFog;
          // Stars, fewer near the moon
          vec3 q = d * 210.0; float h = hash(floor(q)); c += vec3(0.75, 0.85, 1.0) * step(0.9965, h) * smoothstep(0.4, 0.05, length(fract(q) - 0.5)) * (0.3 + 0.7 * fract(h * 991.0)) * 0.5 * clear * smoothstep(0.02, 0.25, d.y) * (1.0 - uStorm);
          // The moon, with darker plains
          vec3 side = normalize(cross(uMoon, vec3(0.0, 1.0, 0.0))), up = cross(side, uMoon); vec2 mp = vec2(dot(d, side), dot(d, up)) / 0.0125; float mr = length(mp);
          if (m > 0.0 && mr < 1.05) { float sea = texture2D(uCloud, mp * 0.21 + 0.4).r; c = mix(c, vec3(0.95, 0.93, 0.85) * (1.25 - 0.75 * smoothstep(0.42, 0.62, sea)) * (1.0 - 0.25 * mr * mr) * 1.5 * uMoonlight, smoothstep(1.03, 0.97, mr) * (1.0 - uFog * 0.7)); }
          if (d.y > 0.0) for (int i = 0; i < 2; i++) { float hh = i == 0 ? 0.055 : 0.1; vec2 p = d.xz / (d.y + 0.1) * hh + vec2(uTime * 0.0012, uTime * 0.0005) * (1.0 + float(i)); float n = texture2D(uCloud, p).r * 0.62 + texture2D(uCloud, p * 3.1).g * 0.26 + texture2D(uCloud, p * 8.0).b * 0.12, cov = mix(0.54, 0.34, uStorm), a = smoothstep(cov, cov + 0.17, n);
            float edge = 1.0 - smoothstep(cov + 0.02, cov + 0.2, n); vec3 lit = vec3(0.5, 0.58, 0.7) * uMoonlight * (0.014 + pow(max(m, 0.0), 5.0) * (0.06 + 0.42 * edge) + pow(max(m, 0.0), 40.0) * 0.5 * edge); vec3 cc = uHaze * 0.5 + lit; c = mix(c, cc, a * smoothstep(0.0, 0.1, d.y) * 0.93); }
          gl_FragColor = vec4(c, 1.0);  gl_FragColor.rgb = pow(max(gl_FragColor.rgb, 0.0), vec3(2.2));
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
      }),
    );
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1;
    // Rings of water, fine close by and coarse far away
    const R = 150,
      A = 190,
      pos: number[] = [],
      idx: number[] = [];
    for (let i = 0; i <= R; i++) {
      const r = i === 0 ? 0 : 1.5 * Math.pow(5200 / 1.5, (i - 1) / (R - 1));
      for (let j = 0; j < A; j++) {
        const a = (j / A) * Math.PI * 2;
        pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
      }
    }
    for (let i = 0; i < R; i++)
      for (let j = 0; j < A; j++) {
        const a = i * A + j,
          b = i * A + ((j + 1) % A);
        idx.push(a, b, a + A, b, b + A, a + A);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const wave = WAVES.map(([a, l, h, s]) => {
      const q = (Math.PI * 2) / l;
      return `{ vec2 k = vec2(${Math.cos(a).toFixed(4)}, ${Math.sin(a).toFixed(4)}) * ${q.toFixed(5)}; float f = dot(w, k) + uTime * ${(Math.sqrt(9.8 * q) * s).toFixed(4)}, fade = exp(-far * ${(0.9 / (l * 22)).toFixed(6)}); y += ${h.toFixed(3)} * uSwell * sin(f) * fade; n.xz -= k * ${h.toFixed(3)} * uSwell * cos(f) * fade; }`;
    }).join('\n');
    this.sea = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.u,
        vertexShader: `uniform float uTime, uSwell; uniform vec3 uEye; varying vec3 vW, vN; varying float vH; void main() { vec2 w = position.xz + uEye.xz; float y = 0.0, far = length(position.xz); vec3 n = vec3(0.0, 1.0, 0.0); ${wave} vW = vec3(w.x, y, w.y); vN = n; vH = y; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`,
        fragmentShader: `varying vec3 vW, vN; varying float vH; uniform vec3 uEye; uniform float uSwell; ${SKY}
        void main() { vec3 rel = vW - uEye; float d = length(rel); vec3 V = rel / d; vec2 p = vW.xz;
          vec2 a = texture2D(uCloud, p / 21.0 + vec2(uTime * 0.021, uTime * 0.013)).rg - 0.5, b = texture2D(uCloud, p / 7.3 - vec2(uTime * 0.034, -uTime * 0.02)).gb - 0.5, c2 = texture2D(uCloud, p / 2.1 + vec2(uTime * 0.05, -uTime * 0.04)).br - 0.5;
          float nf = 1.0 / (1.0 + d * 0.012), rough = 0.35 + 0.75 * uSwell;
          vec3 N = normalize(vN + vec3(a.x * 0.42 + b.x * 0.3 + c2.x * 0.24 * nf, 0.0, a.y * 0.42 + b.y * 0.3 + c2.y * 0.24 * nf) * rough * (0.45 + 0.55 * nf));
          vec3 R = reflect(V, N); R.y = abs(R.y); float F = 0.02 + 0.98 * pow(1.0 - max(dot(-V, N), 0.0), 5.0); F = min(F, 0.5);
          vec3 deep = vec3(0.0022, 0.0062, 0.0088) + vec3(0.003, 0.012, 0.012) * smoothstep(0.0, 1.0, vH / (0.8 * uSwell + 0.2)) * uMoonlight;
          vec3 col = mix(deep, skyBase(R), F);
          // Moon glitter: sharp sparks close by, a soft road further off
          float s = max(dot(R, uMoon), 0.0); col += vec3(0.75, 0.82, 0.88) * uMoonlight * (1.0 - uFog * 0.8) * (pow(s, 900.0) * 1.7 * nf + pow(s, 130.0) * 0.3 + pow(s, 24.0) * 0.03);
          // Foam on the crests
          float f = smoothstep(0.62, 0.8, texture2D(uCloud, p / 13.0 + uTime * 0.012).g * 0.6 + texture2D(uCloud, p / 3.7).b * 0.4 + vH * 0.16 / max(uSwell, 0.4)) * smoothstep(0.7, 2.0, uSwell); col = mix(col, vec3(0.1, 0.125, 0.145) * (0.4 + uMoonlight), f * 0.75 * nf);
          float fog = 1.0 - exp(-pow(d * mix(0.00022, 0.0015, uFog), 1.35)); vec3 hz = skyBase(normalize(vec3(V.x, 0.012, V.z))); col = mix(col, hz, fog);
          gl_FragColor = vec4(col, 1.0);  gl_FragColor.rgb = pow(max(gl_FragColor.rgb, 0.0), vec3(2.2));
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
      }),
    );
    this.sea.frustumCulled = false;
    this.moonlight = new THREE.DirectionalLight('#b9cdf0', 0.5);
    this.fill = new THREE.HemisphereLight('#5d7896', '#0b1219', 1.5);
    this.puffs = new Puffs(700, tex);
    // Rain: short slanted lines close to the glass and further off
    const q = rng(77),
      rs: number[] = [],
      re: number[] = [];
    for (let i = 0; i < 7000; i++) {
      const v = [q(), q(), q()];
      rs.push(...v, ...v);
      re.push(0, 0, 0, 1, 0, 0);
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(re, 3));
    rg.setAttribute('aS', new THREE.Float32BufferAttribute(rs, 3));
    this.rain = new THREE.LineSegments(
      rg,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: this.u,
        vertexShader: `attribute vec3 aS; uniform float uTime, uStorm; uniform vec3 uEye; varying float vA;
          void main() { vec3 L = vec3(60.0, 26.0, 60.0), o = aS * L; o.y -= uTime * (24.0 + aS.x * 9.0); o.x += uTime * 7.0; vec3 b = uEye + vec3(0.0, 4.0, 0.0); o = mod(o - b, L) - L * 0.5 + b;
            o += vec3(-0.26, 1.0, 0.0) * position.x * 0.7; float d = distance(o.xz, uEye.xz); vA = smoothstep(4.0, 11.0, d) * smoothstep(31.0, 16.0, d) * smoothstep(0.1, 0.8, uStorm);
            gl_Position = vA > 0.0 ? projectionMatrix * viewMatrix * vec4(o, 1.0) : vec4(2.0); }`,
        fragmentShader:
          'varying float vA; uniform float uMoonlight; void main() { gl_FragColor = vec4(vec3(0.075, 0.095, 0.11) * vA * (0.5 + 0.5 * uMoonlight), 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
      }),
    );
    this.rain.frustumCulled = false;
    this.scene.add(
      this.rain,
      this.dome,
      this.sea,
      this.moonlight,
      this.moonlight.target,
      this.sky,
      this.sky.target,
      this.fill,
      this.puffs.mesh,
      this.flash,
    );
    this.scene.fog = new THREE.FogExp2('#0a1017', 0.0002);
  }
  /** Above the water there is no dancing light on the hulls. */
  dry(mats: Record<string, THREE.Material>) {
    mats.paint.userData.light.uCaus.value = 0;
  }
  setWorld(w: World) {
    for (const s of this.shown.values()) this.drop(s);
    this.shown.clear();
    this.puffs.clear();
    const p = w.plan.sea,
      r = rng(p.seed + 3),
      a = r() * 6.28,
      moon = p.moon ?? 1;
    // The moon stands behind the first thing worth looking at, so ships show against it
    const f = w.plan.report ?? { x: 0, z: 0 },
      dir = bearing(w.you.x, w.you.z, f.x, f.z) + (r() - 0.5) * 0.5;
    void a;
    this.u.uMoon.value.set(Math.sin(dir) * 0.95, 0.24 + r() * 0.1, -Math.cos(dir) * 0.95).normalize();
    this.u.uMoonlight.value = moon * (1 - 0.35 * (p.rain ?? 0));
    this.u.uFog.value = p.fog ?? 0;
    this.u.uStorm.value = p.rain ?? 0;
    this.swell = p.ice ? 0.22 : 0.75 + (p.rain ?? 0) * 1.5 + (p.ambient - 18) * 0.05;
    this.u.uSwell.value = this.swell;
    this.moonlight.position.copy(this.u.uMoon.value).multiplyScalar(100);
    this.moonlight.intensity = 1.5 * moon;
    this.fill.intensity = 0.9 + 0.7 * moon;
    this.sky.intensity = 1.1 + 1.3 * moon;
    (this.scene.fog as THREE.FogExp2).density = 0.00017 + 0.0009 * (p.fog ?? 0);
    const hz = new THREE.Color(0.125, 0.17, 0.215).multiplyScalar(1.05 + moon * 0.85);
    this.u.uHaze.value.copy(hz);
    (this.scene.fog as THREE.FogExp2).color.setRGB(hz.r ** 2.2, hz.g ** 2.2, hz.b ** 2.2);
    this.yaw = w.you.h;
    if (this.ice) {
      this.scene.remove(this.ice);
      disposeAll(this.ice);
      this.ice = null;
    }
    if (p.ice) this.scene.add((this.ice = this.pack(w)));
  }
  /** Pack ice around the open water, with ridges where plates have met. */
  private pack(w: World) {
    const n = 200,
      s = 40,
      pos: number[] = [],
      idx: number[] = [],
      on: boolean[] = [];
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++) {
        const x = (i - n / 2) * s + (noise(i * 0.7, j * 0.7, 2) - 0.5) * 24,
          z = (j - n / 2) * s + (noise(i * 0.7, j * 0.7, 4) - 0.5) * 24,
          k = w.sea.ice(x, z),
          ridge = Math.abs(noise(x / 170, z / 170, 31) - 0.5) < 0.035 ? 2.4 : 0;
        on.push(k > 1);
        pos.push(x, k > 1 ? 0.5 + noise(x / 30, z / 30, 8) * 0.7 + ridge * (0.5 + noise(x / 9, z / 9, 5)) : -1.5, z);
      }
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i;
        if (on[a] || on[a + 1] || on[a + n + 1] || on[a + n + 2]) idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    const flat = g.toNonIndexed();
    flat.computeVertexNormals();
    g.dispose();
    const m = new THREE.Mesh(
      flat,
      new THREE.MeshStandardMaterial({ color: '#9fb4c4', roughness: 0.75, emissive: '#0c1620', emissiveIntensity: 0.8 }),
    );
    m.frustumCulled = false;
    return m;
  }
  private drop(s: Shown) {
    this.scene.remove(s.m.group);
    disposeAll(s.m.group);
  }
  /** A burst seen from the surface. */
  blast(x: number, z: number, size: number, depth: number) {
    const near = depth < 30;
    if (near) {
      this.flash.position.set(x, 9, z);
      this.flash.intensity = 60000 * size;
    }
    for (let i = 0; i < 46; i++) {
      const a = Math.random() * 6.28,
        s = Math.random();
      // A column of water, then fire at its foot
      this.puffs.add(
        x + Math.cos(a) * s * 6,
        1,
        z + Math.sin(a) * s * 6,
        Math.cos(a) * s * 5,
        (near ? 26 : 13) * (1 - s * 0.6) * (0.5 + Math.random() * 0.6),
        Math.sin(a) * s * 5,
        3.2 + Math.random() * 1.6,
        5 + Math.random() * 7,
        0.55,
        0,
        -9,
      );
      if (near && i % 2)
        this.puffs.add(
          x + Math.cos(a) * 5,
          3,
          z + Math.sin(a) * 5,
          Math.cos(a) * 7 * s,
          5 + Math.random() * 11,
          Math.sin(a) * 7 * s,
          1 + Math.random() * 1.2,
          7 + Math.random() * 8,
          0.9,
          1,
          -2,
        );
    }
  }
  update(w: World, dt: number, real: number, aspect: number) {
    this.t += dt;
    const y = w.you,
      cam = this.camera,
      t = (this.u.uTime.value = this.t);
    this.u.uStorm.value = Math.max(w.plan.sea.rain === 0.5 ? 0.15 : (w.plan.sea.rain ?? 0), w.plan.sea.ice ? 0 : w.squall);
    this.rain.visible = this.u.uStorm.value > 0.12;
    const up = waveAt(y.x, y.z, t, this.swell);
    const head = this.height - (y.depth - 12) * 0.9;
    this.wet0 = up > head ? 1 : this.wet0 * Math.exp(-real * 1.1);
    this.wet = this.wet0;
    cam.position.set(y.x, Math.max(up * 0.35 + head, up + 0.22), y.z);
    this.u.uEye.value.copy(cam.position);
    const sy = Math.sin(this.yaw),
      cy = Math.cos(this.yaw);
    this.sky.position.set(-sy * 0.45 + cy * 0.9, 0.75, cy * 0.45 + sy * 0.9);
    this.dome.position.set(y.x, 0, y.z);
    const roll = (waveAt(y.x + 6, y.z, t, this.swell) - waveAt(y.x - 6, y.z, t, this.swell)) * 0.012,
      p = this.pitch + roll * 0.6;
    cam.up.set(0, 1, 0);
    cam.lookAt(
      cam.position.x + Math.sin(this.yaw) * Math.cos(p),
      cam.position.y + Math.sin(p),
      cam.position.z - Math.cos(this.yaw) * Math.cos(p),
    );
    cam.rotateZ(roll);
    const fov = 27 / this.zoom;
    cam.fov = fov;
    cam.aspect = aspect;
    cam.updateProjectionMatrix();
    this.flash.intensity *= Math.exp(-real * 3.4);
    for (const b of w.boats) {
      if (b === y || b.kind === 'hunter') continue;
      let s = this.shown.get(b.id);
      if (b.gone) {
        if (s) {
          this.drop(s);
          this.shown.delete(b.id);
        }
        continue;
      }
      if (!s) {
        s = { m: makeModel(b.look ?? b.kind, b.id, this.mats), roll: Math.random() * 6, fire: 0 };
        this.scene.add(s.m.group);
        this.shown.set(b.id, s);
      }
      const g = s.m.group,
        L = s.m.length,
        d = Math.hypot(b.x - y.x, b.z - y.z);
      g.visible = d < 7000;
      const fx = Math.sin(b.h) * L * 0.4,
        fz = -Math.cos(b.h) * L * 0.4,
        a = waveAt(b.x + fx, b.z + fz, t, this.swell),
        c = waveAt(b.x - fx, b.z - fz, t, this.swell),
        q = 60 / (60 + L);
      g.position.set(b.x, ((a + c) / 2) * q - (b.sunk ? b.depth : 0), b.z);
      g.rotation.set(0, 0, 0);
      g.rotateY(-b.h);
      g.rotateX(((a - c) / L) * q + (b.sunk ? Math.min(0.75, (w.t - b.sunk) * 0.022) * (b.id % 2 ? 1 : -1) : 0));
      g.rotateZ(Math.sin(t * 0.5 + s.roll) * 0.018 * this.swell + (b.sunk ? Math.min(0.5, (w.t - b.sunk) * 0.02) : 0));
      for (const p of s.m.spin) p.o.rotation[p.axis] += dt * p.k * (p.axis === 'y' ? 9 : b.v * 1.2);
      if (d < 4500 && dt > 0) {
        const at = (l: [number, number, number]) => new THREE.Vector3(...l).applyEuler(g.rotation).add(g.position);
        if (Math.random() < dt * 5)
          for (const l of s.m.smoke) {
            const o = at(l);
            this.puffs.add(o.x, o.y, o.z, 1.2 + b.v * 0.2, 1.4, 0.5, 9, 2.4, 0.2, 0, 0.1);
          }
        const hurt = b.sunk || (b.kind === 'tanker' && b.hull < 2) || (b.kind === 'flagship' && b.hull < 3);
        if (hurt && b.depth < 6) {
          for (let i = 0; i < 2; i++)
            if (Math.random() < dt * 22) {
              const o = at([(Math.random() - 0.5) * 8, 6 + Math.random() * 3, (Math.random() - 0.5) * L * 0.5]);
              this.puffs.add(o.x, o.y, o.z, 1, 5 + Math.random() * 5, 0.4, 1.2 + Math.random(), 4 + Math.random() * 5, 0.8, 1, 0);
              if (Math.random() < 0.6) this.puffs.add(o.x, o.y + 6, o.z, 2.6, 4.5, 1, 8, 8, 0.5, 0, 0.1);
            }
          if (this.flash.intensity < 9000) {
            this.flash.position.set(b.x, 12, b.z);
            this.flash.intensity = 7000 + Math.random() * 3000;
          }
        }
        // White water at the bow and along the sides
        if (b.v > 2 && d < 2500 && Math.random() < dt * b.v * 1.5) {
          const q = Math.random() < 0.5 ? -1 : 1,
            o = at([q * L * 0.05, 0.3, -L * (0.42 - Math.random() * 0.25)]);
          this.puffs.add(o.x, 0.5, o.z, Math.cos(b.h) * q * 2, 1.6, Math.sin(b.h) * q * 2, 1.5, 1.8, 0.32, 0, -3);
        }
      }
    }
    this.puffs.update(dt, cam);
  }
  /** Which ship the periscope points at. */
  aimed(w: World): number {
    let best = 0,
      least = 0.026 / this.zoom + 0.006;
    for (const b of w.boats) {
      if (!w.sees(b)) continue;
      const d = Math.hypot(b.x - w.you.x, b.z - w.you.z),
        a = Math.abs(wrap(bearing(w.you.x, w.you.z, b.x, b.z) - this.yaw)),
        half = ((this.shown.get(b.id)?.m.length ?? 60) * 0.5) / Math.max(d, 60);
      if (a - Math.min(half, 0.12) < least) {
        least = a - Math.min(half, 0.12);
        best = b.id;
      }
    }
    return best;
  }
}
/** Smoke, spray and fire as soft round cards. */
export class Puffs {
  mesh: THREE.InstancedMesh;
  private d: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    t: number;
    life: number;
    s: number;
    a: number;
    hot: number;
    g: number;
  }[] = [];
  private i = 0;
  private a: THREE.InstancedBufferAttribute;
  private max: number;
  constructor(max: number, tex: THREE.Texture) {
    this.max = max;
    const g = new THREE.PlaneGeometry(1, 1);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4);
    g.setAttribute('aP', this.a);
    this.mesh = new THREE.InstancedMesh(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uCloud: { value: tex } },
        vertexShader:
          'attribute vec4 aP; varying vec2 vU; varying vec4 vP; void main() { vU = uv - 0.5; vP = aP; vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); float s = length(instanceMatrix[0].xyz); float r = aP.w * 6.28 + aP.x; c.xy += mat2(cos(r), sin(r), -sin(r), cos(r)) * position.xy * s; gl_Position = projectionMatrix * c; }',
        fragmentShader:
          'varying vec2 vU; varying vec4 vP; uniform sampler2D uCloud; void main() { float n = texture2D(uCloud, vU * 0.4 + vP.w).r, r = length(vU) * 2.0; float a = smoothstep(1.0, 0.25, r + (n - 0.5) * 1.1) * vP.y; if (a < 0.01) discard; vec3 c = mix(vec3(0.006, 0.0075, 0.009), mix(vec3(1.6, 0.42, 0.06), vec3(2.6, 1.5, 0.5), smoothstep(0.7, 0.0, r + vP.x * 0.6)) * (1.0 - vP.x * 0.75), vP.z); gl_FragColor = vec4(c, a); \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
      }),
      max,
    );
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }
  add(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    s: number,
    a: number,
    hot: number,
    g: number,
  ) {
    this.d[this.i] = { x, y, z, vx, vy, vz, t: 0, life, s, a, hot, g };
    this.i = (this.i + 1) % this.max;
  }
  clear() {
    this.d = [];
    this.i = 0;
  }
  update(dt: number, _cam: THREE.Camera) {
    const m = this.mesh.instanceMatrix.array as Float32Array,
      q = this.a.array as Float32Array;
    let n = 0;
    for (const p of this.d) {
      if (!p || p.t > p.life) continue;
      p.t += dt;
      const k = p.t / p.life;
      if (k >= 1) continue;
      p.vy += p.g * dt;
      p.x += p.vx * dt;
      p.y = Math.max(0.2, p.y + p.vy * dt);
      p.z += p.vz * dt;
      const s = p.s * (0.5 + k * 1.9),
        o = n * 16;
      m.fill(0, o, o + 16);
      m[o] = m[o + 5] = m[o + 10] = s;
      m[o + 12] = p.x;
      m[o + 13] = p.y;
      m[o + 14] = p.z;
      m[o + 15] = 1;
      q[n * 4] = k;
      q[n * 4 + 1] = p.a * Math.min(1, k * 8) * (1 - k);
      q[n * 4 + 2] = p.hot;
      q[n * 4 + 3] = (p.life * 7.13) % 1;
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = this.a.needsUpdate = true;
  }
}
