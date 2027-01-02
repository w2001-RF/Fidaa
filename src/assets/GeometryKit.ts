import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { smoothstep } from '../utils/noise';
import { merlonGeo } from './ProceduralGeometry';
import type { MaterialLibrary, MaterialRole } from './Materials';

export type AddOptions = {
  /** World Y of the ground under this piece: vertices near it are darkened (cheap baked AO). */
  groundY?: number;
  aoHeight?: number;
  aoStrength?: number;
  /** World-space texture tiling size in metres (box projection). 0 keeps the geometry's own UVs. */
  uvScale?: number;
  /** Per-piece brightness jitter (0..1) */
  jitter?: number;
  /** a simpler stand-in for the distance (see build's `lod`); not for breakable things */
  low?: THREE.BufferGeometry;
};

/** Something that can be smashed: which vertices of which merged meshes it is made of. */
export type Breakable = {
  kind: 'jar' | 'crate' | 'barrel';
  pieces: { role: MaterialRole; index: number; mesh: THREE.Mesh | null; start: number; count: number }[];
  broken: boolean;
};

const tmpPos = new THREE.Vector3();
const tmpNormal = new THREE.Vector3();
const tmpEdge = new THREE.Vector3();
const tmpColor = new THREE.Color();

/**
 * Accumulates authored pieces per material role and merges them into one mesh
 * per role. A whole settlement renders in ~8 draw calls.
 */
export class MergeBuilder {
  private readonly buckets = new Map<MaterialRole, THREE.BufferGeometry[]>();
  private readonly lows = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  private jitterSeed = 1;
  private recording: Breakable | null = null;
  private readonly props: Breakable[] = [];

  /** Everything `make` adds belongs to one breakable thing; build() then says where its vertices went. */
  prop(kind: Breakable['kind'], make: () => void): Breakable {
    const p: Breakable = { kind, pieces: [], broken: false };
    this.recording = p;
    make();
    this.recording = null;
    this.props.push(p);
    return p;
  }

  add(role: MaterialRole, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, color: THREE.ColorRepresentation, opts: AddOptions = {}): void {
    this.jitterSeed = (this.jitterSeed * 16807) % 2147483647;
    const geo = this.prepare(geometry, matrix, color, opts);
    let list = this.buckets.get(role);
    if (!list) {
      list = [];
      this.buckets.set(role, list);
    }
    this.recording?.pieces.push({ role, index: list.length, mesh: null, start: 0, count: geo.getAttribute('position').count });
    list.push(geo);
    if (opts.low) this.lows.set(geo, this.prepare(opts.low, matrix, color, opts));
  }

  private prepare(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, color: THREE.ColorRepresentation, opts: AddOptions): THREE.BufferGeometry {
    const geo = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    geo.applyMatrix4(matrix);
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    for (const name of Object.keys(geo.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') geo.deleteAttribute(name);
    }
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const nor = geo.getAttribute('normal') as THREE.BufferAttribute;
    const count = pos.count;
    // a corner whose triangles cancel out or have no area gets no normal, and lighting it
    // gives an invalid pixel that bloom spreads over the whole screen: use its triangle's own
    for (let i = 0; i < count; i += 1) {
      if (tmpNormal.fromBufferAttribute(nor, i).lengthSq() > 1e-6) continue;
      const t = i - (i % 3);
      tmpPos.fromBufferAttribute(pos, t);
      tmpNormal.fromBufferAttribute(pos, t + 1).sub(tmpPos).cross(tmpEdge.fromBufferAttribute(pos, t + 2).sub(tmpPos));
      if (tmpNormal.lengthSq() < 1e-12) tmpNormal.set(0, 1, 0);
      tmpNormal.normalize();
      nor.setXYZ(i, tmpNormal.x, tmpNormal.y, tmpNormal.z);
    }

    const uvScale = opts.uvScale ?? 2.5;
    if (uvScale > 0 || !geo.getAttribute('uv')) {
      const s = uvScale > 0 ? uvScale : 1;
      const uv = new Float32Array(count * 2);
      for (let i = 0; i < count; i += 1) {
        // one projection per triangle: rounded corners would smear between two
        if (i % 3 === 0) {
          tmpNormal.fromBufferAttribute(nor, i);
          for (let k = 1; k < 3; k += 1) tmpNormal.add(tmpPos.fromBufferAttribute(nor, i + k));
        }
        tmpPos.fromBufferAttribute(pos, i);
        const ax = Math.abs(tmpNormal.x);
        const ay = Math.abs(tmpNormal.y);
        const az = Math.abs(tmpNormal.z);
        if (ay >= ax && ay >= az) {
          uv[i * 2] = tmpPos.x / s;
          uv[i * 2 + 1] = tmpPos.z / s;
        } else if (ax >= az) {
          uv[i * 2] = tmpPos.z / s;
          uv[i * 2 + 1] = tmpPos.y / s;
        } else {
          uv[i * 2] = tmpPos.x / s;
          uv[i * 2 + 1] = tmpPos.y / s;
        }
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }

    const colors = new Float32Array(count * 3);
    tmpColor.set(color);
    const j = opts.jitter ?? 0.06;
    const jitter = 1 + ((this.jitterSeed / 2147483647) - 0.5) * 2 * j;
    const groundY = opts.groundY;
    const aoH = opts.aoHeight ?? 1.6;
    const aoS = opts.aoStrength ?? 0.38;
    for (let i = 0; i < count; i += 1) {
      let f = jitter;
      if (groundY !== undefined) {
        const y = pos.getY(i);
        f *= 1 - aoS * (1 - smoothstep(0, aoH, y - groundY));
      }
      colors[i * 3] = tmpColor.r * f;
      colors[i * 3 + 1] = tmpColor.g * f;
      colors[i * 3 + 2] = tmpColor.b * f;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  }

  /** Convenience: add with position / rotationY / scale. */
  put(
    role: MaterialRole,
    geometry: THREE.BufferGeometry,
    x: number,
    y: number,
    z: number,
    rotY: number,
    color: THREE.ColorRepresentation,
    opts?: AddOptions,
    rotX = 0,
    rotZ = 0,
  ): void {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(rotX, rotY, rotZ, 'YXZ')),
      new THREE.Vector3(1, 1, 1),
    );
    this.add(role, geometry, m, color, opts);
  }

  /** `lod`: meshes with simpler stand-ins keep both versions, for updateLods() to choose from. */
  build(lib: MaterialLibrary, name: string, castShadow = true, lod = false): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    for (const [role, list] of this.buckets) {
      if (list.length === 0) continue;
      const merged = mergeGeometries(list, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      merged.computeBoundingBox();
      const mesh = new THREE.Mesh(merged, lib.materials[role]);
      mesh.name = `${name}-${role}`;
      mesh.castShadow = castShadow && role !== 'glow' && role !== 'paper';
      mesh.receiveShadow = true;
      group.add(mesh);
      if (lod && list.some((g) => this.lows.has(g))) {
        const low = mergeGeometries(list.map((g) => this.lows.get(g) ?? g), false);
        if (low) {
          low.boundingSphere = merged.boundingSphere;
          low.boundingBox = merged.boundingBox;
          mesh.userData.lod = { high: merged, low } satisfies Lod;
        }
      }
      const starts: number[] = [];
      list.reduce((n, g) => (starts.push(n), n + g.getAttribute('position').count), 0);
      for (const p of this.props) {
        for (const piece of p.pieces) {
          if (piece.role !== role) continue;
          piece.mesh = mesh;
          piece.start = starts[piece.index];
        }
      }
      for (const g of list) g.dispose();
    }
    for (const g of this.lows.values()) g.dispose();
    this.lows.clear();
    this.buckets.clear();
    this.props.length = 0;
    return group;
  }
}

type Lod = { high: THREE.BufferGeometry; low: THREE.BufferGeometry };
/** metres from a settlement's bounds beyond which hollows and rounded corners are under a pixel or two */
const LOD_NEAR = 45;

/** Swap settlements built with `lod` between their versions, with some slack so they don't flicker. */
export function updateLods(meshes: THREE.Mesh[], camera: THREE.Vector3): void {
  for (const m of meshes) {
    const { high, low } = m.userData.lod as Lod;
    const d = high.boundingBox!.distanceToPoint(camera);
    if (m.geometry === high ? d > LOD_NEAR + 8 : d < LOD_NEAR) m.geometry = m.geometry === high ? low : high;
  }
}

/** Moroccan horseshoe arch outline, base at y=0, total height h. */
export function horseshoeArchShape(width: number, height: number, overshoot = 0.32): THREE.Shape {
  const half = width / 2;
  const r = half / Math.cos(overshoot);
  const cy = height - r;
  const shape = new THREE.Shape();
  shape.moveTo(-half, 0);
  shape.lineTo(-half, cy - r * Math.sin(overshoot));
  shape.absarc(0, cy, r, Math.PI + overshoot, -overshoot, true);
  shape.lineTo(half, 0);
  shape.closePath();
  return shape;
}

/** Arch frame: an outer arch with the inner arch cut out. */
export function archFrameShape(width: number, height: number, border: number): THREE.Shape {
  const outer = horseshoeArchShape(width + border * 2, height + border);
  const inner = horseshoeArchShape(width, height);
  const hole = new THREE.Path(inner.getPoints(width > 3 ? 24 : 12));
  outer.holes.push(hole);
  return outer;
}

const geoCache = new Map<string, THREE.BufferGeometry>();

export function boxGeo(w: number, h: number, d: number): THREE.BufferGeometry {
  const key = `box:${w.toFixed(3)}:${h.toFixed(3)}:${d.toFixed(3)}`;
  let g = geoCache.get(key);
  if (!g) {
    g = new THREE.BoxGeometry(w, h, d);
    geoCache.set(key, g);
  }
  return g;
}

export function cylGeo(rt: number, rb: number, h: number, seg = 12): THREE.BufferGeometry {
  const key = `cyl:${rt.toFixed(3)}:${rb.toFixed(3)}:${h.toFixed(3)}:${seg}`;
  let g = geoCache.get(key);
  if (!g) {
    g = new THREE.CylinderGeometry(rt, rb, h, seg);
    geoCache.set(key, g);
  }
  return g;
}

export function extrudeGeo(shape: THREE.Shape, depth: number, bevel = 0, curve = 14): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: curve,
  });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** Lathe from a (radius, y) profile; used for jars, domes, finials, wells. */
export function latheGeo(profile: number[][], segments = 16): THREE.BufferGeometry {
  return new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segments,
  );
}

/** Stepped Moroccan merlon (crenel tooth), worn a little differently at every spot. */
export function addMerlon(
  b: MergeBuilder,
  role: MaterialRole,
  x: number,
  y: number,
  z: number,
  rotY: number,
  size: number,
  color: THREE.ColorRepresentation,
): void {
  // set a little into the wall, whose top is worn too
  b.put(role, merlonGeo(size, x, y, z), x, y - 0.12, z, rotY, color, { uvScale: 2 });
}

const ARCH2 = new Map<string, THREE.BufferGeometry>();
/** Cached extruded horseshoe arch (solid). */
export function archGeo2(w: number, h: number, depth: number): THREE.BufferGeometry {
  const key = `${w}:${h}:${depth}`;
  let g = ARCH2.get(key);
  if (!g) {
    g = extrudeGeo(horseshoeArchShape(w, h), depth);
    ARCH2.set(key, g);
  }
  return g;
}
