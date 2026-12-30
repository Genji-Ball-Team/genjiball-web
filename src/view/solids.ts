// Smooth solids cut in two by the logo's cut: the ball is one. The fighter is cut the same way (model.ts).
import { BufferAttribute, BufferGeometry, Quaternion, Vector3 } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { CUT_DEGREES } from "./theme.ts";

/** Is this point inside? Below 1 is in, above 1 is out. The middle must be inside. */
export type Solid = (x: number, y: number, z: number) => number;
export const ball = (r: number): Solid => (x, y, z) => Math.hypot(x, y, z) / r;

/** The direction the two halves come apart in, seen from the front (+z). */
export const CUT_NORMAL = new Vector3(-Math.sin((CUT_DEGREES * Math.PI) / 180), Math.cos((CUT_DEGREES * Math.PI) / 180), 0);

const RINGS = 20, SIDES = 48;
/** One half of the solid, moved `gap` away from the cut. `side` 1 is the upper half. */
export function half(solid: Solid, gap: number, side: 1 | -1, normal = CUT_NORMAL) {
  const n = normal.clone().multiplyScalar(side), turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), n);
  const surface = (dir: Vector3) => {
    let low = 0, high = 3;
    for (let i = 0; i < 26; i++) {
      const r = (low + high) / 2;
      if (solid(dir.x * r, dir.y * r, dir.z * r) < 1) low = r;
      else high = r;
    }
    return dir.multiplyScalar(low);
  };
  const dome: number[] = [], index: number[] = [], rim: Vector3[] = [];
  for (let i = 0; i <= RINGS; i++) for (let j = 0; j <= SIDES; j++) {
    const up = (i / RINGS) * (Math.PI / 2), round = (j / SIDES) * Math.PI * 2;
    const p = surface(new Vector3(Math.sin(up) * Math.cos(round), Math.cos(up), Math.sin(up) * Math.sin(round)).applyQuaternion(turn)).addScaledVector(n, gap);
    dome.push(...p);
    if (i === RINGS) rim.push(p);
    if (i && j) {
      const a = (i - 1) * (SIDES + 1) + j - 1, b = a + SIDES + 1;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const shell = geometry(dome, index);
  const flat = rim.flatMap((p) => [...p]), fan: number[] = [];
  flat.push(...n.clone().multiplyScalar(gap));
  for (let j = 0; j < SIDES; j++) fan.push(SIDES + 1, j, j + 1);
  return mergeGeometries([shell, geometry(flat, fan)]);
}
function geometry(points: number[], index: number[]) {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(points), 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** The thin slice of light between two halves. */
export function core(solid: Solid, gap: number, inset = 0.9) {
  return mergeGeometries([half((x, y, z) => solid(x / inset, y / inset, z / inset), 0, 1), half((x, y, z) => solid(x / inset, y / inset, z / inset), 0, -1)].map((g) => {
    const p = g.attributes.position, v = new Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const off = v.dot(CUT_NORMAL);
      v.addScaledVector(CUT_NORMAL, Math.max(-gap, Math.min(gap, off)) - off);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
  }));
}
