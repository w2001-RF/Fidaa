import * as THREE from 'three';
import { gearMaterial } from '../assets/Arms';
import { Bench } from '../assets/Bench';

const MAX = 40;
/** a spent bolt left lying about is gone after ten minutes */
const LIFETIME = 600;
const Y = new THREE.Vector3(0, 1, 0);
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

type Drop = { pos: THREE.Vector3; q: THREE.Quaternion; age: number; live: boolean };

/**
 * Crossbow bolts after they are shot: stuck in the ground, a wall or a beam,
 * or lying by the game or the man they hit. Walk over one to pick it back up.
 * All of them are one instanced mesh, so a quiver's worth costs one draw call.
 */
export class BoltDrops {
  readonly mesh: THREE.InstancedMesh;
  private readonly drops: Drop[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly one = new THREE.Vector3(1, 1, 1);

  /** `arrow`: the bow's longer, slimmer reed arrows with dark feathers instead of the crossbow's bolts */
  constructor(readonly kind: 'bolt' | 'arrow' = 'bolt') {
    const arrow = kind === 'arrow';
    // the shaft's middle at the origin, the head up: far enough off that the light body will do
    const geo = dropGeometry(arrow ? 0.74 : 0.36, arrow);
    this.mesh = new THREE.InstancedMesh(geo, gearMaterial(), MAX);
    this.mesh.name = `${kind}-drops`;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    for (let i = 0; i < MAX; i += 1) this.mesh.setMatrixAt(i, HIDDEN);
  }

  /**
   * Leave a bolt at `at`, flying along `dir`, its head driven a little way in.
   * The oldest one makes room when the quiver's worth is used up.
   */
  drop(at: THREE.Vector3, dir: THREE.Vector3): void {
    let slot = this.drops.findIndex((d) => !d.live);
    if (slot < 0 && this.drops.length < MAX) {
      this.drops.push({ pos: new THREE.Vector3(), q: new THREE.Quaternion(), age: 0, live: false });
      slot = this.drops.length - 1;
    }
    if (slot < 0) slot = this.drops.reduce((best, d, i) => (d.age > this.drops[best].age ? i : best), 0);
    const d = this.drops[slot];
    d.pos.copy(at).addScaledVector(dir, -0.12);
    d.q.setFromUnitVectors(Y, dir);
    d.age = 0;
    d.live = true;
    this.mesh.setMatrixAt(slot, this.m.compose(d.pos, d.q, this.one));
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Age the bolts and gather the ones the player walks over; returns how many were picked up. */
  update(dt: number, player: THREE.Vector3): number {
    let got = 0;
    this.drops.forEach((d, i) => {
      if (!d.live) return;
      d.age += dt;
      const reach = Math.hypot(d.pos.x - player.x, d.pos.z - player.z) < 1.3 && Math.abs(d.pos.y - player.y - 0.5) < 2;
      if (reach) got += 1;
      if (reach || d.age > LIFETIME) {
        d.live = false;
        this.mesh.setMatrixAt(i, HIDDEN);
        this.mesh.instanceMatrix.needsUpdate = true;
      }
    });
    return got;
  }

  get count(): number {
    return this.drops.filter((d) => d.live).length;
  }

  /** Where the bolts lie (tests, the map). */
  positions(): { x: number; y: number; z: number }[] {
    return this.drops.filter((d) => d.live).map((d) => ({ x: d.pos.x, y: d.pos.y, z: d.pos.z }));
  }
}

function dropGeometry(len: number, arrow: boolean): THREE.BufferGeometry {
  const b = new Bench(true);
  b.rod('y', arrow ? 0.005 : 0.0075, len, [0, 0, 0], 'wood', arrow ? '#c8a46e' : '#a9834f', 6);
  b.add(new THREE.ConeGeometry(arrow ? 0.011 : 0.014, 0.06, 4), 'metal', '#8f9296', [0, len / 2 + 0.03, 0], [0, 0, 0], [1, 1, arrow ? 0.35 : 1]);
  b.rod('y', arrow ? 0.0065 : 0.009, 0.02, [0, len / 2 - 0.01, 0], 'wool', '#d9caa4', 6);
  for (let k = 0; k < 3; k += 1) {
    const a = k * 2.094;
    const s = new THREE.Shape([new THREE.Vector2(0.004, 0), new THREE.Vector2(0.022, 0.014), new THREE.Vector2(0.018, 0.07), new THREE.Vector2(0.004, 0.09)]);
    b.add(new THREE.ExtrudeGeometry(s, { depth: 0.001, bevelEnabled: false }), 'hair', k ? (arrow ? '#3b3530' : '#b3402c') : '#e8e0d0', [0, -len / 2 + 0.01, 0], [0, a, 0]);
  }
  return b.build();
}
