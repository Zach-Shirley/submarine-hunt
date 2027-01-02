// Outside, under the water: your boat, the seabed, wrecks, mines, ice, torpedoes and explosions.
import * as THREE from 'three';
import { clamp, noise, rng, smooth } from '../sim/math.ts';
import { SCOPE, TORP_V, type World } from '../sim/world.ts';
import { makeMine, makeModel, makeTorpedo, type Model } from './hulls.ts';
import { disposeAll } from './kit.ts';
import { Life } from './life.ts';

// Water is lighter towards the surface: the fog colour depends on which way you look
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\nvarying float vFogDepth; varying float vFogUp;\n#endif';
THREE.ShaderChunk.fog_vertex =
  '#ifdef USE_FOG\nvFogDepth = length(mvPosition.xyz); vFogUp = dot(mvPosition.xyz, vec3(viewMatrix[1][0], viewMatrix[1][1], viewMatrix[1][2])) / max(vFogDepth, 0.001);\n#endif';
THREE.ShaderChunk.fog_pars_fragment =
  '#ifdef USE_FOG\nuniform vec3 fogColor; varying float vFogDepth; varying float vFogUp;\n#ifdef FOG_EXP2\nuniform float fogDensity;\n#else\nuniform float fogNear, fogFar;\n#endif\n#endif';
THREE.ShaderChunk.fog_fragment =
  '#ifdef USE_FOG\n#ifdef FOG_EXP2\nfloat fogFactor = 1.0 - exp(-pow(fogDensity * vFogDepth, 1.5));\n#else\nfloat fogFactor = smoothstep(fogNear, fogFar, vFogDepth);\n#endif\ngl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * (1.0 + 1.6 * max(vFogUp, 0.0) - 0.55 * max(-vFogUp, 0.0)), fogFactor);\n#endif';

const GRID = 110,
  STEP = 6;
interface Boom {
  o: THREE.Mesh;
  t: number;
  size: number;
}
const UP = new THREE.Vector3(14, 90, 10);
export class Deep {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(46, 1, 0.3, 900);
  yaw = 2.5;
  pitch = 0.12;
  dist = 78;
  /** Follows this torpedo when it is not 0. */ follow = 0;
  shake = 0;
  life = new Life();
  /** No lightning. */ soft = false;
  private mood = new THREE.Vector3(1, 1, 1);
  private moodSet = false;
  /** The cold line, or the edges of the echoing band, seen as a shimmer in the water. */ private veils: THREE.Mesh[] = [];
  private bolt = 0;
  private boltT = 5;
  private glows: Bubbles;
  private mats: Record<string, THREE.Material>;
  private tex: THREE.Texture;
  private fog = new THREE.FogExp2('#04161c', 0.0095);
  private top = new THREE.DirectionalLight('#a6dbe6', 1);
  private rim = new THREE.DirectionalLight('#3d8fa3', 0.6);
  private fill = new THREE.HemisphereLight('#2f7484', '#0f2a33', 1);
  private dome: THREE.Mesh;
  private bed: THREE.Mesh;
  private roof: THREE.Mesh;
  private lid: THREE.Mesh;
  private snow: THREE.Points;
  private rays: THREE.Mesh;
  private rocks: THREE.InstancedMesh;
  private models = new Map<number, Model>();
  private torps = new Map<number, Model>();
  private cans = new Map<object, THREE.Object3D>();
  private fixed = new THREE.Group();
  private bubbles: Bubbles;
  private fish = new Fish();
  private shoal = '';
  private booms: Boom[] = [];
  private flash = new THREE.PointLight('#ffb070', 0, 260, 1.6);
  private lamp = new THREE.SpotLight('#ffe2b0', 0, 90, 0.42, 0.7, 1.2);
  private u = {
    uTime: { value: 0 },
    uCloud: { value: null as THREE.Texture | null },
    uBright: { value: 1 },
    uEye: { value: new THREE.Vector3() },
    uFogC: { value: new THREE.Color() },
  };
  private at = new THREE.Vector3(1e9, 0, 0);
  private last = new THREE.Vector3();
  private w: World | null = null;
  private seen = new THREE.Vector3();
  private cam = new THREE.Vector3();
  private fresh = true;
  private lastTorp = new THREE.Vector3();
  private lastH = 0;
  constructor(tex: THREE.Texture, mats: Record<string, THREE.Material>) {
    this.mats = mats;
    this.tex = tex;
    this.u.uCloud.value = tex;
    this.scene.fog = this.fog;
    this.scene.background = null;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(600, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: this.u,
        vertexShader:
          'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader:
          'varying vec3 vD; uniform vec3 uFogC; void main() { vec3 d = normalize(vD); float s = max(dot(d, normalize(vec3(0.3, 0.9, -0.28))), 0.0); gl_FragColor = vec4(uFogC * (1.0 + 1.6 * max(d.y, 0.0) - 0.55 * max(-d.y, 0.0) + 2.6 * pow(s, 5.0)), 1.0); \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
      }),
    );
    dome.frustumCulled = false;
    dome.renderOrder = -2;
    this.dome = dome;
    const grid = () => {
        const g = new THREE.PlaneGeometry(GRID * STEP, GRID * STEP, GRID, GRID);
        g.rotateX(-Math.PI / 2);
        return g;
      },
      ground = new THREE.MeshStandardMaterial({ roughness: 0.96, metalness: 0 });
    ground.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying vec3 vW; uniform sampler2D uCloud; uniform float uTime, uBright;',
        )
        .replace(
          '#include <color_fragment>',
          `vec2 p = vW.xz; vec3 gn = normalize(cross(dFdx(vW), dFdy(vW))); float steep = 1.0 - abs(gn.y);
          float a = texture2D(uCloud, p / 90.0).r, b = texture2D(uCloud, p / 19.0).g, c = texture2D(uCloud, p / 4.3).b, r = sin(p.x * 1.7 + p.y * 0.8 + (b + a) * 11.0) * 0.5 + 0.5;
          vec3 sand = mix(vec3(0.42, 0.42, 0.36), vec3(0.2, 0.23, 0.22), smoothstep(0.35, 0.65, a)) * (0.72 + 0.4 * c) * (0.84 + 0.2 * r * smoothstep(0.7, 0.4, a));
          vec3 rock = mix(vec3(0.09, 0.115, 0.12), vec3(0.28, 0.3, 0.28), smoothstep(0.3, 0.7, texture2D(uCloud, vec2((p.x + p.y) / 60.0, vW.y / 9.0)).r)) * (0.6 + 0.8 * c);
          diffuseColor.rgb = mix(sand, rock, smoothstep(0.12, 0.3, steep + (b - 0.5) * 0.22)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09, 0.12, 0.07), smoothstep(0.58, 0.7, b * 0.5 + a * 0.5) * 0.6);
          // Moving moonlight, when it is not too deep
          float ca = pow(1.0 - abs(texture2D(uCloud, p / 31.0 + uTime * 0.012).r + texture2D(uCloud, p / 23.0 - uTime * 0.015).g - 1.0) * 1.8, 7.0); diffuseColor.rgb *= 1.0 + max(ca, 0.0) * 1.7 * uBright;`,
        );
    };
    this.bed = new THREE.Mesh(grid(), ground);
    this.bed.frustumCulled = false;
    const ice = new THREE.MeshStandardMaterial({
      color: '#7da9b8',
      roughness: 0.42,
      emissive: '#1b4a5a',
      emissiveIntensity: 0.75,
      side: THREE.DoubleSide,
    });
    ice.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform sampler2D uCloud;')
        .replace(
          '#include <color_fragment>',
          'if (vW.y > -1.0) discard; float ia = texture2D(uCloud, vW.xz / 40.0).r, ib = texture2D(uCloud, vW.xz / 9.0).b; diffuseColor.rgb *= 0.55 + 0.9 * ia * ib * 2.0;',
        )
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= smoothstep(-34.0, -3.0, vW.y) * (0.5 + texture2D(uCloud, vW.xz / 70.0).g);',
        );
    };
    this.roof = new THREE.Mesh(grid(), ice);
    this.roof.frustumCulled = false;
    this.lid = new THREE.Mesh(
      new THREE.PlaneGeometry(1400, 1400).rotateX(Math.PI / 2),
      new THREE.ShaderMaterial({
        uniforms: this.u,
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        vertexShader:
          'varying vec3 vW; void main() { vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }',
        fragmentShader: `varying vec3 vW; uniform sampler2D uCloud; uniform float uTime, uBright; uniform vec3 uEye, uFogC; void main() { vec3 r = vW - uEye; float d = length(r); vec2 p = vW.xz; float a = texture2D(uCloud, p / 37.0 + uTime * 0.02).r + texture2D(uCloud, p / 23.0 - uTime * 0.026).g - 1.0, l = pow(max(0.0, 1.0 - abs(a) * 2.6), 5.0), win = smoothstep(0.5, 0.95, abs(r.y) / d); vec3 c = uFogC * 3.2 + vec3(0.32, 0.52, 0.56) * (l * 0.26 + win * 0.16 + l * win * 0.5) * uBright; float f = exp(-pow(d * 0.0105, 1.5)); gl_FragColor = vec4(c, f); 
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
      }),
    );
    // Drifting specks
    const n = 2600,
      q = rng(4),
      pg = new THREE.BufferGeometry();
    pg.setAttribute(
      'position',
      new THREE.BufferAttribute(
        Float32Array.from({ length: n * 3 }, () => q() * 120),
        3,
      ),
    );
    this.snow = new THREE.Points(
      pg,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: this.u,
        vertexShader:
          'uniform vec3 uEye; uniform float uTime; varying float vA; void main() { vec3 p = position + vec3(sin(uTime * 0.13 + position.y) * 2.0 + uTime * 0.15, -uTime * 0.22, cos(uTime * 0.1 + position.x) * 2.0); p = mod(p - uEye, 120.0) - 60.0; float d = length(p); vA = smoothstep(60.0, 20.0, d) * smoothstep(0.8, 3.0, d); vec4 v = viewMatrix * vec4(p + uEye, 1.0); gl_Position = projectionMatrix * v; gl_PointSize = min(7.0, (20.0 + 34.0 * fract(position.x * 7.7)) / d + 0.8); }',
        fragmentShader:
          'varying float vA; uniform vec3 uFogC; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4((uFogC * 3.5 + 0.03) * smoothstep(1.0, 0.1, r) * vA, 1.0); \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
      }),
    );
    this.snow.frustumCulled = false;
    // Shafts of moonlight
    const rays: THREE.PlaneGeometry[] = [],
      rp: number[] = [],
      ru: number[] = [],
      ri: number[] = [];
    void rays;
    for (let i = 0; i < 30; i++) {
      const x = (q() - 0.5) * 250,
        z = (q() - 0.5) * 250,
        a = q() * 3.14,
        w = 7 + q() ** 1.7 * 17,
        o = rp.length / 3;
      for (const [u, v] of [
        [-1, 0],
        [1, 0],
        [1, 1],
        [-1, 1],
      ]) {
        const s = w * (0.5 + v * 1.1);
        rp.push(x + Math.cos(a) * u * s + v * 26, -v * 112, z + Math.sin(a) * u * s + v * 12);
        ru.push(u, v);
      }
      ri.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
    rg.setAttribute('uv', new THREE.Float32BufferAttribute(ru, 2));
    rg.setIndex(ri);
    this.rays = new THREE.Mesh(
      rg,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: this.u,
        vertexShader:
          'varying vec2 vU; varying vec3 vW; void main() { vU = uv; vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }',
        fragmentShader:
          'varying vec2 vU; varying vec3 vW; uniform sampler2D uCloud; uniform float uTime, uBright; uniform vec3 uEye; void main() { float n = texture2D(uCloud, vec2(vU.x * 0.13 + vW.x * 0.004, uTime * 0.012)).r; float a = (1.0 - vU.x * vU.x) * (1.0 - vU.y) * smoothstep(0.0, 0.22, vU.y) * smoothstep(0.35, 0.7, n) * smoothstep(8.0, 34.0, distance(vW, uEye)); vec3 q = normalize(cross(dFdx(vW), dFdy(vW))); a *= smoothstep(0.12, 0.55, abs(dot(q, normalize(vW - uEye)))); gl_FragColor = vec4(vec3(0.14, 0.31, 0.34) * a * 0.15 * uBright, 1.0); \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
      }),
    );
    this.rays.frustumCulled = false;
    for (let i = 0; i < 2; i++) {
      const v = new THREE.Mesh(
        new THREE.PlaneGeometry(700, 700).rotateX(-Math.PI / 2),
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          uniforms: this.u,
          vertexShader:
            'varying vec3 vW; void main() { vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }',
          fragmentShader:
            'varying vec3 vW; uniform sampler2D uCloud; uniform float uTime, uBright; uniform vec3 uEye, uFogC; void main() { vec3 r = vW - uEye; float d = length(r); vec2 q = vW.xz + vec2(sin(vW.z * 0.05 + uTime * 0.3), cos(vW.x * 0.04 + uTime * 0.25)) * 5.0; float n = texture2D(uCloud, q / vec2(150.0, 60.0) + uTime * 0.004).r, m = texture2D(uCloud, q / 41.0 - uTime * 0.007).g; float band = pow(max(1.0 - abs(n + m - 1.0) * 1.5, 0.0), 5.0); float a = (0.2 + 0.8 * band) * smoothstep(6.0, 40.0, d) * exp(-d * 0.008) * smoothstep(0.0, 0.05, abs(r.y / d)); gl_FragColor = vec4((uFogC * 2.2 + vec3(0.004, 0.009, 0.014)) * a, 1.0); \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
        }),
      );
      v.frustumCulled = false;
      this.veils.push(v);
    }
    const rock = new THREE.IcosahedronGeometry(1, 2),
      rpz = rock.attributes.position;
    for (let i = 0; i < rpz.count; i++) {
      const x = rpz.getX(i),
        y = rpz.getY(i),
        z = rpz.getZ(i),
        k = 0.72 + 0.55 * noise(x * 2.1 + 9, z * 2.1 + y * 2.7 + 5, 3);
      rpz.setXYZ(i, x * k, y * k * 0.72, z * k);
    }
    rock.computeVertexNormals();
    this.rocks = new THREE.InstancedMesh(rock, new THREE.MeshStandardMaterial({ color: '#39423f', roughness: 1 }), 420);
    this.rocks.frustumCulled = false;
    this.bubbles = new Bubbles(5200);
    this.glows = new Bubbles(2200, true);
    this.scene.add(
      dome,
      this.top,
      this.top.target,
      this.rim,
      this.rim.target,
      this.fill,
      this.bed,
      this.roof,
      this.lid,
      this.snow,
      this.rays,
      this.rocks,
      this.fixed,
      this.bubbles.points,
      this.glows.points,
      ...this.veils,
      this.life.group,
      this.fish.mesh,
      this.flash,
      this.lamp,
      this.lamp.target,
    );
  }
  setWorld(w: World) {
    this.w = w;
    for (const l of [this.models, this.torps])
      for (const m of l.values()) {
        this.scene.remove(m.group);
        disposeAll(m.group);
      }
    this.models.clear();
    this.torps.clear();
    for (const o of this.cans.values()) this.scene.remove(o);
    this.cans.clear();
    for (const b of this.booms) this.scene.remove(b.o);
    this.booms = [];
    this.bubbles.clear();
    this.glows.clear();
    this.moodSet = false;
    disposeAll(this.fixed);
    this.fixed.clear();
    const old: Record<string, THREE.Material> = {
      paint: new THREE.MeshStandardMaterial({ color: '#4d5a4a', roughness: 1, vertexColors: true, side: THREE.DoubleSide }),
      steel: new THREE.MeshStandardMaterial({ color: '#5a4a38', roughness: 1, vertexColors: true }),
      glow: new THREE.MeshStandardMaterial({ color: '#060808' }),
    };
    for (const q of w.plan.sea.wrecks ?? []) {
      const m = makeModel(q.big ? 'tanker' : 'freighter', q.x + 7, old);
      m.group.position.set(q.x, -w.sea.floor(q.x, q.z) + 3.4, q.z);
      m.group.rotation.set(0.05, q.turn, 0.42, 'YXZ');
      m.group.userData.wreck = true;
      this.fixed.add(m.group);
    }
    if (w.mines.length) {
      const one = makeMine(this.mats);
      w.mines.forEach((m) => {
        const c = one.clone();
        c.position.set(m.x, -m.depth, m.z);
        c.userData.mine = m;
        this.fixed.add(c);
      });
    }
    this.at.set(1e9, 0, 0);
    this.follow = 0;
    this.fresh = true;
    this.last.set(w.you.x, -w.you.depth, w.you.z);
  }
  /** Moves the piece of seabed that is drawn. */
  private ground(x: number, z: number) {
    const s = STEP * 6,
      X = Math.round(x / s) * s,
      Z = Math.round(z / s) * s;
    if (this.at.x === X && this.at.z === Z) return;
    this.at.set(X, 0, Z);
    const S = this.w!.sea,
      set = (m: THREE.Mesh, f: (x: number, z: number) => number) => {
        const p = m.geometry.attributes.position;
        for (let i = 0; i < p.count; i++) p.setY(i, f(p.getX(i) + X, p.getZ(i) + Z));
        p.needsUpdate = true;
        m.geometry.computeVertexNormals();
        m.position.set(X, 0, Z);
      };
    // Rock shelves and ripples, drawn only: the rules keep everyone 4 metres clear of the floor
    const bed = (x: number, z: number) => {
      const r = 1 - Math.abs(noise(x / 46, z / 46, 15) - 0.5) * 2;
      return -S.floor(x, z) + (noise(x / 13, z / 13, 6) - 0.5) * 1.8 + Math.max(0, r - 0.8) * 13 * noise(x / 120, z / 120, 16);
    };
    set(this.bed, bed);
    this.life.plant(this.w!, X, Z, bed);
    this.roof.visible = !!S.plan.ice;
    this.lid.visible = true;
    if (S.plan.ice)
      set(this.roof, (x, z) => {
        const k = S.ice(x, z);
        return k ? -k - (noise(x / 11, z / 11, 12) - 0.5) * 3.4 : 1;
      });
    // Rocks belong to places, so they stay put as you pass
    const m = new THREE.Matrix4(),
      q = new THREE.Quaternion(),
      e = new THREE.Euler();
    let n = 0;
    const C = 30,
      R = 320;
    for (let i = Math.floor((X - R) / C); i < (X + R) / C; i++)
      for (let j = Math.floor((Z - R) / C); j < (Z + R) / C && n < 420; j++) {
        const h = noise(i * 7.31, j * 5.17, 77);
        if (h < 0.5) continue;
        const a = noise(i * 3.3 + 0.5, j * 2.9, 78),
          b = noise(i * 1.7, j * 4.1 + 0.5, 79),
          x = (i + a) * C,
          z = (j + b) * C,
          k = 0.8 + (h - 0.5) ** 1.6 * 24 * b;
        m.compose(
          new THREE.Vector3(x, -S.floor(x, z) + k * 0.1, z),
          q.setFromEuler(e.set(a, b * 6, h)),
          new THREE.Vector3(k * (0.8 + a), k * (0.7 + b * 0.7), k),
        );
        this.rocks.setMatrixAt(n++, m);
      }
    this.rocks.count = n;
    this.rocks.instanceMatrix.needsUpdate = true;
  }
  blast(x: number, z: number, depth: number, size: number) {
    const o = new THREE.Mesh(
      new THREE.IcosahedronGeometry(1, 22),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uK: { value: 0 }, uCloud: { value: this.tex } },
        vertexShader:
          'uniform sampler2D uCloud; uniform float uK; varying vec3 vN, vV; varying float vQ; void main() { float n = texture2D(uCloud, position.xy * 0.3 + position.z * 0.21 + uK * 0.2).r; float n2 = texture2D(uCloud, position.yz * 0.9 + position.x * 0.7 - uK * 0.3).g; n = n * 0.6 + n2 * 0.4; vQ = n; vec3 p = position * (0.6 + 0.85 * n); vN = normalMatrix * normal; vec4 v = modelViewMatrix * vec4(p, 1.0); vV = -v.xyz; gl_Position = projectionMatrix * v; }',
        fragmentShader:
          'uniform float uK; varying vec3 vN, vV; varying float vQ; void main() { float f = 1.0 - abs(dot(normalize(vN), normalize(vV))); vec3 hot = mix(vec3(5.0, 2.6, 0.9), vec3(2.2, 0.5, 0.08), vQ), cold = vec3(0.16, 0.3, 0.33) * (0.3 + f * 1.6 + vQ * 0.5); float h = smoothstep(0.2, 0.0, uK); gl_FragColor = vec4(mix(cold, hot, h), mix(0.1 + 0.5 * f, 1.0, h) * smoothstep(1.0, 0.45, uK)); \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
      }),
    );
    o.position.set(x, -depth, z);
    this.scene.add(o);
    this.booms.push({ o, t: 0, size: 13 * size });
    this.flash.position.copy(o.position);
    this.flash.intensity = 26000 * size;
    for (let i = 0; i < 900 * size; i++) {
      const a = Math.random() * 6.28,
        u = Math.random() * 2 - 1,
        s = Math.sqrt(1 - u * u),
        v = 5 + Math.random() ** 2 * 26;
      this.bubbles.add(
        x + Math.cos(a) * s * 3,
        -depth + u * 3,
        z + Math.sin(a) * s * 3,
        Math.cos(a) * s * v,
        u * v,
        Math.sin(a) * s * v,
        3 + Math.random() * 5,
        0.06 + Math.random() ** 5 * 0.7,
      );
    }
    const d = this.camera.position.distanceTo(o.position);
    this.shake = Math.max(this.shake, clamp(1.3 - d / 260, 0, 1) * size);
  }
  /** `alpha` places things between two steps of the game. */
  update(dt: number, real: number, aspect: number, calm: boolean) {
    const w = this.w!,
      y = w.you;
    this.u.uTime.value += dt;
    this.sync(dt);
    const torp = this.follow ? this.torps.get(this.follow) : undefined,
      cam = this.camera,
      want = new THREE.Vector3(),
      look = new THREE.Vector3();
    if (this.follow) {
      if (torp) this.lastTorp.copy(torp.group.position);
      const p = this.lastTorp,
        h = torp ? (this.lastH = torp.group.rotation.y) : this.lastH;
      look.copy(p);
      if (torp) {
        const f = new THREE.Vector3(-Math.sin(h), 0, -Math.cos(h));
        look.addScaledVector(f, 16);
        want
          .copy(p)
          .addScaledVector(f, -13)
          .add(new THREE.Vector3(Math.cos(h) * 3.6, 2.6, -Math.sin(h) * 3.6));
      }
      // After the hit, draw back slowly to watch the ship go down
      else want.set(p.x + Math.sin(h) * 96 + Math.cos(h) * 46, -24, p.z + Math.cos(h) * 96 - Math.sin(h) * 46);
    } else {
      const c = Math.cos(this.pitch);
      look.set(y.x, -y.depth + 1.5, y.z);
      want.set(
        y.x + Math.sin(this.yaw) * c * this.dist,
        -y.depth + Math.sin(this.pitch) * this.dist,
        y.z - Math.cos(this.yaw) * c * this.dist,
      );
    }
    const bed = -w.sea.floor(want.x, want.z) + 3,
      ice = w.sea.ice(want.x, want.z);
    want.y = clamp(want.y, bed, Math.max(bed, -1.2 - ice));
    const k = this.fresh ? 1 : 1 - Math.exp(-real * (this.follow ? (torp ? 7 : 0.75) : 9));
    if (this.follow && torp && this.cam.distanceTo(want) < 60)
      this.cam.addScaledVector(this.seen.set(Math.sin(-torp.group.rotation.y), 0, -Math.cos(torp.group.rotation.y)), TORP_V * dt);
    this.cam.lerp(want, this.cam.distanceTo(want) > 160 ? 1 : k);
    if (!this.follow) this.cam.copy(want);
    this.fresh = false;
    this.shake *= Math.exp(-real * 2.6);
    const s = calm ? 0 : this.shake * this.shake * 1.6,
      t = performance.now() / 1000;
    cam.position.copy(this.cam).add(new THREE.Vector3(Math.sin(t * 41) * s, Math.sin(t * 53) * s, Math.sin(t * 37) * s));
    cam.aspect = aspect;
    cam.fov = this.follow ? 58 : aspect < 1 ? 58 : 44;
    cam.lookAt(look);
    cam.updateProjectionMatrix();
    this.u.uEye.value.copy(cam.position);
    this.dome.position.copy(cam.position);
    this.ground(look.x, look.z);
    // It gets darker as you go down
    const deep = -cam.position.y,
      under = w.sea.ice(y.x, y.z) > 2 ? 0.9 : 1,
      b = this.storm(real) + Math.exp(-deep / 68) * (0.55 + 0.45 * (w.plan.sea.moon ?? 1)) * under;
    this.u.uBright.value = b * 1.5;
    // Each kind of water has its own colour: murky green in a storm, pale under ice, violet where it echoes, blue under the cold line
    const P = w.plan.sea,
      cold = w.sea.layerAt(y.x, y.z),
      mood = this.mood,
      tint = new THREE.Vector3(1, 1, 1);
    if (P.ice) tint.set(2.3, 1.35, 1.12);
    else if (P.echo) tint.set(2.6, 0.7, 1.28);
    else if (P.rain === 1) tint.set(2.2, 1.05, 0.62);
    else if (w.squall > 0) tint.lerp(new THREE.Vector3(1.9, 0.95, 0.7), w.squall);
    if (cold && !P.ice) tint.lerp(new THREE.Vector3(0.8, 0.62, 1.5), smooth(cold - 5, cold + 8, -cam.position.y) * 0.9);
    mood.lerp(tint, this.moodSet ? Math.min(1, real * 1.2) : 1);
    this.moodSet = true;
    this.u.uFogC.value.setRGB((0.0012 + 0.006 * b) * mood.x, (0.0052 + 0.034 * b) * mood.y, (0.0078 + 0.046 * b) * mood.z);
    this.veils.forEach((v, i) => {
      const at = P.echo ? P.echo[i] : i ? 0 : cold;
      v.visible = !!at;
      if (!at) return;
      const gx = w.sea.layerAt(look.x + 60, look.z) - w.sea.layerAt(look.x - 60, look.z),
        gz = w.sea.layerAt(look.x, look.z + 60) - w.sea.layerAt(look.x, look.z - 60);
      v.position.set(look.x, -at, look.z);
      v.rotation.set(P.echo ? 0 : gz / 120, 0, P.echo ? 0 : -gx / 120);
    });
    this.fog.color.copy(this.u.uFogC.value);
    this.fog.density = (0.0066 - 0.0012 * (1 - b)) * (P.rain === 1 ? 1.35 : 1 + 0.25 * w.squall);
    const light = this.mats.paint.userData.light;
    light.uCaus.value = 2.6 * Math.min(1, b * 1.3);
    light.uSeaT.value = this.u.uTime.value;
    this.life.update(w, this.u.uTime.value, dt, b, this.u.uFogC.value, this.fog.density, cam.position);
    this.glows.update(this.u.uTime.value, this.u.uFogC.value);
    this.top.intensity = 2.4 + 11 * b;
    this.rim.intensity = 4.2 + 5 * b;
    this.fill.intensity = 1.9 + 3.2 * b;
    this.top.position.copy(look).add(this.seen.subVectors(cam.position, look).setY(0).normalize().multiplyScalar(46).add(UP));
    this.top.target.position.copy(look);
    this.rim.position
      .copy(look)
      .addScaledVector(this.seen.subVectors(look, cam.position).setY(0).normalize(), 60)
      .add(new THREE.Vector3(20, 22, 0));
    this.rim.target.position.copy(look);
    this.lid.position.set(look.x, 0, look.z);
    this.rays.position.set(Math.round(look.x / 90) * 90, 0, Math.round(look.z / 90) * 90);
    this.rays.visible = b > 0.12 && !w.plan.sea.ice;
    this.flash.intensity *= Math.exp(-real * 4.2);
    for (const q of this.booms) {
      q.t += dt || real * 0.0;
      const k = q.t / 1.9;
      (q.o.material as THREE.ShaderMaterial).uniforms.uK.value = k;
      q.o.scale.setScalar(q.size * (0.25 + 1.05 * smooth(0, 0.34, k) - 0.35 * smooth(0.34, 0.62, k) + 0.5 * smooth(0.6, 1, k)));
      q.o.position.y += dt * 3 * k;
      if (k >= 1) {
        this.scene.remove(q.o);
        disposeAll(q.o);
      }
    }
    this.booms = this.booms.filter((q) => q.t < 1.9);
    this.bubbles.update(this.u.uTime.value, this.u.uFogC.value);
    // One shoal of fish lives in each 420 m square of sea, and circles its own spot as you pass
    const gx = Math.round(y.x / 420),
      gz = Math.round(y.z / 420),
      key = `${gx} ${gz}`;
    if (key !== this.shoal) {
      const q = rng(gx * 7919 + gz * 104729 + 11);
      q();
      const x = gx * 420 + (q() - 0.5) * 240,
        z = gz * 420 + (q() - 0.5) * 240,
        low = w.sea.floor(x, z) - 14;
      this.shoal = key;
      this.fish.home.set(x, -clamp(y.depth + (q() - 0.4) * 26, w.sea.ice(x, z) + 14, low), z);
    }
    this.fish.update(this.u.uTime.value, b, this.u.uFogC.value, this.fog.density);
  }
  /** Lightning far above, in bad weather: the whole sea shows for a moment. */
  private storm(real: number) {
    const w = this.w!,
      wild = Math.max(w.plan.sea.rain === 1 ? 1 : 0, w.plan.sea.ice ? 0 : w.squall);
    this.bolt *= Math.exp(-real * 5);
    if ((this.boltT -= real) < 0) {
      this.boltT = 0.12 + (Math.random() < 0.4 ? 0.1 : 4 + Math.random() * 9);
      if (wild > 0.5 && !this.soft) this.bolt = 0.35 + Math.random() * 0.55;
    }
    return this.bolt * Math.exp(-w.you.depth / 90);
  }
  private sync(dt: number) {
    const w = this.w!,
      y = w.you,
      eye = this.camera.position,
      pose = (g: THREE.Object3D, x: number, d: number, z: number, h: number, pitch: number, roll: number) => {
        g.position.set(x, -d, z);
        g.rotation.set(pitch, -h, roll, 'YXZ');
      };
    for (const b of w.boats) {
      let m = this.models.get(b.id);
      const near = Math.hypot(b.x - eye.x, b.z - eye.z) < 420;
      if (b.gone || (!m && !near && b !== y)) {
        if (m && b.gone) {
          m.group.visible = b.sunk > 0;
        }
        continue;
      }
      if (!m) {
        m = makeModel(b.look ?? b.kind, b.id, this.mats);
        this.models.set(b.id, m);
        this.scene.add(m.group);
      }
      m.group.visible = near || b === y;
      const was = m.group.userData,
        sub = b.kind === 'sub' || b.kind === 'hunter',
        d = sub ? b.depth : b.sunk ? b.depth : 0,
        rate = dt > 0 ? (d - (was.d ?? d)) / dt : 0,
        turn = dt > 0 ? (b.h - (was.h ?? b.h)) / dt : 0;
      was.d = d;
      was.h = b.h;
      was.p = (was.p ?? 0) + (clamp(-rate * 0.07, -0.28, 0.28) - (was.p ?? 0)) * Math.min(1, dt * 1.2);
      was.r = (was.r ?? 0) + (clamp(Math.abs(turn) > 3 ? 0 : -turn * 1.4, -0.16, 0.16) - (was.r ?? 0)) * Math.min(1, dt * 1.5);
      const fall = b.sunk ? w.t - b.sunk : 0;
      pose(
        m.group,
        b.x,
        d,
        b.z,
        b.h,
        sub ? was.p + (b.sunk ? -Math.min(0.5, fall * 0.03) : 0) : fall ? Math.min(0.8, fall * 0.03) * (b.id % 2 ? 1 : -1) : 0,
        was.r + Math.min(0.6, fall * 0.03),
      );
      for (const s of m.spin) s.o.rotation[s.axis] += dt * s.k * (s.axis === 'y' ? 9 : b.v * 0.9);
      if (!m.group.visible || !dt) continue;
      const tail = new THREE.Vector3(0, sub ? 0 : -2.5, m.length / 2 + 1).applyEuler(m.group.rotation).add(m.group.position);
      // Fast propellers leave a trail
      const n = b.sunk ? 0 : Math.max(0, b.v - (sub ? 6 : 1)) * dt * 9;
      for (let i = 0; i < n || Math.random() < n - i; i++)
        this.bubbles.add(
          tail.x + (Math.random() - 0.5) * 2,
          tail.y + (Math.random() - 0.5) * 2,
          tail.z + (Math.random() - 0.5) * 2,
          (Math.random() - 0.5) * 1.5,
          0.3,
          (Math.random() - 0.5) * 1.5,
          2 + Math.random() * 3,
          0.1 + Math.random() * 0.22,
        );
      if (b.sunk && fall < 60)
        for (let i = 0; i < dt * 70; i++) {
          const o = new THREE.Vector3((Math.random() - 0.5) * 9, Math.random() * 5, (Math.random() - 0.5) * m.length * 0.8)
            .applyEuler(m.group.rotation)
            .add(m.group.position);
          if (o.y < -0.5)
            this.bubbles.add(
              o.x,
              o.y,
              o.z,
              (Math.random() - 0.5) * 2,
              2,
              (Math.random() - 0.5) * 2,
              4 + Math.random() * 4,
              0.2 + Math.random() * 0.8,
            );
        }
      if (sub && b.v > 0.6 && !b.sunk) {
        // In the dark, the sea itself lights up where the boat moves: the faster, the brighter
        const dark = clamp(1.15 - this.u.uBright.value * 1.1, 0, 1),
          n = dt * b.v * 17 * dark;
        for (let i = 0; i < n || Math.random() < n - i; i++) {
          const back = Math.random() ** 0.6,
            a = Math.random() * 6.28,
            o = new THREE.Vector3(
              Math.cos(a) * 3.1 * (1.1 - back * 0.7),
              Math.sin(a) * 3.1 * (1.1 - back * 0.7),
              (back - 0.45) * m.length,
            )
              .applyEuler(m.group.rotation)
              .add(m.group.position);
          this.glows.add(
            o.x,
            o.y,
            o.z,
            (Math.random() - 0.5) * 0.9,
            (Math.random() - 0.5) * 0.7,
            (Math.random() - 0.5) * 0.9,
            1.6 + Math.random() * 3.4,
            0.05 + Math.random() ** 3 * 0.17,
          );
        }
      }
      if (b === y) {
        // Letting water in or blowing it out as you change depth
        if (Math.abs(rate) > 1.2 && Math.random() < dt * 26)
          this.bubbles.add(
            b.x + (Math.random() - 0.5) * 3,
            -d + 4,
            b.z + (Math.random() - 0.5) * 30,
            0,
            1.2,
            0,
            4,
            0.12 + Math.random() * 0.25,
          );
        if (y.hull < 50 && Math.random() < dt * (60 - y.hull) * 0.5)
          this.bubbles.add(
            b.x,
            -d + 3,
            b.z,
            (Math.random() - 0.5) * 2,
            1.5,
            (Math.random() - 0.5) * 2,
            6,
            0.2 + Math.random() * 0.5,
          );
        const up = y.depth <= SCOPE + 2;
        void up;
      }
    }
    for (const k of w.torps) {
      let m = this.torps.get(k.id);
      if (!m) {
        m = makeTorpedo(this.mats);
        this.torps.set(k.id, m);
        this.scene.add(m.group);
      }
      const g = m.group,
        was = g.userData.d ?? k.depth;
      g.userData.d = k.depth;
      pose(g, k.x, k.depth, k.z, k.h, dt > 0 ? clamp((was - k.depth) / dt / TORP_V, -0.4, 0.4) : g.rotation.x, 0);
      m.spin[0].o.rotation.z += dt * 40;
      g.visible = g.position.distanceTo(eye) < 300;
      if (g.visible && dt > 0)
        for (let i = 0; i < dt * 260; i++) {
          const b = Math.random() * TORP_V * dt;
          this.bubbles.add(
            k.x - Math.sin(k.h) * (3.5 + b) + (Math.random() - 0.5) * 0.4,
            -k.depth + (Math.random() - 0.5) * 0.4,
            k.z + Math.cos(k.h) * (3.5 + b) + (Math.random() - 0.5) * 0.4,
            (Math.random() - 0.5) * 0.8,
            0.2,
            (Math.random() - 0.5) * 0.8,
            2 + Math.random() * 3.5,
            0.03 + Math.random() ** 2 * 0.15,
          );
        }
    }
    for (const [id, m] of this.torps)
      if (!w.torps.some((k) => k.id === id)) {
        this.scene.remove(m.group);
        disposeAll(m.group);
        this.torps.delete(id);
      }
    // Depth charges tumble down past you
    for (const c of w.charges) {
      let o = this.cans.get(c);
      if (!o) {
        o = new THREE.Mesh(CAN, this.mats.steel);
        this.scene.add(o);
        this.cans.set(c, o);
      }
      o.position.set(c.x, -c.depth, c.z);
      o.rotation.x += dt * 2.1;
      o.rotation.z += dt * 1.3;
      if (dt > 0 && o.position.distanceTo(eye) < 260 && Math.random() < dt * 40)
        this.bubbles.add(
          c.x,
          -c.depth + 0.6,
          c.z,
          (Math.random() - 0.5) * 0.6,
          1,
          (Math.random() - 0.5) * 0.6,
          3,
          0.1 + Math.random() * 0.25,
        );
    }
    for (const [c, o] of this.cans)
      if (!w.charges.includes(c as never)) {
        this.scene.remove(o);
        this.cans.delete(c);
      }
    for (const d of w.decoys)
      if (dt > 0 && Math.hypot(d.x - eye.x, d.z - eye.z) < 300)
        for (let i = 0; i < dt * 90; i++)
          this.bubbles.add(
            d.x + (Math.random() - 0.5) * 3,
            -d.depth + (Math.random() - 0.5) * 3,
            d.z + (Math.random() - 0.5) * 3,
            (Math.random() - 0.5) * 4,
            1,
            (Math.random() - 0.5) * 4,
            3 + Math.random() * 3,
            0.15 + Math.random() * 0.4,
          );
    for (const o of this.fixed.children) {
      const m = o.userData.mine;
      o.visible = o.position.distanceTo(eye) < 330 && !m?.gone;
      if (m) o.rotation.z = Math.sin(this.u.uTime.value * 0.4 + m.x) * 0.05;
    }
  }
}
const CAN = new THREE.CylinderGeometry(0.55, 0.55, 1.4, 14);
(() => {
  const c = new Float32Array(CAN.attributes.position.count * 3).fill(0.12);
  CAN.setAttribute('color', new THREE.BufferAttribute(c, 3));
})();
/** A shoal of silver fish. The graphics chip moves them, so they cost almost nothing. */
class Fish {
  mesh: THREE.InstancedMesh;
  home = new THREE.Vector3(1e6, 0, 0);
  private u = {
    uTime: { value: 0 },
    uHome: { value: this.home },
    uLight: { value: 1 },
    uFogC: { value: new THREE.Color() },
    uFog: { value: 0.006 },
  };
  constructor() {
    const n = 260,
      ring = [
        [-0.5, 0, 0],
        [-0.3, 0.1, 0.05],
        [-0.05, 0.17, 0.075],
        [0.2, 0.12, 0.05],
        [0.4, 0.035, 0.015],
      ],
      p: number[] = [],
      ix: number[] = [];
    for (const [x, h, w] of ring)
      for (const [a, b] of [
        [0, 1],
        [1, 0.1],
        [0, -1],
        [-1, 0.1],
      ])
        p.push(a * w, b * h, x);
    for (let i = 0; i < ring.length - 1; i++)
      for (let k = 0; k < 4; k++) {
        const a = i * 4 + k,
          b = i * 4 + ((k + 1) % 4);
        ix.push(a, b, a + 4, b, b + 4, a + 4);
      }
    // Tail and back fin
    const t = p.length / 3;
    p.push(0, 0, 0.36, 0, 0.17, 0.6, 0, 0, 0.5, 0, -0.17, 0.6, 0, 0.15, -0.1, 0, 0.26, 0.08, 0, 0.12, 0.16);
    ix.push(t, t + 1, t + 2, t, t + 2, t + 3, t + 4, t + 5, t + 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setIndex(ix);
    g.computeVertexNormals();
    const q = rng(77),
      s = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      s[i * 4] = q();
      s[i * 4 + 1] = q() + q() - 1;
      s[i * 4 + 2] = q() + q() - 1;
      s[i * 4 + 3] = q();
    }
    g.setAttribute('aS', new THREE.InstancedBufferAttribute(s, 4));
    this.mesh = new THREE.InstancedMesh(
      g,
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: this.u,
        vertexShader: `attribute vec4 aS; uniform vec3 uHome; uniform float uTime; varying vec3 vN, vP; varying float vB;
          vec3 path(float t) { float a = t * 0.11; return vec3(cos(a) * 34.0 + sin(a * 2.3) * 9.0, sin(a * 1.7) * 5.0, sin(a) * 26.0 + cos(a * 1.9) * 8.0); }
          void main() {
            float lag = aS.x * 9.0 + aS.w * 3.0, t = uTime + 400.0 - lag; vec3 c = path(t), f = normalize(path(t + 0.5) - c), r = normalize(cross(f, vec3(0.0, 1.0, 0.0))), u = cross(r, f);
            float open = 0.75 + 0.35 * sin(uTime * 0.23 + aS.x * 3.0);
            c += (r * aS.y * 9.0 + u * aS.z * 5.5) * open + vec3(sin(uTime * 0.7 + aS.w * 40.0), sin(uTime * 0.9 + aS.w * 70.0), cos(uTime * 0.6 + aS.w * 50.0)) * 0.5;
            vec3 p = position; float k = p.z + 0.5; p.x += sin(uTime * (7.0 + aS.w * 3.0) - k * 5.0 + aS.w * 30.0) * 0.09 * k; p *= 1.0 + aS.w * 0.9;
            vec3 w = uHome + c + r * p.x + u * p.y - f * p.z; vN = r * normal.x + u * normal.y - f * normal.z; vP = w; vB = position.y;
            gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
        fragmentShader: `varying vec3 vN, vP; varying float vB; uniform vec3 uFogC; uniform float uLight, uFog;
          void main() { vec3 n = normalize(vN), v = vP - cameraPosition; float d = length(v); v /= d; if (dot(n, v) > 0.0) n = -n;
            float glint = pow(max(dot(reflect(v, n), normalize(vec3(0.28, 0.93, 0.2))), 0.0), 5.0);
            vec3 c = mix(vec3(0.42, 0.52, 0.54), vec3(0.05, 0.085, 0.1), smoothstep(0.0, 0.1, vB)) * (0.07 + 0.32 * uLight * (0.45 + 0.55 * n.y)) + vec3(0.5, 0.75, 0.78) * glint * (0.05 + 0.7 * uLight);
            c = mix(c, uFogC * (1.0 + 1.6 * max(v.y, 0.0) - 0.55 * max(-v.y, 0.0)), 1.0 - exp(-pow(uFog * d, 1.5)));
            gl_FragColor = vec4(c, 1.0);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
      }),
      n,
    );
    this.mesh.frustumCulled = false;
  }
  update(t: number, light: number, fog: THREE.Color, density: number) {
    this.u.uTime.value = t;
    this.u.uLight.value = light;
    this.u.uFogC.value.copy(fog);
    this.u.uFog.value = density;
  }
}
class Bubbles {
  points: THREE.Points;
  private a: THREE.BufferAttribute;
  private b: THREE.BufferAttribute;
  private i = 0;
  private max: number;
  private now = 0;
  private lo = 1e9;
  private hi = -1;
  private u = { uTime: { value: 0 }, uC: { value: new THREE.Color() } };
  constructor(max: number, glow = false) {
    this.max = max;
    const g = new THREE.BufferGeometry();
    this.a = new THREE.BufferAttribute(new Float32Array(max * 3).fill(-9999), 3);
    this.b = new THREE.BufferAttribute(new Float32Array(max * 3), 3);
    const c = new THREE.BufferAttribute(new Float32Array(max * 3), 3);
    g.setAttribute('position', this.a);
    g.setAttribute('aV', this.b);
    g.setAttribute('aT', c);
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        ...(glow ? { blending: THREE.AdditiveBlending } : {}),
        uniforms: this.u,
        vertexShader:
          'attribute vec3 aV, aT; uniform float uTime; varying float vA; void main() { float t = uTime - aT.x, k = t / aT.y; vec3 p = position; float d = (1.0 - exp(-t * 1.5)) / 1.5; p += aV * d; p.y += t * (0.8 + aT.z * 1.6); p.x += sin(t * 3.0 + aT.x * 9.0) * 0.12; vA = k > 1.0 || k < 0.0 || p.y > 0.0 ? 0.0 : (1.0 - k) * min(1.0, t * 6.0); vec4 v = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * v; float z = -v.z; vA *= exp(-pow(z * 0.0088, 1.5)); gl_PointSize = vA > 0.0 ? clamp(aT.z * (1.0 + k * 1.4) * 900.0 / z, 1.0, 20.0) : 0.0; }',
        fragmentShader: glow
          ? 'varying float vA; uniform vec3 uC; void main() { float r = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(0.08, 0.72, 0.85) * (smoothstep(1.0, 0.0, r) * 0.55 + smoothstep(0.4, 0.0, r)) * vA, 1.0); \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}'
          : 'varying float vA; uniform vec3 uC; void main() { vec2 p = gl_PointCoord - 0.5; float r = length(p) * 2.0; if (r > 1.0 || vA <= 0.0) discard; float rim = smoothstep(0.55, 0.95, r) * smoothstep(1.0, 0.92, r), spec = smoothstep(0.32, 0.0, length(p - vec2(-0.16, -0.18)) * 2.0); vec3 c = uC * 3.0 + vec3(0.05, 0.085, 0.09); gl_FragColor = vec4(c * (0.5 + rim * 1.6 + spec * 2.6), vA * (0.16 + rim * 0.6 + spec * 0.7)); \n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
      }),
    );
    this.points.frustumCulled = false;
    // What was added stays marked until it has really been drawn
    this.points.onAfterRender = () => {
      this.lo = 1e9;
      this.hi = -1;
    };
  }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number) {
    const i = this.i;
    this.a.setXYZ(i, x, y, z);
    this.b.setXYZ(i, vx, vy, vz);
    (this.points.geometry.attributes.aT as THREE.BufferAttribute).setXYZ(i, this.now, life, size);
    this.lo = Math.min(this.lo, i);
    this.hi = Math.max(this.hi, i);
    this.i = (i + 1) % this.max;
  }
  clear() {
    (this.a.array as Float32Array).fill(-9999);
    (this.points.geometry.attributes.aT.array as Float32Array).fill(0);
    this.lo = 0;
    this.hi = this.max - 1;
  }
  update(t: number, c: THREE.Color) {
    this.now = this.u.uTime.value = t;
    this.u.uC.value.copy(c);
    if (this.hi < 0) return;
    for (const q of [this.a, this.b, this.points.geometry.attributes.aT as THREE.BufferAttribute]) {
      q.clearUpdateRanges();
      q.addUpdateRange(this.lo * 3, (this.hi - this.lo + 1) * 3);
      q.needsUpdate = true;
    }
  }
}
