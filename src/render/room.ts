// The control room: red lamps, pipes, working dials and the crew at their places. -z is towards the bow.
import * as THREE from 'three';
import { clamp, rng } from '../sim/math.ts';
import { SAFE, type World } from '../sim/world.ts';
import { Kit, canvasTexture } from './kit.ts';

type V3 = [number, number, number];
const INK = '#d9d2bd';
/** A dial face drawn once; the needle is a separate mesh. */
const face = (label: string, max: number, step: number, red = 0) =>
  canvasTexture(256, 256, (c) => {
    c.fillStyle = '#0c0e0e';
    c.fillRect(0, 0, 256, 256);
    c.translate(128, 128);
    c.lineCap = 'butt';
    if (red) {
      c.strokeStyle = '#8e2018';
      c.lineWidth = 12;
      c.beginPath();
      c.arc(0, 0, 100, -Math.PI * 1.25 + (red / max) * Math.PI * 1.5, Math.PI * 0.25);
      c.stroke();
    }
    for (let i = 0; i <= max / step; i++)
      for (let k = 0; k < (i < max / step ? 5 : 1); k++) {
        const a = -Math.PI * 1.25 + ((i + k / 5) / (max / step)) * Math.PI * 1.5;
        c.strokeStyle = INK;
        c.lineWidth = k ? 2 : 5;
        c.beginPath();
        c.moveTo(Math.cos(a) * 108, Math.sin(a) * 108);
        c.lineTo(Math.cos(a) * (k ? 98 : 88), Math.sin(a) * (k ? 98 : 88));
        c.stroke();
        if (!k) {
          c.fillStyle = INK;
          c.font = '600 25px "Sofia Sans Condensed"';
          c.textAlign = 'center';
          c.textBaseline = 'middle';
          c.fillText(String(i * step), Math.cos(a) * 68, Math.sin(a) * 68);
        }
      }
    c.fillStyle = '#9d957e';
    c.font = '600 21px "Sofia Sans Condensed"';
    c.fillText(label, 0, 62);
  });
const compass = () =>
  canvasTexture(256, 256, (c) => {
    c.fillStyle = '#0c0e0e';
    c.fillRect(0, 0, 256, 256);
    c.translate(128, 128);
    for (let i = 0; i < 36; i++) {
      c.save();
      c.rotate((i / 36) * Math.PI * 2);
      c.fillStyle = INK;
      c.fillRect(-1.5, -112, i % 3 ? 2 : 4, i % 3 ? 10 : 18);
      if (i % 9 === 0) {
        c.font = '700 40px "Sofia Sans Condensed"';
        c.textAlign = 'center';
        c.fillText('NESW'[i / 9], 0, -58);
      }
      c.restore();
    }
  });
interface Dial {
  needle: THREE.Object3D;
  read: (w: World) => number;
  max: number;
  v: number;
}
export class Room {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(56, 1, 0.05, 40);
  shake = 0;
  private dials: Dial[] = [];
  private compass!: THREE.Object3D;
  private reds: { l: THREE.PointLight; m: THREE.MeshStandardMaterial; k: number }[] = [];
  private lamp = new THREE.SpotLight('#ffca86', 13, 7, 0.86, 0.55, 1.5);
  private hang = new THREE.Group();
  private swing = 0;
  private swingV = 0;
  private scope = new THREE.Group();
  private tubes: THREE.MeshStandardMaterial[] = [];
  private screen: THREE.CanvasTexture;
  private sc: CanvasRenderingContext2D;
  private glow = new THREE.PointLight('#46e6d0', 3.4, 3.4, 1.6);
  private helm: THREE.Object3D[] = [];
  private warms: { l: THREE.PointLight; k: number }[] = [];
  private beams: THREE.ShaderMaterial[] = [];
  private crew: { g: THREE.Object3D; k: number; y: number }[] = [];
  /** 0 to 1: how hunted the crew feels. */ dread = 0;
  private dust!: THREE.Points;
  private fall: number[] = [];
  private roll = 0;
  private pitch = 0;
  private lastH = 0;
  private lastD = 0;
  private dark = 0;
  private t = 0;
  private n = 0;
  private drops: THREE.LineSegments;
  private mats: Record<string, THREE.Material>;
  constructor(tex: THREE.Texture, r: THREE.WebGLRenderer) {
    this.scene.background = new THREE.Color('#030202');
    this.scene.fog = new THREE.FogExp2('#160b09', 0.05);
    // A few soft boxes of light, so metal has something to reflect
    const env = new THREE.Scene(),
      put = (c: string, k: number, p: V3, s: V3) => {
        const m = new THREE.Mesh(
          new THREE.BoxGeometry(...s),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) }),
        );
        m.position.set(...p);
        env.add(m);
      };
    env.background = new THREE.Color('#070404');
    put('#ff2a14', 7, [0, 4, -5], [1.4, 0.3, 1.4]);
    put('#ff2a14', 7, [0, 4, 4], [1.4, 0.3, 1.4]);
    put('#ffb873', 9, [0.4, 3.4, 0], [0.8, 0.2, 0.8]);
    put('#2ac8b6', 4.5, [5, 0, -1], [0.2, 1, 1]);
    put('#30201a', 1, [0, -4, 0], [9, 0.2, 9]);
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(env, 0.03).texture;
    this.scene.environmentIntensity = 0.62;
    pm.dispose();
    const grime = <T extends THREE.Material>(m: T, k: number) => {
      m.onBeforeCompile = (s) => {
        s.uniforms.uG = { value: tex };
        s.vertexShader = s.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vO, vON;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = position; vON = normal;');
        s.fragmentShader = s.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vO, vON; uniform sampler2D uG; float gq;')
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>\nvec3 an = abs(vON); vec2 gu = an.x > 0.6 ? vO.zy : an.y > 0.6 ? vO.xz : vO.xy; gq = texture2D(uG, gu * 0.55).r * 0.6 + texture2D(uG, gu * vec2(2.6, 0.9)).g * 0.4; float ch = smoothstep(0.62, 0.72, texture2D(uG, gu * 1.7).b * 0.6 + gq * 0.42); diffuseColor.rgb *= 0.62 + 0.75 * gq; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.15, 0.11, 0.085), ch * ${k.toFixed(2)});`,
          )
          .replace(
            '#include <roughnessmap_fragment>',
            '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (gq - 0.5) * 0.55, 0.12, 1.0);',
          );
      };
      return m;
    };
    this.mats = {
      // Walls and people use a simple kind of shading: the full kind took most of each frame on built-in graphics
      paint: grime(new THREE.MeshPhongMaterial({ vertexColors: true, specular: '#3a342e', shininess: 26 }), 0.5),
      metal: grime(
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.88, side: THREE.DoubleSide }),
        0.2,
      ),
      cloth: new THREE.MeshLambertMaterial({ vertexColors: true }),
      skin: new THREE.MeshPhongMaterial({ vertexColors: true, specular: '#33241c', shininess: 18 }),
    };
    this.shell();
    this.helmSide();
    this.soundSide();
    this.middle();
    this.table();
    // The sound screen
    const cv = document.createElement('canvas');
    cv.width = cv.height = 192;
    // Kept in ordinary memory: copying it back from the graphics chip each time cost two thirds of the frame rate
    this.sc = cv.getContext('2d', { willReadFrequently: true })!;
    this.screen = new THREE.CanvasTexture(cv);
    this.screen.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Mesh(
      new THREE.CircleGeometry(0.235, 40),
      new THREE.MeshBasicMaterial({ map: this.screen, toneMapped: false }),
    );
    s.position.set(1.71, 1.32, -1.28);
    s.rotation.set(0, -Math.PI / 2 - 0.02, 0);
    this.scene.add(s, this.glow);
    this.glow.position.set(1.35, 1.35, -1.28);
    // Burst pipes for a damaged hull: thin streaks of water from up to three places
    const n = 1500,
      g = new THREE.BufferGeometry(),
      q = rng(3),
      seeds: number[] = [],
      ends: number[] = [];
    for (let i = 0; i < n; i++) {
      const v = [q(), q(), q(), i % 3];
      seeds.push(...v, ...v);
      ends.push(0, 0, 0, 1, 0, 0);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(ends, 3));
    g.setAttribute('aS', new THREE.Float32BufferAttribute(seeds, 4));
    this.drops = new THREE.LineSegments(
      g,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uT: { value: 0 }, uJets: { value: 0 } },
        vertexShader: `attribute vec4 aS; uniform float uT, uJets; varying float vA;
          void main() {
            float k = fract(aS.x + uT * (1.15 + aS.y * 0.35)) - position.x * 0.022; float t = max(k, 0.0) * 0.95;
            vec3 o = aS.w < 0.5 ? vec3(-1.5, 2.02, -1.5) : aS.w < 1.5 ? vec3(1.28, 2.0, -2.3) : vec3(-0.62, 2.28, -1.0);
            vec3 d = aS.w < 0.5 ? vec3(2.1, 0.5, 0.5) : aS.w < 1.5 ? vec3(-1.9, 0.2, 0.9) : vec3(0.5, -0.6, 0.35);
            float a = aS.y * 6.283, r = sqrt(aS.z) * 0.42; d += vec3(cos(a) * r * 0.6, sin(a) * r, cos(a + 1.0) * r);
            vec3 p = o + d * t; p.y -= 4.6 * t * t; vA = aS.w < uJets && p.y > 0.0 ? (1.0 - k * 0.75) * (0.45 + 0.55 * aS.z) : 0.0;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
        fragmentShader:
          'varying float vA; void main() { if (vA <= 0.0) discard; gl_FragColor = vec4(vec3(0.95, 0.6, 0.52) * vA * 0.5, 1.0); }',
      }),
    );
    this.drops.frustumCulled = false;
    this.drops.visible = false;
    this.scene.add(this.drops);
  }
  private addKit(k: Kit) {
    const g = k.build(this.mats, true);
    this.scene.add(g);
    return g;
  }
  private red(x: number, y: number, z: number, k: number) {
    const m = new THREE.MeshStandardMaterial({ color: '#300', emissive: '#ff2412', emissiveIntensity: 3.4, roughness: 0.3 }),
      b = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), m),
      l = new THREE.PointLight('#ff3018', k, 7, 1.5),
      cage = new Kit();
    b.scale.set(1, 1.3, 1);
    b.position.set(x, y, z);
    l.position.set(x, y - 0.12, z);
    cage.add('metal', new THREE.CylinderGeometry(0.09, 0.1, 0.06, 14), '#4d4a44', { at: [x, y + 0.1, z] });
    for (let i = 0; i < 4; i++)
      cage.add('metal', new THREE.TorusGeometry(0.1, 0.006, 5, 18, Math.PI), '#6d6a62', {
        at: [x, y + 0.06, z],
        turn: [Math.PI, (i * Math.PI) / 4, 0],
      });
    for (const h of [0.02, -0.04])
      cage.add('metal', new THREE.TorusGeometry(h > 0 ? 0.098 : 0.083, 0.005, 5, 18), '#6d6a62', {
        at: [x, y + h, z],
        turn: [Math.PI / 2, 0, 0],
      });
    this.addKit(cage).traverse((o) => (o.castShadow = false));
    this.scene.add(b, l);
    this.reds.push({ l, m, k });
  }
  private warm(c: string, k: number, far: number, at: V3) {
    const l = new THREE.PointLight(c, k, far, 1.6);
    l.position.set(...at);
    this.scene.add(l);
    this.warms.push({ l, k });
  }
  /** Light hanging in the damp air: under the table lamp, from the next room, and at the sound screen. */
  private air() {
    const mat = (c: string, k: number) =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { uC: { value: new THREE.Color(c) }, uK: { value: k } },
        vertexShader:
          'varying vec2 vU; varying vec3 vN, vV; void main() { vU = uv; vec4 p = modelViewMatrix * vec4(position, 1.0); vV = -normalize(p.xyz); vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * p; }',
        fragmentShader:
          'varying vec2 vU; varying vec3 vN, vV; uniform vec3 uC; uniform float uK; void main() { float e = pow(abs(dot(vN, vV)), 1.6); gl_FragColor = vec4(uC * uK * e * vU.y * vU.y, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
      });
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 1.15, 1.45, 40, 1, true), mat('#ffb878', 0.2));
    cone.position.y = -1.55;
    this.hang.add(cone);
    // From the doorway towards us, spreading along the floor
    const g = new THREE.CylinderGeometry(0.42, 1.25, 2.6, 36, 1, true);
    g.rotateX(-Math.PI / 2);
    g.scale(1, 1.5, 1);
    const door = new THREE.Mesh(g, mat('#ffc48a', 0.13));
    door.position.set(0, 1, -3.1);
    this.scene.add(door);
    this.beams.push(cone.material as THREE.ShaderMaterial, door.material as THREE.ShaderMaterial);
  }
  /** Things people have put up: a clock, a chart, a postcard, mugs on hooks, a coat. */
  private pinned() {
    const k = new Kit(),
      z = -4.27;
    k.add('metal', new THREE.CylinderGeometry(0.15, 0.15, 0.05, 32), '#a18c58', {
      at: [0.98, 2.02, z],
      turn: [Math.PI / 2, 0, 0],
    });
    k.add('paint', new THREE.CylinderGeometry(0.128, 0.128, 0.06, 32), '#d9cfb4', {
      at: [0.98, 2.02, z],
      turn: [Math.PI / 2, 0, 0],
    });
    k.rod('paint', [0.98, 2.02, z + 0.035], [0.98, 2.12, z + 0.035], 0.005, '#1a1411', 5);
    k.rod('paint', [0.98, 2.02, z + 0.035], [1.04, 1.98, z + 0.035], 0.007, '#1a1411', 5);
    k.box('cloth', 0.62, 0.44, 0.006, '#b8a97c', { at: [-1.02, 2.28, z + 0.01], turn: [0, 0, 0.03] }, 0.002);
    for (let i = 0; i < 5; i++)
      k.rod(
        'cloth',
        [-1.28 + i * 0.1, 2.14 + (i % 2) * 0.1, z + 0.02],
        [-1.18 + i * 0.1, 2.24 - (i % 2) * 0.06, z + 0.02],
        0.004,
        '#8b2418',
        4,
      );
    k.box('cloth', 0.15, 0.1, 0.006, '#7fa3a0', { at: [-0.62, 1.98, z + 0.01], turn: [0, 0, -0.08] }, 0.002);
    // Mugs on a rail above the sound desk, swinging a little in no wind at all
    k.rod('metal', [1.62, 1.92, -2.0], [1.62, 1.92, -0.7], 0.008, '#8c7a4c', 6);
    for (const [i, c] of ['#b9b2a0', '#8f2519', '#4e6f78', '#b9b2a0', '#a9853f'].entries()) {
      k.add('paint', new THREE.CylinderGeometry(0.04, 0.036, 0.085, 16), c, {
        at: [1.6, 1.85, -1.9 + i * 0.27],
        turn: [0.35, 0, 0.3],
      });
      k.add('paint', new THREE.TorusGeometry(0.026, 0.006, 6, 14), c, { at: [1.6, 1.9, -1.9 + i * 0.27] });
    }
    // An oilskin on its hook
    k.add('cloth', new THREE.CylinderGeometry(0.05, 0.17, 0.72, 14), '#a8802c', { at: [-1.62, 1.1, -3.75], size: [1, 1, 0.6] });
    k.add('cloth', new THREE.SphereGeometry(0.09, 12, 9), '#8f6b22', { at: [-1.62, 1.48, -3.75], size: [1, 0.8, 0.7] });
    this.addKit(k);
  }
  private shell() {
    const k = new Kit(),
      R = 2.3,
      C = 1.28,
      wall = '#8d9388';
    // Hull plating, ribs, stringers
    const g = new THREE.CylinderGeometry(R, R, 9, 48, 1, true);
    g.rotateX(Math.PI / 2);
    g.scale(-1, 1, 1);
    k.add('paint', g, wall, { at: [0, C, -1] });
    for (let i = 0; i < 9; i++) {
      const z = -5 + i * 0.98;
      k.add('paint', new THREE.TorusGeometry(R - 0.05, 0.034, 6, 56), '#6b6d62', { at: [0, C, z], size: [1, 1, 1.4] });
      k.add('paint', new THREE.TorusGeometry(R - 0.12, 0.02, 6, 56), '#6b6d62', { at: [0, C, z], size: [1, 1, 3] });
    }
    // Deck: a grid of steel plates
    for (let i = 0; i < 9; i++)
      for (let j = -2; j < 2; j++)
        k.box(
          'metal',
          0.94,
          0.03,
          0.94,
          (i + j) % 2 ? '#2b2a27' : '#312f2b',
          { at: [j * 0.96 + 0.48, -0.015, -5 + i * 0.96] },
          0.012,
        );
    for (let i = 0; i < 46; i++)
      k.box(
        'metal',
        0.03,
        0.012,
        0.3,
        '#47443e',
        { at: [-1.7 + ((i * 0.37) % 3.4), 0.004, -5 + ((i * 1.31) % 8)], turn: [0, i % 2 ? 0.7 : -0.7, 0] },
        0.004,
      );
    // Pipes along the roof and walls
    const r = rng(8),
      tones = ['#7a6248', '#5d6660', '#6d5a50', '#4d5652', '#8a7a58', '#5a2c24'];
    for (let i = 0; i < 26; i++) {
      const a = (i / 25 - 0.5) * 3.5 + (r() - 0.5) * 0.05,
        q = 0.016 + r() ** 2 * 0.045,
        d = R - 0.17 - q - r() * 0.05,
        x = Math.sin(a) * d,
        y = C + Math.cos(a) * d,
        c = tones[Math.floor(r() * 6)],
        m = r() < 0.45 ? 'metal' : 'paint',
        z0 = r() < 0.3 ? -3 + r() * 2 : -5.3,
        z1 = 3.2;
      if (r() < 0.35) {
        const z = -2.6 + r() * 2.4,
          s = 0.86;
        k.pipe(
          m,
          [
            [x, y, z0],
            [x, y, z - 0.12],
            [x * s, C + (y - C) * s, z],
            [x * s, C + (y - C) * s, z + 0.4],
            [x, y, z + 0.52],
            [x, y, z1],
          ],
          q,
          c,
          9,
          0.12,
        );
      } else k.rod(m, [x, y, z0], [x, y, z1], q, c, 10);
      for (let z = z0 + r(); z < 2; z += 0.98)
        k.add('metal', new THREE.TorusGeometry(q * 1.35, 0.008, 5, 12), '#8a857a', { at: [x, y, z] });
      if (r() < 0.4) {
        const z = -3.4 + r() * 3.6,
          ix = x * 0.93,
          iy = C + (y - C) * 0.93;
        k.rod('metal', [x, y, z], [ix * 0.96, C + (iy - C) * 0.96, z], 0.014, '#8b7a4a', 7);
        const h = new THREE.TorusGeometry(0.06, 0.011, 7, 20);
        for (const e of [0, 1, 2])
          k.rod(
            'metal',
            [ix * 0.96 + Math.cos((e * Math.PI) / 3) * 0.055, C + (iy - C) * 0.96, z + Math.sin((e * Math.PI) / 3) * 0.055],
            [ix * 0.96 - Math.cos((e * Math.PI) / 3) * 0.055, C + (iy - C) * 0.96, z - Math.sin((e * Math.PI) / 3) * 0.055],
            0.006,
            '#8c2a1e',
            5,
          );
        k.add('paint', h, '#97291c', { at: [ix * 0.96, C + (iy - C) * 0.96, z], turn: [Math.PI / 2, 0, 0] });
      }
    }
    // Far wall with an oval doorway into the next room
    const s = new THREE.Shape();
    s.absarc(0, C, R, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absellipse(0, 1.02, 0.45, 0.8, 0, Math.PI * 2, true);
    s.holes.push(hole);
    k.add('paint', new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: false, curveSegments: 48 }), '#86917f', {
      at: [0, 0, -4.4],
    });
    k.add('metal', new THREE.TorusGeometry(1, 0.075, 8, 48), '#5a5850', { at: [0, 1.02, -4.28], size: [0.46, 0.81, 0.7] });
    for (let i = 0; i < 12; i++)
      k.box(
        'metal',
        0.05,
        0.05,
        0.05,
        '#89857a',
        { at: [Math.cos((i / 12) * 6.28) * 0.6, 1.02 + Math.sin((i / 12) * 6.28) * 0.95, -4.27] },
        0.015,
      );
    // The heavy door, swung open
    k.add('paint', new THREE.CylinderGeometry(1, 1, 0.07, 36), '#6b6d62', {
      at: [-0.82, 1.02, -3.93],
      turn: [Math.PI / 2, 0.5, 0],
      size: [0.44, 1, 0.79],
    });
    k.add('metal', new THREE.TorusGeometry(0.17, 0.017, 8, 26), '#97907c', { at: [-0.78, 1.02, -3.83], turn: [0, 0.5, 0] });
    for (let i = 0; i < 3; i++)
      k.rod(
        'metal',
        [-0.78 - Math.cos(i * 1.05) * 0.15, 1.02 - Math.sin(i * 1.05) * 0.17, -3.83 + Math.cos(i * 1.05) * 0.08],
        [-0.78 + Math.cos(i * 1.05) * 0.15, 1.02 + Math.sin(i * 1.05) * 0.17, -3.83 - Math.cos(i * 1.05) * 0.08],
        0.009,
        '#97907c',
        6,
      );
    // Small things on the far wall
    for (const [x, y, w, h] of [
      [0.92, 1.5, 0.34, 0.44],
      [1.32, 1.36, 0.26, 0.34],
      [1, 0.85, 0.42, 0.52],
      [-1.35, 1.75, 0.3, 0.3],
      [1.42, 0.86, 0.22, 0.44],
      [0.72, 2.12, 0.3, 0.2],
    ]) {
      k.box('paint', w, h, 0.16, '#5e6157', { at: [x, y, -4.22] }, 0.02);
      k.rod('metal', [x, y + h / 2, -4.22], [x, y + h / 2 + 0.6, -4.26], 0.013, '#3c3a35', 6);
      for (let i = 0; i < 3; i++)
        k.add('metal', new THREE.CylinderGeometry(0.016, 0.016, 0.03, 10), '#a49a7d', {
          at: [x - w * 0.25 + i * w * 0.25, y - h * 0.22, -4.13],
          turn: [Math.PI / 2, 0, 0],
        });
    }
    k.add('paint', new THREE.CylinderGeometry(0.075, 0.075, 0.42, 16), '#8f2519', { at: [0.62, 0.36, -4.15] });
    k.add('metal', new THREE.SphereGeometry(0.075, 14, 8, 0, 7, 0, 1.57), '#8f2519', { at: [0.62, 0.57, -4.15] });
    // Shapes in the next room
    k.box('paint', 0.5, 1.4, 0.5, '#3a3c36', { at: [0.62, 0.7, -5.4] }, 0.04);
    k.add('paint', new THREE.CylinderGeometry(R, R, 2, 32, 1, true), '#5a5c52', {
      at: [0, C, -5.4],
      turn: [Math.PI / 2, 0, 0],
      size: [-1, 1, 1],
    });
    k.box('paint', 3, 3, 0.1, '#4c4e46', { at: [0, 1.2, -6.3] });
    this.addKit(k);
    this.red(-0.62, 3.1, -3.1, 3.6);
    this.red(0.86, 3.02, -0.6, 3.2);
    // Each person has a light of their own: amber over the dials, white from the next room, green at the sound screen
    this.warm('#ffb35e', 3.6, 4.2, [-1.28, 1.98, -1.7]);
    this.warm('#ffd9a8', 6.5, 5.5, [0.1, 1.75, -5.0]);
    // The lamp over the dials: a long brass shade
    const s2 = new Kit();
    s2.add('metal', new THREE.CylinderGeometry(0.07, 0.07, 1.5, 18, 1, true, 0, Math.PI), '#a18c58', {
      at: [-1.46, 2.06, -1.9],
      turn: [Math.PI / 2, -0.9, 0],
    });
    for (const z of [-2.55, -1.25]) s2.rod('metal', [-1.46, 2.1, z], [-1.66, 2.34, z], 0.011, '#8c7a4c', 7);
    this.addKit(s2).traverse((o) => (o.castShadow = false));
    for (const [w, h, d, x, y, z, c] of [
      [0.05, 0.03, 1.36, -1.45, 2.05, -1.9, [3, 1.9, 0.9]],
      [0.5, 0.05, 0.16, 0.15, 2.3, -5.3, [3.2, 2.5, 1.7]],
    ] as [number, number, number, number, number, number, V3][]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(...c) }));
      m.position.set(x, y, z);
      this.scene.add(m);
    }
    this.scene.add(new THREE.HemisphereLight('#6a3a2c', '#0c0a0b', 0.62));
    this.air();
    this.pinned();
  }
  private dial(
    x: number,
    y: number,
    z: number,
    r: number,
    ry: number,
    tex: THREE.Texture,
    read?: (w: World) => number,
    max = 1,
    tilt = 0,
  ) {
    const g = new THREE.Group(),
      k = new Kit();
    g.position.set(x, y, z);
    g.rotation.set(0, ry, tilt, 'YXZ');
    k.add('metal', new THREE.CylinderGeometry(r * 1.16, r * 1.22, 0.07, 36), '#8c7a4c', {
      turn: [Math.PI / 2, 0, 0],
      at: [0, 0, -0.02],
    });
    k.add('metal', new THREE.TorusGeometry(r * 1.06, r * 0.09, 8, 40), '#a18c58', { at: [0, 0, 0.02] });
    g.add(k.build(this.mats));
    const f = new THREE.Mesh(
      new THREE.CircleGeometry(r, 40),
      new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.5,
        emissive: '#ffffff',
        emissiveMap: tex,
        emissiveIntensity: 0.34,
      }),
    );
    f.position.z = 0.017;
    g.add(f);
    if (read) {
      const n = new THREE.Group(),
        m = new THREE.Mesh(new THREE.BoxGeometry(r * 0.05, r * 0.98, 0.006), new THREE.MeshBasicMaterial({ color: '#ff6a3a' })),
        c = new THREE.Mesh(
          new THREE.CylinderGeometry(r * 0.1, r * 0.1, 0.02, 16).rotateX(Math.PI / 2),
          new THREE.MeshStandardMaterial({ color: '#221', roughness: 0.4 }),
        );
      m.position.y = r * 0.34;
      n.position.z = 0.026;
      n.add(m, c);
      g.add(n);
      this.dials.push({ needle: n, read, max, v: 0 });
    } else this.compass = f;
    this.scene.add(g);
  }
  private helmSide() {
    const k = new Kit(),
      x = -1.86;
    // Panel boards on the left wall
    k.box('paint', 0.14, 0.95, 2.7, '#565a50', { at: [x - 0.03, 1.5, -1.9] }, 0.03);
    k.box('paint', 0.3, 0.6, 2.7, '#4b4e46', { at: [x + 0.04, 0.68, -1.9] }, 0.03);
    const r = rng(12);
    for (let i = 0; i < 16; i++) {
      const z = -3.1 + (i % 8) * 0.11,
        y = 0.86 - Math.floor(i / 8) * 0.2;
      k.rod('metal', [x + 0.19, y, z], [x + 0.29, y + (r() < 0.5 ? 0.07 : -0.05), z], 0.011, '#a29878', 6);
      k.add(i % 3 ? 'paint' : 'metal', new THREE.SphereGeometry(0.019, 10, 8), i % 3 ? '#8f2519' : '#b0a37c', {
        at: [x + 0.3, y + 0.03, z],
      });
    }
    // Two seats
    for (const z of [-2.45, -1.35]) {
      k.add('metal', new THREE.CylinderGeometry(0.03, 0.03, 0.45, 10), '#6d6a60', { at: [-1.02, 0.22, z] });
      k.add('metal', new THREE.CylinderGeometry(0.17, 0.19, 0.03, 18), '#4d4a42', { at: [-1.02, 0.015, z] });
      k.add('cloth', new THREE.CylinderGeometry(0.19, 0.18, 0.07, 20), '#3a1c14', { at: [-1.02, 0.47, z] });
    }
    k.box('paint', 0.03, 0.22, 0.5, '#2c2e29', { at: [x + 0.05, 1.86, -0.8] }, 0.01);
    this.addKit(k);
    this.dial(x + 0.08, 1.66, -1.9, 0.235, Math.PI / 2, face('DEPTH, M', 250, 50, SAFE), (w) => w.you.depth, 250);
    this.dial(x + 0.08, 1.62, -2.52, 0.15, Math.PI / 2, face('SPEED, M/S', 16, 4), (w) => w.you.v, 16);
    this.dial(x + 0.08, 1.62, -1.32, 0.15, Math.PI / 2, compass());
    this.dial(x + 0.08, 1.28, -2.3, 0.09, Math.PI / 2, face('NOISE', 80, 20, 45), (w) => w.noise, 80);
    this.dial(x + 0.08, 1.28, -1.52, 0.09, Math.PI / 2, face('HULL', 100, 25), (w) => w.you.hull, 100);
    this.dial(x + 0.08, 1.7, -2.98, 0.085, Math.PI / 2, face('AIR', 10, 2), () => 7.4, 10);
    this.dial(x + 0.08, 1.4, -2.98, 0.085, Math.PI / 2, face('POWER', 10, 2), (w) => 1 + w.you.v * 0.5, 10);
    // Two hand wheels
    for (const z of [-2.45, -1.35]) {
      const h = new Kit();
      h.add('metal', new THREE.TorusGeometry(0.2, 0.017, 9, 36), '#a9a08a');
      for (let i = 0; i < 3; i++)
        h.rod(
          'metal',
          [Math.cos((i * Math.PI) / 3) * 0.2, Math.sin((i * Math.PI) / 3) * 0.2, 0],
          [-Math.cos((i * Math.PI) / 3) * 0.2, -Math.sin((i * Math.PI) / 3) * 0.2, 0],
          0.01,
          '#8d8670',
          7,
        );
      h.add('metal', new THREE.CylinderGeometry(0.035, 0.05, 0.24, 14), '#6f6a5a', {
        turn: [Math.PI / 2, 0, 0],
        at: [0, 0, -0.1],
      });
      const g = h.build(this.mats, true),
        o = new THREE.Group();
      o.position.set(x + 0.36, 1.02, z);
      o.rotation.y = Math.PI / 2;
      o.add(g);
      this.scene.add(o);
      this.helm.push(g);
      this.person(
        [-1.02, 0.5, z],
        Math.PI / 2,
        'sit',
        [
          [-0.13, 0.62, 0.52],
          [0.13, 0.62, 0.52],
        ],
        z < -2 ? '#33445a' : '#5c4a36',
        z < -2,
      );
    }
  }
  private soundSide() {
    const k = new Kit(),
      x = 1.8;
    k.box('paint', 0.5, 0.78, 1.7, '#4b4e46', { at: [x + 0.06, 0.39, -1.5] }, 0.03);
    k.box('paint', 0.42, 0.04, 1.8, '#2f2c27', { at: [x - 0.2, 0.8, -1.5] }, 0.012);
    k.box('paint', 0.26, 0.76, 0.86, '#3f423b', { at: [x + 0.05, 1.24, -1.28] }, 0.03);
    k.box('paint', 0.2, 0.62, 0.66, '#454840', { at: [x + 0.08, 1.2, -2.1] }, 0.03);
    k.add('metal', new THREE.TorusGeometry(0.25, 0.022, 9, 44), '#8d8468', {
      at: [1.705, 1.32, -1.28],
      turn: [0, Math.PI / 2, 0],
    });
    k.add('metal', new THREE.TorusGeometry(0.13, 0.014, 8, 30), '#a49a7c', {
      at: [1.55, 0.98, -1.5],
      turn: [0.2, Math.PI / 2, 0.4],
    });
    for (let i = 0; i < 7; i++)
      k.add('metal', new THREE.CylinderGeometry(0.023, 0.028, 0.035, 14), i % 3 ? '#1e1d1a' : '#a49a7c', {
        at: [1.665, 0.95 + (i % 2) * 0.075, -0.98 - i * 0.05],
        turn: [0, 0, Math.PI / 2],
      });
    for (let i = 0; i < 12; i++)
      k.add('metal', new THREE.CylinderGeometry(0.017, 0.02, 0.03, 10), i % 4 ? '#24231f' : '#a49a7c', {
        at: [1.76, 1.02 + Math.floor(i / 4) * 0.13, -1.88 - (i % 4) * 0.13],
        turn: [0, 0, Math.PI / 2],
      });
    // A notebook, a mug, and a cable
    k.box('cloth', 0.2, 0.012, 0.15, '#b3a88b', { at: [1.5, 0.827, -1.86], turn: [0, 0.2, 0] }, 0.003);
    k.add('paint', new THREE.CylinderGeometry(0.034, 0.03, 0.08, 16), '#a39c8c', { at: [1.48, 0.86, -0.86] });
    k.pipe(
      'cloth',
      [
        [1.7, 1, -1.6],
        [1.5, 0.84, -1.62],
        [1.3, 1, -1.5],
        [1.17, 1.3, -1.4],
      ],
      0.007,
      '#141311',
      6,
      0.5,
    );
    k.add('metal', new THREE.CylinderGeometry(0.03, 0.03, 0.45, 10), '#6d6a60', { at: [0.98, 0.22, -1.38] });
    k.add('cloth', new THREE.CylinderGeometry(0.19, 0.18, 0.07, 20), '#3a1c14', { at: [0.98, 0.47, -1.38] });
    // Torpedo board
    k.box('paint', 0.1, 0.5, 0.62, '#4f5249', { at: [x + 0.12, 1.5, -2.95] }, 0.02);
    k.box('metal', 0.14, 0.07, 0.4, '#8f2519', { at: [x + 0.06, 1.33, -2.95] }, 0.02);
    // Speaker horn
    k.add('metal', new THREE.CylinderGeometry(0.03, 0.11, 0.16, 18, 1, true), '#8d8468', {
      at: [1.5, 2.12, -2.35],
      turn: [0, 0, 2.2],
    });
    this.addKit(k);
    for (let i = 0; i < 4; i++) {
      const m = new THREE.MeshStandardMaterial({ color: '#021', emissive: '#48e0a8', emissiveIntensity: 2 }),
        o = new THREE.Mesh(new THREE.SphereGeometry(0.023, 12, 8), m);
      o.position.set(x + 0.06, 1.58, -3.14 + i * 0.13);
      this.scene.add(o);
      this.tubes.push(m);
    }
    this.person(
      [0.98, 0.5, -1.38],
      -Math.PI / 2,
      'sit',
      [
        [-0.16, 0.5, 0.48],
        [0.15, 0.42, 0.5],
      ],
      '#41523e',
      false,
      true,
    );
  }
  private middle() {
    const k = new Kit(),
      g = this.scope;
    // Periscope: a polished tube, the head box, folding handles
    k.add('metal', new THREE.CylinderGeometry(0.095, 0.095, 3.4, 28), '#b7b09c', { at: [0, 2.9, 0] });
    k.add('metal', new THREE.CylinderGeometry(0.15, 0.15, 0.46, 28), '#5b5a50', { at: [0, 1.52, 0] });
    k.box('metal', 0.26, 0.32, 0.24, '#4d4c44', { at: [0, 1.55, 0.13] }, 0.04);
    k.add('cloth', new THREE.CylinderGeometry(0.05, 0.038, 0.08, 16), '#141311', {
      at: [0, 1.6, 0.29],
      turn: [Math.PI / 2, 0, 0],
    });
    for (const q of [-1, 1]) {
      k.rod('metal', [q * 0.12, 1.42, 0.06], [q * 0.4, 1.4, 0.1], 0.017, '#9a9279', 9);
      k.rod('cloth', [q * 0.25, 1.41, 0.08], [q * 0.42, 1.4, 0.1], 0.026, '#1b1916', 10);
    }
    for (const y of [1.32, 1.74, 2.1])
      k.add('metal', new THREE.TorusGeometry(0.115, 0.016, 7, 28), '#8c7a4c', { at: [0, y, 0], turn: [Math.PI / 2, 0, 0] });
    g.add(k.build(this.mats, true));
    g.position.set(0.02, 0, -2.1);
    this.scene.add(g);
    const w = new Kit();
    w.add('metal', new THREE.CylinderGeometry(0.24, 0.26, 0.05, 28), '#4a4840', { at: [0.02, 0.02, -2.1] });
    w.add('metal', new THREE.CylinderGeometry(0.21, 0.24, 0.3, 28), '#5f5c50', { at: [0.02, 3.36, -2.1] });
    // Ladder and hatch
    for (const q of [-1, 1]) w.rod('metal', [0.52 + q * 0.17, 0, -3.35], [0.52 + q * 0.17, 3.4, -3.35], 0.018, '#8b8779', 8);
    for (let y = 0.3; y < 3.3; y += 0.29) w.rod('metal', [0.35, y, -3.35], [0.69, y, -3.35], 0.013, '#9b9686', 7);
    this.addKit(w);
    this.person(
      [-0.36, 0, -2.75],
      -1.05,
      'stand',
      [
        [-0.14, 0.98, 0.18],
        [0.24, 1.12, 0.34],
      ],
      '#2c3a4c',
      true,
    );
  }
  private table() {
    const k = new Kit(),
      map = canvasTexture(1024, 700, (c) => {
        c.fillStyle = '#8d8060';
        c.fillRect(0, 0, 1024, 700);
        const r = rng(9);
        for (let i = 0; i < 900; i++) {
          c.fillStyle = `rgba(${r() < 0.5 ? '90,70,40' : '220,210,180'},${r() * 0.06})`;
          c.beginPath();
          c.arc(r() * 1024, r() * 700, r() * 50, 0, 7);
          c.fill();
        }
        c.lineWidth = 1.4;
        for (let q = 0; q < 12; q++) {
          c.strokeStyle = `rgba(52,72,84,${0.55 - q * 0.03})`;
          c.beginPath();
          for (let i = 0; i <= 90; i++) {
            const a = (i / 90) * Math.PI * 2,
              d = 60 + q * 34 + Math.sin(a * 3 + q * 0.2) * 22 + Math.sin(a * 5 + 1) * 13;
            c.lineTo(330 + Math.cos(a) * d * 1.3, 380 + Math.sin(a) * d * 0.8);
          }
          c.stroke();
        }
        c.strokeStyle = 'rgba(60,52,40,.35)';
        for (let i = 0; i < 12; i++) {
          c.strokeRect(20, 20, 984, 660);
          c.beginPath();
          c.moveTo(20 + i * 90, 20);
          c.lineTo(20 + i * 90, 680);
          c.moveTo(20, 20 + i * 64);
          c.lineTo(1004, 20 + i * 64);
          c.stroke();
        }
        c.strokeStyle = '#8b2418';
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(180, 610);
        c.lineTo(420, 470);
        c.lineTo(560, 300);
        c.lineTo(820, 210);
        c.stroke();
        for (const [x, y] of [
          [180, 610],
          [420, 470],
          [560, 300],
          [820, 210],
        ]) {
          c.beginPath();
          c.arc(x, y, 9, 0, 7);
          c.stroke();
        }
        c.fillStyle = 'rgba(40,40,40,.7)';
        c.font = '600 19px "Sofia Sans Condensed"';
        for (let i = 0; i < 60; i++) c.fillText(String(30 + Math.floor(r() * 170)), 40 + r() * 940, 50 + r() * 610);
      });
    k.box('paint', 1.5, 0.05, 0.92, '#3a2a1e', { at: [0.12, 0.9, 0.5] }, 0.015);
    k.box('metal', 1.54, 0.03, 0.96, '#7b6b46', { at: [0.12, 0.87, 0.5] }, 0.01);
    k.box('paint', 1.36, 0.84, 0.76, '#474a42', { at: [0.12, 0.43, 0.5] }, 0.03);
    for (let i = 0; i < 3; i++)
      for (const q of [-0.33, 0.33]) {
        k.box('paint', 0.6, 0.2, 0.02, '#525549', { at: [0.12 + q, 0.2 + i * 0.24, 0.11] }, 0.008);
        k.box('metal', 0.14, 0.02, 0.03, '#9a8c60', { at: [0.12 + q, 0.2 + i * 0.24, 0.09] }, 0.006);
      }
    // Dividers, ruler, pencils, mug, lamp weight
    k.rod('metal', [-0.12, 0.935, 0.4], [0.04, 0.945, 0.62], 0.005, '#c9b56e', 6);
    k.rod('metal', [-0.12, 0.935, 0.4], [0.12, 0.945, 0.52], 0.005, '#c9b56e', 6);
    k.box('metal', 0.52, 0.006, 0.04, '#c7a85a', { at: [0.42, 0.935, 0.52], turn: [0, 0.52, 0] }, 0.002);
    k.rod('paint', [0.5, 0.937, 0.24], [0.68, 0.937, 0.3], 0.005, '#8f2519', 6);
    k.add('paint', new THREE.CylinderGeometry(0.045, 0.04, 0.1, 20), '#c9c2b0', { at: [-0.5, 0.975, 0.28] });
    k.add('paint', new THREE.TorusGeometry(0.03, 0.008, 7, 16), '#c9c2b0', { at: [-0.55, 0.975, 0.28] });
    k.add('paint', new THREE.CircleGeometry(0.04, 18), '#1d110a', { at: [-0.5, 1.012, 0.28], turn: [-Math.PI / 2, 0, 0] });
    this.addKit(k);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.24, 0.8), new THREE.MeshLambertMaterial({ map }));
    m.rotation.set(-Math.PI / 2, 0, 0.03);
    m.position.set(0.14, 0.929, 0.5);
    m.receiveShadow = true;
    this.scene.add(m);
    // The hanging lamp
    const l = new Kit();
    l.rod('metal', [0, 0, 0], [0, -0.72, 0], 0.006, '#22201c', 6);
    const cone = new THREE.CylinderGeometry(0.035, 0.16, 0.13, 28, 1, true);
    l.add('metal', cone, '#3a4a40', { at: [0, -0.78, 0] });
    l.add('metal', new THREE.CylinderGeometry(0.03, 0.04, 0.06, 14), '#8c7a4c', { at: [0, -0.7, 0] });
    const lg = l.build(this.mats);
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.042, 14, 10),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.1, 1.1) }),
    );
    bulb.position.y = -0.8;
    this.hang.add(lg, bulb, this.lamp, this.lamp.target);
    this.lamp.position.y = -0.8;
    this.lamp.target.position.y = -3;
    this.lamp.castShadow = true;
    this.lamp.shadow.mapSize.set(1024, 1024);
    this.lamp.shadow.bias = -0.002;
    this.lamp.shadow.radius = 5;
    this.lamp.shadow.autoUpdate = false;
    this.lamp.shadow.camera.near = 0.1;
    this.hang.position.set(0.12, 3.05, 0.42);
    this.scene.add(this.hang);
  }
  /** One of the crew. Hands are given as [right, up, forward] from the hips or feet. */
  private person(at: V3, ry: number, pose: 'sit' | 'stand', hands: V3[], coat: string, cap: boolean, phones = false) {
    const k = new Kit(),
      hip = pose === 'sit' ? 0.1 : 0.88,
      lean = pose === 'sit' ? 0.1 : 0.03,
      sh = hip + 0.47,
      limb = (a: V3, b: V3, r0: number, r1: number, c: string, m = 'cloth') => {
        k.rod(m, a, b, r0, c, 12, r1);
        k.add(m, new THREE.SphereGeometry(r1 * 1.02, 12, 9), c, { at: b });
      },
      // Bend the middle joint outwards
      bend = (a: V3, b: V3, len: number, out: V3): V3 => {
        const m: V3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
          d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]),
          h = Math.sqrt(Math.max(0, len * len - (d * d) / 4)),
          l = Math.hypot(...out);
        return [m[0] + (out[0] / l) * h, m[1] + (out[1] / l) * h, m[2] + (out[2] / l) * h];
      },
      body = [
        [0, 0.155, 0.12],
        [0.12, 0.15, 0.115],
        [0.28, 0.175, 0.125],
        [0.42, 0.19, 0.12],
        [0.49, 0.15, 0.1],
        [0.545, 0.06, 0.06],
      ].map(([y, w, d]) =>
        Array.from({ length: 21 }, (_, j): V3 => {
          const a = (j / 20) * Math.PI * 2;
          return [Math.sin(a) * w, hip + y, Math.cos(a) * d + y * lean * 1.6];
        }),
      );
    const pos: number[] = [],
      idx: number[] = [];
    body.forEach((r) => r.forEach((p) => pos.push(...p)));
    for (let i = 0; i < body.length - 1; i++)
      for (let j = 0; j < 20; j++) {
        const a = i * 21 + j;
        idx.push(a, a + 1, a + 21, a + 1, a + 22, a + 21);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    k.add('cloth', g, coat);
    k.add('cloth', new THREE.TorusGeometry(0.156, 0.02, 7, 24), '#17130f', {
      at: [0, hip + 0.03, 0.003],
      turn: [Math.PI / 2, 0, 0],
      size: [1, 0.79, 1],
    });
    k.add('cloth', new THREE.TorusGeometry(0.068, 0.025, 8, 20), coat, {
      at: [0, sh + 0.075, 0.085 * lean * 10 * 0.9],
      turn: [Math.PI / 2, 0, 0],
    });
    for (const q of [-1, 1]) {
      const h = hands[q < 0 ? 0 : 1],
        s: V3 = [q * 0.19, sh - 0.04, 0.47 * lean * 1.6],
        e = bend(s, h, 0.29, [q * 0.8, -0.75, -0.25]);
      k.add('cloth', new THREE.SphereGeometry(0.069, 12, 10), coat, { at: s });
      limb(s, e, 0.06, 0.048, coat);
      limb(e, h, 0.048, 0.034, coat);
      k.add('skin', new THREE.SphereGeometry(0.043, 12, 10), '#a97f63', {
        at: [h[0], h[1], h[2] + 0.02],
        size: [0.8, 0.85, 1.25],
      });
      const hp: V3 = [q * 0.09, hip, 0],
        knee: V3 = pose === 'sit' ? [q * 0.14, hip + 0.02, 0.42] : [q * 0.1, 0.47, 0.03],
        foot: V3 = pose === 'sit' ? [q * 0.14, -0.42, 0.38] : [q * 0.12, 0.08, -0.02];
      limb(hp, knee, 0.088, 0.063, '#22221f');
      limb(knee, foot, 0.063, 0.045, '#22221f');
      k.box('cloth', 0.095, 0.08, 0.25, '#0e0d0c', { at: [foot[0], foot[1] - 0.04, foot[2] + 0.06] }, 0.025);
    }
    const hx = 0,
      hy = sh + 0.22,
      hz = 0.62 * lean * 1.6 + 0.012;
    k.rod('skin', [0, sh + 0.02, hz - 0.03], [0, hy - 0.05, hz - 0.01], 0.052, '#9f775c', 12);
    k.add('skin', new THREE.SphereGeometry(0.1, 20, 16), '#a97f63', { at: [hx, hy, hz], size: [0.83, 1.12, 0.97] });
    k.add('skin', new THREE.SphereGeometry(0.066, 14, 10), '#a97f63', {
      at: [hx, hy - 0.06, hz + 0.028],
      size: [0.92, 0.8, 0.95],
    });
    k.add('skin', new THREE.ConeGeometry(0.017, 0.045, 8), '#a97f63', { at: [hx, hy - 0.012, hz + 0.1], turn: [0.5, 0, 0] });
    for (const q of [-1, 1])
      k.add('skin', new THREE.SphereGeometry(0.022, 10, 8), '#9d7359', {
        at: [q * 0.086, hy - 0.005, hz - 0.01],
        size: [0.5, 1.2, 0.9],
      });
    k.add('cloth', new THREE.SphereGeometry(0.104, 20, 12, 0, Math.PI * 2, 0, 1.75), '#1e1611', {
      at: [hx, hy + 0.018, hz - 0.014],
      size: [0.87, 1.06, 1],
      turn: [-0.38, 0, 0],
    });
    if (cap) {
      k.add('cloth', new THREE.CylinderGeometry(0.122, 0.098, 0.045, 24), '#171c25', {
        at: [hx, hy + 0.108, hz],
        turn: [0.08, 0, 0],
      });
      k.add('cloth', new THREE.CylinderGeometry(0.098, 0.096, 0.04, 24), '#0e1116', {
        at: [hx, hy + 0.07, hz],
        turn: [0.08, 0, 0],
      });
      k.add('cloth', new THREE.CylinderGeometry(0.1, 0.105, 0.01, 20, 1, false, -1, 2), '#0a0b0d', {
        at: [hx, hy + 0.05, hz + 0.035],
        turn: [0.28, 0, 0],
        size: [0.95, 1, 1],
      });
    }
    if (phones) {
      k.add('metal', new THREE.TorusGeometry(0.112, 0.008, 7, 24, Math.PI), '#6d6a60', { at: [hx, hy + 0.02, hz - 0.01] });
      for (const q of [-1, 1])
        k.add('cloth', new THREE.CylinderGeometry(0.037, 0.037, 0.03, 16), '#121110', {
          at: [q * 0.1, hy, hz - 0.008],
          turn: [0, 0, Math.PI / 2],
        });
    }
    const o = k.build(this.mats, true),
      p = new THREE.Group();
    p.add(o);
    p.position.set(...at);
    // People are modelled facing +z; `ry` turns them from facing the bow
    p.rotation.order = 'YXZ';
    p.rotation.y = Math.PI + ry;
    this.scene.add(p);
    this.crew.push({ g: p, k: Math.random() * 6, y: at[1] });
  }
  update(w: World, dt: number, real: number, aspect: number, calm: boolean) {
    this.t += real;
    const t = this.t,
      y = w.you;
    for (const d of this.dials) {
      d.v += (clamp(d.read(w) / d.max, 0, 1.03) - d.v) * Math.min(1, real * 5);
      d.needle.rotation.z = Math.PI * 0.75 - d.v * Math.PI * 1.5 + Math.sin(t * 23 + d.max) * 0.004;
    }
    this.compass.rotation.z = y.h;
    if (dt > 0) {
      const turn = clamp((((y.h - this.lastH + Math.PI * 3) % (Math.PI * 2)) - Math.PI) / dt, -0.1, 0.1),
        rate = clamp((y.depth - this.lastD) / dt, -5, 5);
      this.roll += (turn * 0.9 * clamp(y.v / 8, 0, 1.4) - this.roll) * Math.min(1, dt * 0.8);
      this.pitch += (rate * 0.028 - this.pitch) * Math.min(1, dt * 0.7);
      for (const [i, h] of this.helm.entries()) h.rotation.z += dt * (i ? turn * 14 : rate * 0.7);
    }
    this.lastH = y.h;
    this.lastD = y.depth;
    // The lamp hangs true while the room tilts around it
    this.shake *= Math.exp(-real * 2);
    const push = -this.swing * 13 - this.swingV * 0.55 + this.roll * 13 + (calm ? 0 : Math.sin(t * 17) * this.shake * 34);
    this.swingV += push * real;
    this.swing = clamp(this.swing + this.swingV * real, -0.7, 0.7);
    this.hang.rotation.set(Math.sin(t * 0.7) * 0.012 + this.pitch, 0, this.swing);
    this.dark = Math.max(0, this.dark - real * 1.3);
    this.sift(real);
    const low = y.hull < 45 && Math.sin(t * 31) * Math.sin(t * 7.3) > 0.86 ? 0.45 : 1,
      flick = (this.dark > 0 ? (Math.sin(t * 47) > 0 ? 0.25 : 0.8) : 1) * low;
    for (const r of this.reds) {
      r.l.intensity = r.k * flick * (1 + this.dread * 0.5);
      r.m.emissiveIntensity = 3.4 * flick;
    }
    // Hunted, they put the white lamps out and only the red ones and the screen stay
    const quiet = 1 - this.dread * 0.72;
    for (const q of this.warms) q.l.intensity = q.k * flick * quiet;
    for (const [i, m] of this.beams.entries()) m.uniforms.uK.value = (i ? 0.13 * quiet : 0.2 * (1 - this.dread * 0.25)) * flick;
    this.lamp.intensity = 13 * flick * (1 - this.dread * 0.25);
    // Hunted, they hold their breath and look up. A near miss throws them about
    const hit = calm ? 0 : this.shake * this.shake * 0.1;
    for (const c of this.crew) {
      c.g.position.y = c.y + Math.sin(t * 1.25 + c.k) * 0.0035 * (1 - this.dread * 0.8);
      c.g.rotation.x = -0.09 * this.dread + Math.sin(t * 19 + c.k) * hit;
      c.g.rotation.z = Math.sin(t * 15 + c.k * 2) * hit;
    }
    const up = w.scope ? 0 : -0.98;
    this.scope.position.y += (up - this.scope.position.y) * Math.min(1, real * 3);
    this.tubes.forEach((m, i) => {
      const ok = w.left > 0 && w.tubes[i] <= w.t;
      m.emissive.set(ok ? '#48e0a8' : '#d03020');
      m.emissiveIntensity = ok ? 2 : 0.8;
    });
    this.drops.visible = y.hull < 75;
    const leak = (this.drops.material as THREE.ShaderMaterial).uniforms;
    leak.uT.value = t;
    leak.uJets.value = y.hull < 28 ? 3 : y.hull < 52 ? 2 : 1;
    if (this.n % 3 === 1) this.draw(w);
    // The lamp swings slowly, so its shadows can be redrawn every third picture
    if (this.n++ % 3 === 0) this.lamp.shadow.needsUpdate = true;
    const c = this.camera,
      s = calm ? 0 : this.shake * this.shake * 0.09,
      tall = aspect < 1.25;
    c.position.set(
      0.06 + Math.sin(t * 0.21) * 0.02 + Math.sin(t * 43) * s,
      (tall ? 1.72 : 1.66) + Math.sin(t * 0.33) * 0.01 + Math.sin(t * 51) * s,
      1.66,
    );
    c.lookAt(0.02, tall ? 1.34 : 1.33, -2.2);
    c.rotateZ(this.roll + Math.sin(t * 39) * s);
    c.rotateX(this.pitch * 0.5);
    c.aspect = aspect;
    c.fov = aspect > 1.9 ? 46 : aspect > 1.2 ? 54 : 62;
    c.updateProjectionMatrix();
  }
  /** Dust shaken from the pipes, drifting down through the lamplight. */
  private sift(real: number) {
    const n = 260;
    if (!this.dust) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 3).fill(-9), 3));
      this.dust = new THREE.Points(
        g,
        new THREE.PointsMaterial({ color: '#d8a987', size: 0.013, transparent: true, opacity: 0.6, depthWrite: false }),
      );
      this.dust.frustumCulled = false;
      this.fall = new Array(n).fill(0);
      this.scene.add(this.dust);
    }
    const p = this.dust.geometry.attributes.position as THREE.BufferAttribute;
    let live = false;
    for (let i = 0; i < n; i++) {
      if (!this.fall[i]) continue;
      live = true;
      const y = p.getY(i) - this.fall[i] * real;
      p.setXYZ(i, p.getX(i) + Math.sin(this.t * 1.7 + i) * 0.05 * real, y, p.getZ(i));
      if (y < 0) this.fall[i] = 0;
    }
    this.dust.visible = live;
    p.needsUpdate = live;
  }
  jolt(k: number) {
    if (k > 0.4 && this.dust) {
      const p = this.dust.geometry.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < this.fall.length * k; i++) {
        this.fall[i] = 0.25 + Math.random() * 0.75;
        p.setXYZ(i, (Math.random() - 0.5) * 2.4, 1.9 + Math.random() * 0.9, 0.9 - Math.random() * 3.6);
      }
    }
    this.shake = Math.max(this.shake, k);
    if (k > 0.45) this.dark = Math.max(this.dark, k * 1.2);
  }
  /** The round screen: every sound as a glow at its direction. */
  private draw(w: World) {
    const c = this.sc;
    c.fillStyle = 'rgba(2,14,14,.34)';
    c.fillRect(0, 0, 192, 192);
    c.save();
    c.translate(96, 96);
    c.strokeStyle = 'rgba(70,210,190,.12)';
    c.lineWidth = 1;
    for (const r of [28, 56, 84]) {
      c.beginPath();
      c.arc(0, 0, r, 0, 7);
      c.stroke();
    }
    const a = this.t * 1.1;
    c.strokeStyle = 'rgba(110,255,226,.55)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(Math.sin(a) * 88, -Math.cos(a) * 88);
    c.stroke();
    for (const q of w.contacts.values()) {
      if (w.t - q.last > 4) continue;
      const r = q.b - w.you.h;
      c.fillStyle = `rgba(150,255,230,${clamp(0.12 + q.q * 0.02, 0.1, 0.5)})`;
      c.beginPath();
      c.arc(Math.sin(r) * 70, -Math.cos(r) * 70, 5 + clamp(q.q * 0.2, 0, 6), 0, 7);
      c.fill();
    }
    c.restore();
    this.screen.needsUpdate = true;
  }
}
