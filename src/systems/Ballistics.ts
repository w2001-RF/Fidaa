import * as THREE from 'three';
import type { WeaponId } from '../game/Items';

/** Muzzle speed (m/s), air drag (1/m) and the distance the sights are set for. */
const LOADS: Partial<Record<WeaponId, { speed: number; drag: number; zero: number }>> = {
  bow: { speed: 58, drag: 0.0022, zero: 22 },
  crossbow: { speed: 78, drag: 0.0026, zero: 30 },
  sling: { speed: 40, drag: 0.004, zero: 14 },
};
const G = 9.81;
const STEP = 1 / 120;
const MAX_FLIGHT = 7;
const DOTS = 26;
const UP = new THREE.Vector3(0, 1, 0);

export type Shot = {
  weapon: WeaponId;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  /** metres flown */
  flown: number;
  age: number;
  mesh: THREE.Object3D;
  /** from the line of flight (through the sights) to where it left the weapon; dies out as it flies */
  offset: THREE.Vector3;
};

/** Tests one leg of a flight; returns true when the shot is spent there. */
export type LegTest = (shot: Shot, from: THREE.Vector3, to: THREE.Vector3) => boolean;

/**
 * Arrows, bolts and sling stones fly: they drop, slow down in the air and take
 * time to arrive, so far targets need holdover and moving ones a lead. While
 * aiming, a dotted arc shows the start of the flight. (Bullets are fast enough
 * over these ranges to stay instant.)
 */
export class Ballistics {
  readonly group = new THREE.Group();
  readonly shots: Shot[] = [];
  private readonly arc: THREE.Points;
  private readonly stone = new THREE.Mesh(new THREE.IcosahedronGeometry(0.03, 0), new THREE.MeshStandardMaterial({ color: '#8d8478', roughness: 0.9 }));
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly v = new THREE.Vector3();

  constructor(private readonly models: Partial<Record<WeaponId, THREE.InstancedMesh>>) {
    this.group.name = 'ballistics';
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(DOTS * 3), 3));
    this.arc = new THREE.Points(g, new THREE.PointsMaterial({ color: '#fff2cf', size: 3, sizeAttenuation: false, transparent: true, opacity: 0.55, depthWrite: false, fog: false }));
    this.arc.name = 'trajectory';
    this.arc.frustumCulled = false;
    this.arc.visible = false;
    this.group.add(this.arc);
  }

  static flies(w: WeaponId): boolean {
    return LOADS[w] !== undefined;
  }

  /** Launch velocity along `dir`, raised so the shot meets the sights at the zero distance. */
  private launch(w: WeaponId, dir: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const l = LOADS[w];
    if (!l) return out.copy(dir);
    const flat = Math.hypot(dir.x, dir.z);
    const rise = (0.5 * G * l.zero * flat) / (l.speed * l.speed);
    return out.copy(dir).addScaledVector(UP, rise).normalize().multiplyScalar(l.speed);
  }

  fire(w: WeaponId, origin: THREE.Vector3, dir: THREE.Vector3, muzzle: THREE.Vector3): void {
    const model = this.models[w];
    const mesh = model ? new THREE.Mesh(model.geometry, model.material) : this.stone.clone();
    mesh.frustumCulled = false;
    const shot: Shot = { weapon: w, pos: origin.clone(), vel: this.launch(w, dir, new THREE.Vector3()), flown: 0, age: 0, mesh, offset: muzzle.clone().sub(origin) };
    this.shots.push(shot);
    this.group.add(mesh);
    this.draw(shot);
  }

  private step(w: WeaponId, pos: THREE.Vector3, vel: THREE.Vector3, dt: number): void {
    vel.addScaledVector(vel, -Math.min(0.5, (LOADS[w]?.drag ?? 0) * vel.length() * dt));
    vel.y -= G * dt;
    pos.addScaledVector(vel, dt);
  }

  update(dt: number, hit: LegTest): void {
    for (let i = this.shots.length - 1; i >= 0; i -= 1) {
      const s = this.shots[i];
      let left = dt;
      let spent = false;
      while (left > 1e-6 && !spent) {
        // four flight steps to a leg: under 3 m, short enough to be straight
        this.a.copy(s.pos);
        for (let k = 0; k < 4 && left > 1e-6; k += 1) {
          const h = Math.min(STEP, left);
          this.step(s.weapon, s.pos, s.vel, h);
          left -= h;
          s.age += h;
        }
        spent = hit(s, this.a, s.pos) || s.age > MAX_FLIGHT;
        s.flown += this.a.distanceTo(s.pos);
      }
      if (spent) {
        this.group.remove(s.mesh);
        this.shots.splice(i, 1);
      } else this.draw(s);
    }
  }

  private draw(s: Shot): void {
    s.mesh.position.copy(s.pos).addScaledVector(s.offset, Math.max(0, 1 - s.flown / 14));
    s.mesh.quaternion.setFromUnitVectors(UP, this.v.copy(s.vel).normalize());
  }

  /** The dotted arc from `muzzle` for a shot along `dir`; null hides it. `solid` returns 0..1 along a leg, or -1. */
  preview(w: WeaponId | null, origin: THREE.Vector3, dir: THREE.Vector3, muzzle: THREE.Vector3, solid: (from: THREE.Vector3, to: THREE.Vector3) => number): void {
    this.arc.visible = w !== null && Ballistics.flies(w);
    if (!w || !this.arc.visible) return;
    const at = this.arc.geometry.getAttribute('position') as THREE.BufferAttribute;
    const off = this.v.copy(muzzle).sub(origin);
    const vel = this.launch(w, dir, new THREE.Vector3());
    this.b.copy(origin);
    let n = 0;
    let flown = 0;
    while (n < DOTS) {
      this.a.copy(this.b);
      for (let k = 0; k < 4; k += 1) this.step(w, this.b, vel, STEP);
      const t = solid(this.a, this.b);
      if (t >= 0) this.b.lerpVectors(this.a, this.b, t);
      flown += this.a.distanceTo(this.b);
      const k = Math.max(0, 1 - flown / 14);
      at.setXYZ(n, this.b.x + off.x * k, this.b.y + off.y * k, this.b.z + off.z * k);
      n += 1;
      if (t >= 0) break;
    }
    this.arc.geometry.setDrawRange(0, n);
    at.needsUpdate = true;
  }
}
