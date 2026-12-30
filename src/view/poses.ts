// Where a fighter's hips, chest, hands and blade go in everything it does.

/** Metres and radians. x is the fighter's left, y up, z ahead. Hands are measured from the chest and turn with it. */
export interface Pose {
  /** The hips: height, place, and how far they lean ahead and turn. */
  y: number; z: number; lean: number; hips: number;
  /** The chest: bent further ahead than the hips, and turned. */
  bend: number; chest: number;
  look: number;
  rx: number; ry: number; rz: number; lx: number; ly: number; lz: number;
  /** Where the blade points, not turned with the chest. */
  bx: number; by: number; bz: number;
  /** 1 when the left hand holds the sheath, or the grip. */
  sheath: number; grip: number;
}
export const READY: Pose = {
  y: 0.715, z: -0.01, lean: 0.06, hips: -0.42, bend: 0.1, chest: -0.6, look: 0,
  rx: -0.29, ry: -0.13, rz: 0.03, lx: 0.24, ly: -0.1, lz: 0.12, bx: -0.52, by: -0.42, bz: -0.62, sheath: 1, grip: 0,
};
export const RUN: Pose = {
  y: 0.715, z: 0, lean: 0.14, hips: 0, bend: 0.16, chest: -0.2, look: -0.02,
  rx: -0.34, ry: -0.13, rz: -0.12, lx: 0.25, ly: -0.04, lz: 0.02, bx: -0.72, by: 0.1, bz: -0.9, sheath: 0, grip: 0,
};
export const CROUCH: Pose = {
  y: 0.45, z: -0.05, lean: 0.24, hips: -0.5, bend: 0.3, chest: -0.7, look: 0,
  rx: -0.33, ry: -0.04, rz: -0.04, lx: 0.2, ly: -0.12, lz: 0.2, bx: -0.72, by: 0.12, bz: -0.62, sheath: 1, grip: 0,
};
export const AIR: Pose = {
  y: 0.76, z: 0, lean: 0.1, hips: -0.2, bend: 0.12, chest: -0.35, look: 0.05,
  rx: -0.36, ry: 0.12, rz: -0.06, lx: 0.36, ly: 0.12, lz: 0.08, bx: -0.62, by: 0.22, bz: -0.72, sheath: 0, grip: 0,
};
export const DASH: Pose = {
  y: 0.6, z: -0.05, lean: 0.85, hips: 0, bend: 0.2, chest: -0.45, look: 0.05,
  rx: -0.32, ry: -0.24, rz: -0.08, lx: 0.22, ly: 0.04, lz: 0.3, bx: -0.3, by: 0.02, bz: -1, sheath: 0, grip: 0,
};
export const FLOAT: Pose = {
  y: 0.74, z: 0, lean: 0.02, hips: -0.15, bend: 0.06, chest: -0.25, look: 0,
  rx: -0.38, ry: 0.03, rz: 0.04, lx: 0.38, ly: 0.06, lz: 0.08, bx: -0.8, by: 0.14, bz: -0.4, sheath: 0, grip: 0,
};
/** On one knee, held up by the sword. */
export const DOWN: Pose = {
  y: 0.4, z: -0.08, lean: 0.28, hips: -0.1, bend: 0.42, chest: -0.05, look: 0.5,
  rx: -0.06, ry: 0.23, rz: 0.36, lx: 0.03, ly: 0.3, lz: 0.34, bx: 0.02, by: -1, bz: 0.1, sheath: 0, grip: 1,
};
// Named fields let the browser mix numbers without boxing each one.
export function mix(p: Pose, to: Pose, t: number) {
  if (t <= 0.001) return;
  p.y += (to.y - p.y) * t;
  p.z += (to.z - p.z) * t;
  p.lean += (to.lean - p.lean) * t;
  p.hips += (to.hips - p.hips) * t;
  p.bend += (to.bend - p.bend) * t;
  p.chest += (to.chest - p.chest) * t;
  p.look += (to.look - p.look) * t;
  p.rx += (to.rx - p.rx) * t;
  p.ry += (to.ry - p.ry) * t;
  p.rz += (to.rz - p.rz) * t;
  p.lx += (to.lx - p.lx) * t;
  p.ly += (to.ly - p.ly) * t;
  p.lz += (to.lz - p.lz) * t;
  p.bx += (to.bx - p.bx) * t;
  p.by += (to.by - p.by) * t;
  p.bz += (to.bz - p.bz) * t;
  p.sheath += (to.sheath - p.sheath) * t;
  p.grip += (to.grip - p.grip) * t;
}
