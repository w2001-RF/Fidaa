import * as THREE from 'three';
import { gearMaterial } from '../assets/Arms';
import { campGeometry, flameMaterial } from '../assets/CampGear';
import { L } from '../i18n';
import type { CampKind } from '../game/Items';
import type { Emitter } from '../systems/Vfx';
import type { Interactable } from '../game/types';
import type { Collider, CollisionWorld } from './Collision';
import { LIMIT, RING_OUT } from './Lands';
import { LAKE, PLAY_RADIUS } from './layout';
import type { Terrain } from './Terrain';

export type CampPiece = { kind: CampKind; x: number; z: number; yaw: number; root: THREE.Object3D; it: Interactable; collider: Collider };

/** Footprint radius of each piece, for placement. */
const SIZE: Record<CampKind, number> = { bench: 1.2, oven: 1, fire: 0.8, tent: 2.2 };

/**
 * The fidāʾī's own camps: a plank workbench, a clay tannour oven, a ring-of-
 * stones campfire and a black goat-hair khaima. Each piece is one merged mesh
 * (a single draw call), a collider, and an interactable that the game handles
 * like its fixed counterparts (bench, cooking, rest).
 */
export class Camp {
  readonly group = new THREE.Group();
  readonly pieces: CampPiece[] = [];
  static readonly MAX = 16;
  private readonly glowMat = new THREE.MeshBasicMaterial({ color: '#ffb35c', transparent: true, opacity: 0.9, toneMapped: false });
  private readonly flame = { geometry: new THREE.PlaneGeometry(0.95, 1.15).translate(0, 0.575, 0), material: flameMaterial() };
  /** lit fires, which smoke and throw sparks */
  readonly fires: Emitter[] = [];

  constructor(
    private readonly terrain: Terrain,
    private readonly collision: CollisionWorld,
  ) {
    this.group.name = 'camp';
  }

  /** Room to set a piece down here: flat enough, dry, nothing in the way. */
  canPlace(kind: CampKind, x: number, z: number): boolean {
    if (this.pieces.length >= Camp.MAX) return false;
    // the valley or the open lands, not up in the mountain ring nor past the edge
    const r = Math.hypot(x, z);
    if ((r > PLAY_RADIUS - 6 && r < RING_OUT) || Math.max(Math.abs(x), Math.abs(z)) > LIMIT - 30) return false;
    if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.water + 1) return false;
    if (this.terrain.getSlope(x, z) > 0.45) return false;
    return !this.collision.blockedAt(x, z, SIZE[kind], this.terrain.getHeight(x, z));
  }

  place(kind: CampKind, x: number, z: number, yaw: number): CampPiece {
    const g = this.terrain.getHeight(x, z);
    const root = new THREE.Group();
    root.position.set(x, g, z);
    root.rotation.y = yaw;
    root.name = `camp-${kind}`;
    const mesh = new THREE.Mesh(campGeometry(kind), gearMaterial());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    if (kind === 'fire') {
      const flame = new THREE.Mesh(this.flame.geometry, this.flame.material);
      flame.position.y = 0.06;
      root.add(flame);
      this.fires.push({ pos: new THREE.Vector3(x, g + 0.7, z), embers: true, rate: 1 });
    }
    if (kind === 'oven') {
      const ember = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 6), this.glowMat);
      ember.scale.set(1, 0.3, 0.9);
      ember.position.set(0, 0.12, 0.3);
      root.add(ember);
    }
    this.group.add(root);
    const n = this.pieces.length;
    const collider =
      kind === 'tent'
        ? this.collision.addBox(x, z, 1.5, 1.8, yaw, g - 1, g + 2.1, true, 'tent')
        : kind === 'bench'
          ? this.collision.addBox(x, z, 1, 0.42, yaw, g - 1, g + 0.95, false, 'bench')
          : this.collision.addCircle(x, z, kind === 'oven' ? 0.8 : 0.55, g - 1, g + (kind === 'oven' ? 1.4 : 0.5), false, kind);
    // interact from the front (the tent's door, the oven's mouth)
    const front = kind === 'tent' ? 2.3 : kind === 'bench' ? 0.9 : 1.1;
    const at = new THREE.Vector3(x + Math.sin(yaw) * front, g, z + Math.cos(yaw) * front);
    const it: Interactable =
      kind === 'bench'
        ? { id: `camp-bench-${n}`, kind: 'bench', pos: at, radius: 2, prompt: L('Use your camp workbench', 'خدم فالبنكة ديالك'), hold: 0, enabled: true }
        : kind === 'tent'
          ? { id: `camp-tent-${n}`, kind: 'rest', pos: at, radius: 2, prompt: L('Sleep in the khaima', 'نعس فالخيمة'), hold: 1.2, enabled: true }
          : {
              id: `camp-${kind}-${n}`,
              kind: 'cook',
              pos: at,
              radius: 2,
              prompt: kind === 'oven' ? L('Cook at the oven', 'طيّب فالفرّان') : L('Cook over the fire', 'طيّب على العافية'),
              hold: 0,
              enabled: true,
              ref: kind,
            };
    const piece: CampPiece = { kind, x, z, yaw, root, it, collider };
    this.pieces.push(piece);
    return piece;
  }

  /** A cooking station of this kind within reach (an oven also does what a fire does). */
  near(kind: CampKind, x: number, z: number, reach = 4): boolean {
    return this.pieces.some((p) => (p.kind === kind || (kind === 'fire' && p.kind === 'oven')) && Math.hypot(p.x - x, p.z - z) < reach);
  }

  update(elapsed: number): void {
    this.flame.material.uniforms.uTime.value = elapsed;
  }
}
