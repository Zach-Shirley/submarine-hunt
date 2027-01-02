// One renderer, three places. Picture sharpness follows the frame rate.
import * as THREE from 'three';
import type { World } from '../sim/world.ts';
import { Deep } from './deep.ts';
import { hullMaterials } from './hulls.ts';
import { cloudTexture } from './kit.ts';
import { Room } from './room.ts';
import { Surface } from './surface.ts';

export type View = 'room' | 'outside' | 'scope';
const STEPS = [1.75, 1.4, 1.15, 1, 0.82, 0.66];
export class Stage {
  r: THREE.WebGLRenderer;
  room: Room;
  deep: Deep;
  surface: Surface;
  lost = false;
  private mats: Record<string, THREE.Material>;
  private w = 1;
  private h = 1;
  private step = 1;
  private slow = 0;
  private quick = 0;
  constructor(canvas: HTMLCanvasElement) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.r.shadowMap.enabled = true;
    this.r.shadowMap.type = THREE.PCFShadowMap;
    this.r.toneMapping = THREE.ACESFilmicToneMapping;
    const t = cloudTexture(),
      m = (this.mats = hullMaterials(t));
    this.room = new Room(t, this.r);
    this.deep = new Deep(t, m);
    this.surface = new Surface(t, m);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.lost = true;
    });
    canvas.addEventListener('webglcontextrestored', () => (this.lost = false));
  }
  setWorld(w: World) {
    this.deep.setWorld(w);
    this.surface.setWorld(w);
  }
  size(w: number, h: number) {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    this.r.setPixelRatio(Math.min(devicePixelRatio || 1, STEPS[this.step]));
    this.r.setSize(this.w, this.h, false);
  }
  /** Lowers the sharpness when frames are late, and raises it again when there is room. */
  pace(ms: number) {
    this.slow = ms > 21.5 ? this.slow + 1 : Math.max(0, this.slow - 0.5);
    this.quick = ms < 17.6 ? this.quick + 1 : 0;
    if (this.slow > 24 && this.step < STEPS.length - 1) this.step++;
    else if (this.quick > 900 && this.step > 0) this.step--;
    else return;
    this.slow = this.quick = 0;
    this.size(this.w, this.h);
  }
  draw(view: View, w: World, dt: number, real: number, calm: boolean) {
    if (this.lost) return;
    const a = this.w / this.h,
      r = this.r;
    if (view === 'room') {
      this.room.update(w, dt, real, a, calm);
      r.toneMapping = THREE.ACESFilmicToneMapping;
      r.toneMappingExposure = 1.2;
      r.render(this.room.scene, this.room.camera);
    } else if (view === 'outside') {
      this.deep.update(dt, real, a, calm);
      r.toneMapping = THREE.ACESFilmicToneMapping;
      r.toneMappingExposure = 1.35 + 0.85 * Math.min(1, Math.max(0, (w.you.depth - 15) / 50));
      r.render(this.deep.scene, this.deep.camera);
    } else {
      this.surface.dry(this.mats);
      this.surface.update(w, dt, real, a);
      r.toneMapping = THREE.NoToneMapping;
      r.render(this.surface.scene, this.surface.camera);
    }
  }
}
