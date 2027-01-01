import * as THREE from 'three';
import { createSeededRandom } from '../utils/random';
import type { Surface } from '../world/Surfaces';
import { Particles, type ParticleKind } from './Particles';

// Cosmetic randomness stays seeded so paused screenshots and bot runs are reproducible.
const rand = createSeededRandom(4242);

type Tracer = { line: THREE.Mesh; life: number; active: boolean };

/** What flies out of each surface when something strikes it: the cloud, the bits, and sparks. */
const SPRAY: Record<Surface, { cloud: ParticleKind | null; bits: ParticleKind | null; size: number; sparks: number }> = {
  plaster: { cloud: 'plaster', bits: 'shard', size: 0.014, sparks: 0 },
  stone: { cloud: 'powder', bits: 'chip', size: 0.012, sparks: 0.5 },
  wood: { cloud: null, bits: 'splinter', size: 0.026, sparks: 0 },
  metal: { cloud: null, bits: null, size: 0.01, sparks: 1.6 },
  cloth: { cloud: 'dust', bits: 'thread', size: 0.014, sparks: 0 },
  clay: { cloud: 'plaster', bits: 'shard', size: 0.018, sparks: 0 },
  straw: { cloud: 'dust', bits: 'thread', size: 0.03, sparks: 0 },
  leaf: { cloud: null, bits: 'leaf', size: 0.03, sparks: 0 },
  sand: { cloud: 'dust', bits: 'dust', size: 0.014, sparks: 0 },
  earth: { cloud: 'dust', bits: 'dust', size: 0.02, sparks: 0 },
  grass: { cloud: 'dust', bits: 'leaf', size: 0.012, sparks: 0 },
  water: { cloud: null, bits: 'drop', size: 0.02, sparks: 0 },
};

/** A fire or chimney that keeps giving off smoke. */
export type Emitter = { pos: THREE.Vector3; embers: boolean; rate: number };

/** Burning powder at the muzzle: a white core and uneven tongues of flame fading to nothing. */
function flame(): THREE.DataTexture {
  const n = 64;
  const px = new Uint8Array(n * n * 4).fill(255);
  for (let i = 0; i < n * n; i += 1) {
    const x = ((i % n) + 0.5) / (n / 2) - 1;
    const y = (Math.floor(i / n) + 0.5) / (n / 2) - 1;
    const a = Math.atan2(y, x);
    const reach = 0.45 + 0.3 * Math.abs(Math.cos(a * 2.5 + 0.4)) ** 3 + 0.2 * Math.abs(Math.cos(a * 3.5 + 1.7)) ** 5;
    px[i * 4 + 3] = 255 * Math.max(0, 1 - Math.hypot(x, y) / reach) ** 1.6;
  }
  const t = new THREE.DataTexture(px, n, n);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/**
 * Event-driven VFX: muzzle flash + light, tracers, dust & blood puffs, sparks
 * for sabotage, pickup glints, fires, objective beacon. The particles
 * themselves fly on the GPU (see Particles).
 */
export class Vfx {
  readonly group = new THREE.Group();
  readonly particles = new Particles();
  private readonly tracers: Tracer[] = [];
  private readonly flashLight = new THREE.PointLight('#ffb35a', 0, 14, 2);
  private flashT = 0;
  private flashSize = 1;
  private readonly tmp = new THREE.Vector3();
  private readonly jitter = new THREE.Vector3();
  private readonly flashSprite: THREE.Sprite;
  readonly beacon: THREE.Group;
  private readonly beaconMat: THREE.MeshBasicMaterial;

  constructor() {
    this.group.name = 'vfx';
    this.group.add(this.particles.mesh, this.particles.motes);
    const tracerGeo = new THREE.CylinderGeometry(0.012, 0.012, 1, 4, 1, true);
    tracerGeo.translate(0, 0.5, 0);
    tracerGeo.rotateX(Math.PI / 2);
    const tracerMat = new THREE.MeshBasicMaterial({ color: '#ffe2a0', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 16; i += 1) {
      const line = new THREE.Mesh(tracerGeo, tracerMat.clone());
      line.visible = false;
      line.frustumCulled = false;
      this.group.add(line);
      this.tracers.push({ line, life: 0, active: false });
    }
    this.flashSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: flame(), color: '#ffd090', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.group.add(this.flashLight, this.flashSprite);

    // Objective beacon: tall soft column + ring on the ground
    this.beacon = new THREE.Group();
    this.beaconMat = new THREE.MeshBasicMaterial({ color: '#f2c14e', transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.45, 60, 12, 1, true), this.beaconMat);
    col.position.y = 30;
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.4, 1.75, 40), this.beaconMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.08;
    this.beacon.add(col, ring);
    this.beacon.visible = false;
    this.group.add(this.beacon);
  }

  /** `flash`: size of the flame (0: none); `smoke`: puffs of smoke, a musket's black powder giving the most. */
  muzzle(at: THREE.Vector3, dir: THREE.Vector3, flash = 1, smoke = 6): void {
    this.flashT = 0.045 + 0.02 * flash;
    this.flashSize = flash;
    this.flashLight.position.copy(at);
    this.flashSprite.position.copy(at);
    const big = Math.sqrt(smoke / 6);
    for (let i = 0; i < smoke * 1.5; i += 1) {
      const v = 1 + rand() * 4 * big;
      this.particles.spawn('smoke', at, dir.x * v + (rand() - 0.5) * 0.6, dir.y * v + 0.2 + rand() * 0.4, dir.z * v + (rand() - 0.5) * 0.6, (0.9 + rand() * 0.9) * (0.6 + big * 0.5), (0.07 + rand() * 0.06) * (0.75 + 0.25 * big), 5, -0.4);
    }
    for (let i = 0; i < 7 * flash; i += 1) {
      const v = 6 + rand() * 9;
      this.particles.spawn('spark', at, dir.x * v + (rand() - 0.5) * 3, dir.y * v + (rand() - 0.5) * 3, dir.z * v + (rand() - 0.5) * 3, 0.08 + rand() * 0.16, 0.012, 0, 6);
    }
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3): void {
    const t = this.tracers.find((x) => !x.active) ?? this.tracers[0];
    t.active = true;
    t.life = 0.09;
    t.line.visible = true;
    t.line.position.copy(from);
    t.line.lookAt(to);
    t.line.scale.set(1, 1, from.distanceTo(to));
    (t.line.material as THREE.MeshBasicMaterial).opacity = 0.85;
  }

  /**
   * Something hard strikes a surface: its own dust and bits come back out along
   * the normal. `strength` 1 is a rifle bullet.
   */
  strike(surface: Surface, at: THREE.Vector3, normal: THREE.Vector3, strength: number): void {
    const s = SPRAY[surface];
    const p = this.particles;
    const k = Math.sqrt(Math.min(1.5, Math.max(0.1, strength)));
    const dir = this.tmp;
    const out = (speed: number, wide: number) => dir.set((rand() - 0.5) * wide, (rand() - 0.5) * wide, (rand() - 0.5) * wide).add(normal).multiplyScalar(speed);
    if (s.cloud) for (let i = 0; i < 9 * k; i += 1) {
      out(0.4 + rand() * 2.2 * k, 0.9);
      p.spawn(s.cloud, at, dir.x, dir.y + 0.2, dir.z, 0.6 + rand() * 0.9, (0.05 + rand() * 0.07) * k, 4, 0.25);
    }
    if (s.bits) for (let i = 0; i < 13 * k; i += 1) {
      const light = s.bits === 'leaf' || s.bits === 'thread';
      out((light ? 1 : 1.6) + rand() * (light ? 1.5 : 4.5) * k, 1.5);
      p.spawn(s.bits, at, dir.x, dir.y + (surface === 'water' ? 3 * rand() : 0.8), dir.z, (light ? 1 : 0.45) + rand() * 0.6, s.size * (0.5 + rand()), 0, light ? 2.5 : 11);
    }
    for (let i = 0; i < 9 * s.sparks * k; i += 1) {
      out(3 + rand() * 8, 1.1);
      p.spawn('spark', at, dir.x, dir.y, dir.z, 0.12 + rand() * 0.3, 0.008 + rand() * 0.008, -0.4, 9);
    }
  }

  /** `count` is the strength of the blow; the cloud is made of a few times as many particles. */
  impact(at: THREE.Vector3, kind: 'dust' | 'blood' | 'spark', count = 6): void {
    const p = this.particles;
    for (let i = 0; i < count * 3; i += 1) {
      const a = rand() * Math.PI * 2;
      const out = Math.sqrt(rand());
      const vx = Math.cos(a) * out;
      const vz = Math.sin(a) * out;
      if (kind === 'spark') p.spawn('spark', at, vx * 4.5, 0.8 + rand() * 5, vz * 4.5, 0.3 + rand() * 0.6, 0.016 + rand() * 0.012, -0.4, 11);
      else if (kind === 'blood') p.spawn('blood', at, vx * 1.6, rand() * 2.2, vz * 1.6, 0.25 + rand() * 0.35, 0.014 + rand() * 0.022, 0, 11);
      else if (i % 3 === 0) p.spawn('dust', at, vx * 1.1, 0.3 + rand() * 1.1, vz * 1.1, 0.8 + rand() * 0.9, 0.14 + rand() * 0.14, 2.4, 0.3);
      // grit thrown up with the dust
      else p.spawn('dust', at, vx * 2.6, 1 + rand() * 3, vz * 2.6, 0.35 + rand() * 0.4, 0.018 + rand() * 0.02, 0.3, 10);
    }
  }

  footDust(at: THREE.Vector3, strength: number): void {
    for (let i = 0; i < Math.ceil(strength * 5); i += 1) {
      this.particles.spawn('dust', at, (rand() - 0.5) * 0.9, 0.15 + rand() * 0.4, (rand() - 0.5) * 0.9, 0.6 + rand() * 0.5, (0.07 + rand() * 0.08) * (0.5 + strength), 2.6, -0.1);
    }
  }

  /** Breath on a cold night, along (dx, dz). */
  breath(at: THREE.Vector3, dx: number, dz: number): void {
    for (let i = 0; i < 3; i += 1) this.particles.spawn('smoke', at, dx * (0.35 + rand() * 0.2), 0.05, dz * (0.35 + rand() * 0.2), 0.9 + rand() * 0.5, 0.022 + rand() * 0.012, 5, -0.12);
  }

  glint(at: THREE.Vector3): void {
    for (let i = 0; i < 18; i += 1) {
      const a = (i / 18) * Math.PI * 2;
      this.particles.spawn('glint', at, Math.cos(a) * 1.6, 1.4 + rand(), Math.sin(a) * 1.6, 0.4 + rand() * 0.4, 0.022, -0.3, 2);
    }
  }

  /** Smoke (and embers) from the fires and chimneys near `from`. */
  smoulder(dt: number, emitters: Iterable<Emitter>, from: THREE.Vector3): void {
    for (const e of emitters) {
      if (e.pos.distanceToSquared(from) > 90 * 90) continue;
      const at = this.tmp;
      if (rand() < dt * 9 * e.rate) {
        at.copy(e.pos).add(this.jitter.set((rand() - 0.5) * 0.25, 0, (rand() - 0.5) * 0.25));
        this.particles.spawn('smoke', at, 0.15 + rand() * 0.2, 0.9 + rand() * 0.6, rand() * 0.2, 3 + rand() * 2.5, 0.14 + rand() * 0.1, 6, -0.9);
      }
      if (e.embers && rand() < dt * 7) {
        at.copy(e.pos).add(this.jitter.set((rand() - 0.5) * 0.4, 0, (rand() - 0.5) * 0.4));
        this.particles.spawn('ember', at, (rand() - 0.5) * 0.7, 1 + rand() * 1.5, (rand() - 0.5) * 0.7, 0.8 + rand() * 1.6, 0.012, 0, -1.2);
      }
    }
  }

  setBeacon(pos: THREE.Vector3 | null): void {
    if (!pos) {
      this.beacon.visible = false;
      return;
    }
    this.beacon.visible = true;
    this.beacon.position.copy(pos);
  }

  update(dt: number, elapsed: number, night: number, still = false): void {
    this.particles.update(dt, 1 - night * 0.85, still);
    this.flashT = Math.max(0, this.flashT - dt);
    this.flashLight.intensity = this.flashT > 0 ? 40 * this.flashSize : 0;
    this.flashSprite.visible = this.flashT > 0;
    this.flashSprite.scale.setScalar((0.75 + rand() * 0.45) * this.flashSize);
    for (const t of this.tracers) {
      if (!t.active) continue;
      t.life -= dt;
      (t.line.material as THREE.MeshBasicMaterial).opacity = Math.max(0, t.life / 0.09) * 0.85;
      if (t.life <= 0) {
        t.active = false;
        t.line.visible = false;
      }
    }
    if (this.beacon.visible) {
      this.beaconMat.opacity = 0.09 + Math.sin(elapsed * 3) * 0.03 + night * 0.1;
      this.beacon.children[1].scale.setScalar(1 + (elapsed % 1.5) * 0.25);
    }
  }
}
