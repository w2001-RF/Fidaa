import * as THREE from 'three';

const ab = new THREE.Vector3();
const ac = new THREE.Vector3();
const at = new THREE.Vector3();
const axis = new THREE.Vector3();
const pa = new THREE.Vector3();
const pb = new THREE.Vector3();
const pc = new THREE.Vector3();
const q = new THREE.Quaternion();
const parentQ = new THREE.Quaternion();

/** Turn a bone by a world-space rotation, whatever its own axes are. */
export function turnBone(bone: THREE.Object3D, world: THREE.Quaternion): void {
  if (!bone.parent) return;
  bone.parent.getWorldQuaternion(parentQ);
  // local' = P⁻¹ · W · P · local
  bone.quaternion.premultiply(parentQ).premultiply(world).premultiply(parentQ.invert());
  bone.updateMatrixWorld(true);
}

const angleBetween = (u: THREE.Vector3, v: THREE.Vector3) => Math.acos(THREE.MathUtils.clamp(u.dot(v) / (u.length() * v.length() || 1), -1, 1));
const corner = (near1: number, near2: number, far: number) => Math.acos(THREE.MathUtils.clamp((near1 * near1 + near2 * near2 - far * far) / (2 * near1 * near2), -1, 1));

/**
 * Two-bone inverse kinematics: bend `mid` and swing `root` so that `end`
 * reaches `target` (world), the joint keeping the side it already bends to
 * (`hint` decides when the limb is dead straight). World matrices must be fresh.
 */
export function solveTwoBone(root: THREE.Object3D, mid: THREE.Object3D, end: THREE.Object3D, target: THREE.Vector3, hint: THREE.Vector3): void {
  root.getWorldPosition(pa);
  mid.getWorldPosition(pb);
  end.getWorldPosition(pc);
  const upper = pa.distanceTo(pb);
  const lower = pb.distanceTo(pc);
  ab.subVectors(pb, pa);
  ac.subVectors(pc, pa);
  at.subVectors(target, pa);
  const reach = THREE.MathUtils.clamp(at.length(), Math.abs(upper - lower) + 1e-3, upper + lower - 1e-3);
  axis.crossVectors(ac, ab);
  if (axis.lengthSq() < 1e-8) axis.crossVectors(ac, hint);
  if (axis.lengthSq() < 1e-8) return;
  axis.normalize();
  // open or close the two corners of the triangle root–mid–end
  const rootNow = angleBetween(ac, ab);
  const midNow = corner(upper, lower, ac.length());
  const rootWant = corner(upper, reach, lower);
  const midWant = corner(upper, lower, reach);
  turnBone(root, q.setFromAxisAngle(axis, rootWant - rootNow));
  turnBone(mid, q.setFromAxisAngle(axis, midWant - midNow));
  // then swing the whole limb onto the target
  end.getWorldPosition(pc);
  ac.subVectors(pc, pa).normalize();
  turnBone(root, q.setFromUnitVectors(ac, at.normalize()));
}

/** Bend of the knee and swing of the thigh (about X) that put a foot at (y, z) from the hip; both bones `len` long. */
export function legAngles(y: number, z: number, len: number): { thigh: number; shin: number } {
  const d = THREE.MathUtils.clamp(Math.hypot(y, z), 0.2 * len, 2 * len * 0.9995);
  const shin = 2 * Math.acos(d / (2 * len));
  return { thigh: Math.atan2(-z, -y) - shin / 2, shin };
}
