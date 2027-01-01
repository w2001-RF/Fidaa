// A bare studio for reviewing characters and animals up close (scripts/creature-shots.mjs).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { campGeometry, flameMaterial } from '../src/assets/CampGear';
import { arm, gearMaterial, type ArmKind } from '../src/assets/Arms';
import { CharacterRig, type Outfit, type PoseInput } from '../src/entities/CharacterRig';
import { beastGeometry, hoofPlaces, newPose, poseBeast, strideOf, type BeastKind } from '../src/entities/Beast';
import { Rider } from '../src/entities/Rider';
import type { WeaponId } from '../src/game/Items';
import { Machine, PART, type MachineKind, type Part } from '../src/entities/Machines';
import { Rides } from '../src/entities/Rides';
import { SPECIES, Wildlife, type Species } from '../src/entities/Wildlife';
import { CollisionWorld } from '../src/world/Collision';
import type { Terrain } from '../src/world/Terrain';

const W = 1600;
const H = 800;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.style.margin = '0';
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#8d9aa6');
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment()).texture;
scene.environmentIntensity = 0.45;
const sun = new THREE.DirectionalLight('#fff0d8', 3.2);
sun.position.set(-4, 7, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
Object.assign(sun.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9 });
scene.add(sun);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#a58d6c', roughness: 1 }));
floor.receiveShadow = true;
scene.add(floor);

const flat = { getHeight: () => 0, getSlope: () => 0, normalAt: (_x: number, _z: number, n: THREE.Vector3) => n.set(0, 1, 0) } as unknown as Terrain;
const OUTFITS: Outfit[] = ['fidai', 'french', 'lieutenant', 'mokhazni', 'khalifa', 'zahra', 'lahcen', 'villager', 'villagerF', 'prisoner'];
const rigs = OUTFITS.map((o) => new CharacterRig(o, { rifle: o === 'french' || o === 'mokhazni' || o === 'fidai', pistol: o === 'lieutenant' || o === 'khalifa' }));
rigs.forEach((r) => scene.add(r.root));
const wildlife = new Wildlife(flat, new CollisionWorld());
scene.add(wildlife.group);
const rides = new Rides(flat, new CollisionWorld());
scene.add(rides.group);
for (const r of rides.rides) if (!['donkey', 'mule', 'horse', 'camel'].includes(r.kind)) r.root.visible = false;

const camera = new THREE.PerspectiveCamera(28, W / H, 0.05, 200);
type Pose = { speed?: number; aim?: number; dead?: number; seconds?: number; turn?: number };

const rack = new THREE.Group();
scene.add(rack);
const machines = new Map<MachineKind, Machine>();
let level: 0 | 1 | 2 = 0;
const api = {
  rigs,
  level: (l: 0 | 1 | 2) => (level = l),
  triangles: () => ({
    rigs: Object.fromEntries(rigs.map((r) => [r.outfit, (r.mesh.geometry.index?.count ?? r.mesh.geometry.getAttribute('position').count) / 3])),
    last: renderer.info.render.triangles,
    textures: renderer.info.memory.textures,
  }),
  people(which: string[] | null, p: Pose, view: { dist: number; y: number; h?: number }) {
    wildlife.group.visible = false;
    rides.group.visible = false;
    const show = rigs.filter((r) => !which || which.includes(r.outfit));
    for (const r of rigs) r.root.visible = show.includes(r);
    camera.position.set(0, view.y + (view.h ?? 0), view.dist);
    camera.lookAt(0, view.y, 0);
    show.forEach((r, i) => {
      r.root.position.set((i - (show.length - 1) / 2) * (view.dist < 3 ? 0.55 : 0.95), 0, 0);
      r.root.rotation.y = p.turn ?? 0.35;
      if (p.aim) r.drawRifle();
      else r.holsterRifle();
    });
    const n = Math.round((p.seconds ?? 1) * 60);
    for (let k = 0; k < n; k += 1) {
      for (const r of show) {
        r.pose({ dt: 1 / 60, speed: p.speed ?? 0, crouch: 0, aim: p.aim ?? 0, melee: -1, flinch: 0, dead: (p.dead ?? 0) * Math.min(1, k / 40), sitting: false, lookPitch: 0, talk: 0, reload: -1, interact: 0 });
        if (k === 0) r.setDetail(level);
        r.settle(1 / 60, () => 0);
      }
    }
    renderer.render(scene, camera);
  },
  arms(kinds: ArmKind[], view: { dist: number; gap: number; near?: boolean }) {
    for (const r of rigs) r.root.visible = false;
    wildlife.group.visible = rides.group.visible = false;
    for (const m of machines.values()) m.mesh.visible = false;
    rack.clear();
    kinds.forEach((k, i) => {
      const m = arm(k, view.near ?? true);
      // seen from the right side, barrel to the left
      m.rotation.set(0, Math.PI / 2, 0);
      const g = new THREE.Group();
      g.rotation.z = -Math.PI / 2;
      g.rotation.y = 0.25;
      g.position.set(0, 1 + ((kinds.length - 1) / 2 - i) * view.gap, 0);
      g.add(m);
      rack.add(g);
    });
    camera.position.set(-0.3, 1, view.dist);
    camera.lookAt(-0.3, 1, 0);
    renderer.render(scene, camera);
    rack.clear();
    return renderer.info.render.triangles;
  },
  camp(kind: 'bench' | 'oven' | 'fire' | 'tent', view: { dist: number; y: number; high?: number; turn?: number }) {
    for (const r of rigs) r.root.visible = false;
    wildlife.group.visible = rides.group.visible = false;
    for (const m of machines.values()) m.mesh.visible = false;
    rack.clear();
    const m = new THREE.Mesh(campGeometry(kind), gearMaterial());
    m.castShadow = m.receiveShadow = true;
    m.rotation.y = view.turn ?? 0.5;
    rack.add(m);
    if (kind === 'fire') {
      const f = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 1.15).translate(0, 0.575, 0), flameMaterial());
      (f.material as THREE.ShaderMaterial).uniforms.uTime.value = 3.3;
      rack.add(f);
    }
    camera.position.set(0, view.high ?? 1.6, view.dist);
    camera.lookAt(0, view.y, 0);
    renderer.render(scene, camera);
    rack.clear();
    return renderer.info.render.triangles;
  },
  work(tool: 'axe' | 'sledge' | 'knife', at: number, turn = 0.9) {
    api.people(['fidai'], { turn }, { dist: 5, y: 1.1 });
    const r = rigs[0];
    r.holdTool(tool);
    for (let i = 0; i < 30; i += 1) {
      r.pose({ dt: 1 / 60, speed: 0, crouch: 0, aim: 0, melee: -1, flinch: 0, dead: 0, sitting: false, lookPitch: 0, talk: 0, reload: -1, interact: at });
      r.settle(1 / 60, () => 0);
    }
    renderer.render(scene, camera);
    r.holdTool(null);
  },
  machine(kind: MachineKind, view: { dist: number; y: number; yaw: number; h?: number; turn?: Record<string, number>; far?: boolean }) {
    for (const r of rigs) r.root.visible = false;
    wildlife.group.visible = rides.group.visible = false;
    for (const m of machines.values()) m.mesh.visible = false;
    let m = machines.get(kind);
    if (!m) machines.set(kind, (m = new Machine(kind, new Float32Array(16), { value: 0.15 })));
    scene.add(m.mesh);
    m.mesh.visible = true;
    m.see(view.far ? 99 : 0);
    m.mesh.rotation.y = view.yaw;
    m.turn.fill(0);
    for (const [k, v] of Object.entries(view.turn ?? {})) m.turn[PART[k as Part]] = v;
    camera.position.set(0, view.y + (view.h ?? 1), view.dist);
    camera.lookAt(0, view.y, 0);
    renderer.render(scene, camera);
    return renderer.info.render.triangles;
  },
  /** A film strip: `moments` frames side by side, `go(i)` bringing the scene to each. */
  film(moments: number, cols: number, view: { dist: number; y: number; h?: number; az?: number }, go: (i: number) => void) {
    const rows = Math.ceil(moments / cols);
    const [w, h] = [W / cols, H / rows];
    renderer.setScissorTest(true);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const az = view.az ?? 0;
    for (let i = 0; i < moments; i += 1) {
      go(i);
      camera.position.set(Math.sin(az) * view.dist, view.y + (view.h ?? 0.3), Math.cos(az) * view.dist);
      camera.lookAt(0, view.y, 0);
      const [x, y] = [(i % cols) * w, H - (Math.floor(i / cols) + 1) * h];
      renderer.setViewport(x, y, w, h);
      renderer.setScissor(x, y, w, h);
      renderer.render(scene, camera);
    }
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, W, H);
    camera.aspect = W / H;
    camera.updateProjectionMatrix();
  },
  /** Getting on (`way` 1), riding at a speed (0) or getting off (-1) an animal, over `seconds`. */
  riding(kind: 'donkey' | 'mule' | 'horse' | 'camel', way: -1 | 0 | 1, seconds: number, view: { dist: number; y: number; h?: number; az?: number }, speed = 0, moments = 8, cols = 4) {
    for (const r of rigs) r.root.visible = r === rigs[0];
    wildlife.group.visible = false;
    rides.group.visible = true;
    const ride = rides.get(kind);
    const guts = rides as unknown as { place(r: unknown): void; animate(r: unknown, dt: number, ridden: boolean): void };
    for (const r of rides.rides) {
      r.root.visible = r === ride;
      r.pos.set(r === ride ? 0 : 600, 0, 0);
      r.yaw = Math.PI / 2;
      r.speed = 0;
      guts.place(r);
    }
    const rider = new Rider();
    const rig = rigs[0];
    rig.holsterRifle();
    rig.sheathBlade();
    const stand = new THREE.Vector3(0.5, 0, -1.9);
    const tick = (n: number) => {
      for (let k = 0; k < n; k += 1) {
        guts.place(ride);
        guts.animate(ride, 1 / 60, true);
        ride.root.updateMatrixWorld(true);
        if (!rider.update(1 / 60, rig, stand, 0, false, 0)) {
          rig.root.position.copy(stand);
          rig.pose({ dt: 1 / 60, speed: 0, crouch: 0, aim: 0, melee: -1, flinch: 0, dead: 0, sitting: false, lookPitch: 0, talk: 0, reload: -1, interact: 0 });
        }
        rig.setDetail(0);
        rig.settle(1 / 60, () => 0);
        scene.updateMatrixWorld(true);
        rides.hair.update(1 / 60, camera.position);
      }
    };
    guts.place(ride);
    ride.root.updateMatrixWorld(true);
    rider.mount(ride, stand, 0);
    if (way !== 1) {
      tick(330);
      ride.speed = speed;
      tick(150);
    }
    if (way === -1) rider.dismount(stand);
    api.film(moments, cols, view, () => tick(Math.round((seconds * 60) / moments)));
    rider.clear(rig);
    return rider.state;
  },
  /** One of the player's gestures, from start to end: `over` gives the pose at 0..1. */
  act(gun: WeaponId | null, seconds: number, view: { dist: number; y: number; h?: number; az?: number }, over: string, moments = 8, cols = 4, outfit: Outfit = 'fidai') {
    for (const r of rigs) r.root.visible = r.outfit === outfit;
    wildlife.group.visible = rides.group.visible = false;
    const rig = rigs.find((r) => r.outfit === outfit) as CharacterRig;
    rig.root.position.set(0, 0, 0);
    rig.root.rotation.set(0, Math.PI / 2, 0);
    if (gun && gun !== 'blade') {
      rig.sheathBlade();
      rig.equipGun(gun as 'rifle');
      rig.drawRifle();
    } else {
      rig.holsterRifle();
      if (gun) rig.drawBlade();
    }
    const f = new Function('t', 'rig', 'V', `return (${over})`) as (t: number, rig: CharacterRig, V: typeof THREE.Vector3) => Partial<PoseInput>;
    let n = 0;
    const total = seconds * 60;
    const base: PoseInput = { dt: 1 / 60, speed: 0, crouch: 0, aim: 0, melee: -1, flinch: 0, dead: 0, sitting: false, lookPitch: 0, talk: 0, reload: -1, interact: 0 };
    for (let k = 0; k < 40; k += 1) rig.pose({ ...base, ...f(0, rig, THREE.Vector3), dt: 1 / 60 });
    rig.setDetail(0);
    api.film(moments, cols, view, (i) => {
      for (; n <= ((i + 0.5) / moments) * total; n += 1) {
        rig.pose({ ...base, ...f(n / total, rig, THREE.Vector3) });
        rig.settle(1 / 60, () => 0);
      }
    });
  },
  /** One animal from the left, the front, three quarters and above (`views`: azimuth, height; the animal looks along +z). */
  angles(kind: string, speed: number, view: { dist: number; y: number; x?: number }, seconds = 1.2, views: [number, number][] = [[Math.PI / 2, 0.05], [0, 0.05], [0.75, 0.25], [Math.PI / 2, 1.45]]) {
    api.beasts(kind, speed, { ...view, turn: 0 }, seconds);
    const cols = 2;
    renderer.setScissorTest(true);
    views.forEach(([az, el], i) => {
      const [x, y] = [(i % cols) * (W / 2), i < 2 ? H / 2 : 0];
      const r = view.dist;
      camera.position.set(Math.sin(az) * Math.cos(el) * r, view.y + Math.sin(el) * r, Math.cos(az) * Math.cos(el) * r + (view.x ?? 0));
      camera.lookAt(0, view.y, view.x ?? 0);
      renderer.setViewport(x, y, W / 2, H / 2);
      renderer.setScissor(x, y, W / 2, H / 2);
      renderer.render(scene, camera);
    });
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, W, H);
  },
  /** What a modelling program's mesh check would say of an animal, and how its hooves hold the ground. */
  audit(kind: BeastKind, near = true) {
    const g = beastGeometry(kind, near);
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const flex = g.getAttribute('flex');
    const ix = g.index!;
    g.computeBoundingBox();
    const box = g.boundingBox!;
    // weld the seams of the tubes, then look at the edges
    const ids = new Map<string, number>();
    const weld = Array.from({ length: p.count }, (_, i) => {
      const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => Math.round(v * 1e5)).join();
      if (!ids.has(k)) ids.set(k, ids.size);
      return ids.get(k)!;
    });
    const edges = new Map<string, number>();
    const parent = Array.from({ length: ids.size }, (_, i) => i);
    const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
    const [a, b, c, ab, ac, f, m] = Array.from({ length: 7 }, () => new THREE.Vector3());
    const volume = new Map<number, number>();
    const used = new Set<number>();
    let flat = 0;
    let slivers = 0;
    let against = 0;
    const bad: string[] = []; // where the first of them are
    const tris: [number, number, number][] = [];
    for (let t = 0; t < ix.count; t += 3) {
      const v = [0, 1, 2].map((k) => ix.getX(t + k));
      v.forEach((i) => used.add(i));
      a.fromBufferAttribute(p, v[0]);
      b.fromBufferAttribute(p, v[1]);
      c.fromBufferAttribute(p, v[2]);
      f.crossVectors(ab.subVectors(b, a), ac.subVectors(c, a));
      const area = f.length() / 2;
      const long = Math.max(ab.length(), ac.length(), b.distanceTo(c));
      const spot = () => bad.length < 12 && bad.push([a.x, a.y, a.z].map((q) => Math.round(q * 100) / 100).join(' '));
      if (area < 1e-10) { flat += 1; spot(); }
      else {
        if ((long * long) / area > 40) slivers += 1;
        m.set(0, 0, 0);
        for (const i of v) m.add(ab.fromBufferAttribute(n, i));
        if (m.dot(f) < 0) { against += 1; spot(); }
      }
      const w = v.map((i) => weld[i]) as [number, number, number];
      if (w[0] === w[1] || w[1] === w[2] || w[0] === w[2]) continue;
      tris.push(w);
      for (let e = 0; e < 3; e += 1) {
        const [q, r] = [w[e], w[(e + 1) % 3]];
        const key = q < r ? `${q},${r}` : `${r},${q}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
        parent[root(q)] = root(r);
      }
      const o = root(w[0]);
      volume.set(o, (volume.get(o) ?? 0) + a.dot(b.clone().cross(c)) / 6);
    }
    const surfaceOf = new Map<number, number>();
    weld.forEach((w, i) => surfaceOf.set(root(w), flex.getW(i)));
    const open: Record<string, number> = {};
    let shared = 0;
    for (const [k, count] of edges) {
      if (count > 2) shared += 1;
      if (count === 1) {
        const s = `surface${surfaceOf.get(root(Number(k.split(',')[0])))}`;
        open[s] = (open[s] ?? 0) + 1;
      }
    }
    const round = (v: number, d = 4) => Number(v.toFixed(d));
    // hooves: how far a planted one slides and floats, at each gait
    const feet: Record<string, { slide: number; off: number }> = {};
    const pose = newPose();
    for (const speed of kind === 'camel' ? [1.2, 4] : [1.2, 3.5, 8]) {
      const N = 240;
      const sweep = strideOf(kind, speed);
      const at = Array.from({ length: N }, (_, i) => hoofPlaces(kind, poseBeast(kind, i / N, speed, 0, 0, pose)).map((q) => [q[1], q[2] + (i / N) * sweep]));
      let slide = 0;
      let off = 0;
      for (let leg = 0; leg < 4; leg += 1) for (let i = 1; i < N; i += 1) {
        const [y0, z0] = at[i - 1][leg];
        const [y1, z1] = at[i][leg];
        if (Math.max(y0, y1) > 0.003) continue;
        slide = Math.max(slide, (Math.abs(z1 - z0) * N) / sweep);
        off = Math.max(off, Math.abs(y1));
      }
      feet[speed] = { slide: round(slide, 2), off: round(off, 3) };
    }
    return {
      bad, kind, tris: ix.count / 3, loose: p.count - used.size, flat, slivers, against, shared, open, minY: round(box.min.y),
      size: [box.max.x - box.min.x, box.max.y, box.max.z - box.min.z].map((v) => round(v, 3)), nan: Array.from(p.array).some(Number.isNaN), feet,
    };
  },
  beasts(kind: string, speed: number, view: { dist: number; y: number; turn?: number; x?: number }, seconds = 1.2) {
    for (const r of rigs) r.root.visible = false;
    const wild = kind in SPECIES;
    wildlife.group.visible = wild;
    rides.group.visible = !wild;
    camera.position.set(0, view.y + 0.25, view.dist);
    camera.lookAt(view.x ?? 0, view.y, 0);
    const ctx = { playerPos: new THREE.Vector3(500, 0, 500), stealth: 1, hunterRank: 0, night: 0, now: 0, cameraPos: camera.position, playerDead: true };
    if (wild) {
      let k = 0;
      for (const a of wildlife.animals) {
        const on = a.species === (kind as Species) && k < 1;
        a.pos.set(on ? 0 : 900, 0, 0);
        a.home.copy(a.pos);
        if (on) k += 1;
        a.wary = 0;
        a.state = speed > 2 ? 'flee' : speed > 0 ? 'walk' : 'graze';
        a.timer = 99;
        a.yaw = a.heading = view.turn ?? 1.2;
      }
      for (let i = 0; i < seconds * 60; i += 1) {
        for (const a of wildlife.animals) {
          a.speed = speed;
          if (a.pos.x < 500) a.pos.set(0, 0, 0);
        }
        wildlife.update(1 / 60, ctx);
      }
    } else {
      for (const r of rides.rides) {
        const on = r.kind === kind;
        r.root.visible = on;
        r.pos.set(on ? 0 : 600, 0, 0);
        r.yaw = view.turn ?? 1.2;
        (rides as unknown as { place(r: unknown): void }).place(r);
      }
      const r = rides.get(kind as 'horse');
      for (let i = 0; i < seconds * 60; i += 1) {
        r.speed = speed;
        if (r.beast) r.beast.graze = 0; // judged standing, not with its head in the grass
        (rides as unknown as { place(r: unknown): void; animate(r: unknown, dt: number): void }).place(r);
        (rides as unknown as { animate(r: unknown, dt: number): void }).animate(r, 1 / 60);
        scene.updateMatrixWorld(true);
        rides.hair.update(1 / 60, camera.position);
      }
    }
    renderer.render(scene, camera);
  },
};
(window as unknown as { studio: typeof api }).studio = api;
