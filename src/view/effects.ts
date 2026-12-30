// Short things: the slash of a hit, sparks, rings, the streak of a dash. And soft spots on the floor, where there are no real
// shadows. Everything is kept and used again: a new material in the middle of a round costs time, and so does cleaning up.
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, Color, DoubleSide, InstancedMesh, MathUtils, Matrix4, Mesh, MeshBasicMaterial,
  PlaneGeometry, Quaternion, RingGeometry, ShaderMaterial, Vector3, type Camera, type Scene,
} from "three";
import { ISLAND } from "../sim/ball.ts";
import { CUT_DEGREES } from "./theme.ts";

const SPARKS = 240, SPOTS = 16;
interface Spark { at: Vector3; speed: Vector3; left: number; life: number }
type Kind = "slash" | "ring" | "streak";
interface Short {
  kind: Kind; mesh: Mesh<BufferGeometry, MeshBasicMaterial>; tint: Color; left: number; life: number; size: number; onFloor: boolean;
  /** A streak: where it began, where it is now, and who tells. */
  from: Vector3; to: Vector3; where: (() => Vector3 | null) | null;
}

/** Long, thin, pointed at both ends. */
const needle = new BufferGeometry();
needle.setAttribute("position", new BufferAttribute(new Float32Array([-1, 0, 0, 0, -1, 0, 1, 0, 0, 0, 1, 0]), 3));
needle.setIndex([0, 1, 2, 0, 2, 3]);
const thin = new RingGeometry(0.965, 1, 96);
const band = () => {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(12), 3));
  g.setAttribute("color", new BufferAttribute(new Float32Array([0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1]), 3));
  g.setIndex([0, 1, 2, 2, 1, 3]);
  return g;
};
const LEAN = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), MathUtils.degToRad(CUT_DEGREES)), FLAT = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2);
const AHEAD = new Vector3(0, 0, 1), NONE = new Matrix4().makeScale(0, 0, 0), NOWHERE = new Vector3();
/** A spot lies along the shadow the light above would throw (world.ts), per metre of height. */
const LIGHT = new Vector3(-9 / 26, 0, -14 / 26), ALONG = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.atan2(LIGHT.x, LIGHT.z));
const m = new Matrix4(), q = new Quaternion(), size = new Vector3(), dir = new Vector3();

export class Effects {
  private sparks: Spark[] = [];
  private grains = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), SPARKS);
  private flying = 0;
  private next = 0;
  private shorts: Short[] = [];
  private spare: Record<Kind, Short[]> = { slash: [], ring: [], streak: [] };
  private spots: InstancedMesh;
  private spotted = false;
  /** Soft spots instead of shadows. */
  soft = false;

  constructor(private scene: Scene) {
    this.grains.frustumCulled = false;
    for (let i = 0; i < SPARKS; i++) {
      this.sparks.push({ at: new Vector3(), speed: new Vector3(), left: -1, life: 1 });
      this.grains.setMatrixAt(i, NONE);
      this.grains.setColorAt(i, new Color());
    }
    this.grains.visible = false;
    this.spots = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `varying vec2 p; void main() { p = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.); }`,
      fragmentShader: `varying vec2 p; void main() { float far = 1. - min(1., dot(p, p)); gl_FragColor = vec4(0., 0., 0., .62 * far * far); }`,
    }), SPOTS);
    this.spots.frustumCulled = false;
    this.spots.count = 0;
    scene.add(this.grains, this.spots);
    // enough for a busy moment
    for (const kind of ["slash", "slash", "ring", "ring", "ring", "ring", "streak"] as const) this.spare[kind].push(this.make(kind));
  }
  /** One of each, to get their shaders ready. */
  get samples() { return [this.spare.slash[0].mesh, this.spare.ring[0].mesh, this.spare.streak[0].mesh]; }

  spray(at: Vector3, tint: Color, count: number, speed: number, along = NOWHERE) {
    for (let i = 0; i < count; i++) {
      const s = this.sparks[this.next];
      s.at.copy(at);
      s.speed.randomDirection().multiplyScalar(speed * (0.3 + Math.random() * 0.7)).addScaledVector(along, speed * 0.7);
      s.left = s.life = 0.25 + Math.random() * 0.45;
      this.grains.setColorAt(this.next, tint);
      this.next = (this.next + 1) % SPARKS;
    }
    this.grains.instanceColor!.needsUpdate = true;
    this.flying = 1;
  }

  /** The brand's one move: a thin line along the cut. */
  slash(at: Vector3, tint: Color, size: number) {
    this.start("slash", at, tint, size, 0.38);
  }
  ring(at: Vector3, tint: Color, size: number, life = 0.45, onFloor = false) {
    this.start("ring", at, tint, size, life).onFloor = onFloor;
  }
  /** From where a dash began to where it is now. */
  streak(from: Vector3, where: () => Vector3 | null, tint: Color) {
    const s = this.start("streak", NOWHERE, tint, 1, 0.55);
    s.from.copy(from);
    s.to.copy(from);
    s.where = where;
  }
  /** Someone or something at `at`, this high and wide, for this frame. */
  spot(at: Vector3, high: number, wide: number) {
    const up = Math.max(0, at.y), { spots } = this;
    if (this.spotted) spots.count = 0;
    this.spotted = false;
    if (!this.soft || spots.count >= SPOTS || at.y < -0.05 || Math.max(Math.abs(at.x), Math.abs(at.z)) > ISLAND) return;
    const thinner = Math.max(0, 1 - up / 7), long = high * Math.hypot(LIGHT.x, LIGHT.z);
    dir.set(at.x, 0.012, at.z).addScaledVector(LIGHT, up + high * 0.4);
    spots.setMatrixAt(spots.count++, m.compose(dir, ALONG, size.set(wide * thinner, 1, (wide + long) * thinner)));
  }

  private make(kind: Kind): Short {
    // drawn in one go: without `forceSinglePass` three draws both sides apart, and looks its shaders up again every time
    const material = new MeshBasicMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, forceSinglePass: true, vertexColors: kind === "streak" });
    const mesh = new Mesh<BufferGeometry, MeshBasicMaterial>(kind === "slash" ? needle : kind === "ring" ? thin : band(), material);
    mesh.renderOrder = 5;
    mesh.frustumCulled = kind !== "streak";
    return { kind, mesh, tint: new Color(), left: 0, life: 1, size: 1, onFloor: false, from: new Vector3(), to: new Vector3(), where: null };
  }
  private start(kind: Kind, at: Vector3, tint: Color, size: number, life: number) {
    const s = this.spare[kind].pop() ?? this.make(kind);
    s.mesh.position.copy(at);
    s.mesh.material.color.copy(s.tint.copy(tint));
    s.size = size;
    s.left = s.life = life;
    this.scene.add(s.mesh);
    this.shorts.push(s);
    return s;
  }
  private step(s: Short, t: number, camera: Camera) {
    const { mesh, tint } = s, { color } = mesh.material;
    if (s.kind === "slash") {
      const open = 1 - (1 - Math.min(1, t * 3.2)) ** 3;
      mesh.quaternion.copy(camera.quaternion).multiply(LEAN);
      mesh.scale.set(s.size * open, s.size * 0.035 * (1 - t) ** 1.5 + 0.002, 1);
    } else if (s.kind === "ring") {
      mesh.quaternion.copy(s.onFloor ? FLAT : camera.quaternion);
      mesh.scale.setScalar(Math.max(0.01, s.size * (1 - (1 - t) ** 3)));
      color.copy(tint).multiplyScalar((1 - t) ** 2);
    } else {
      const now = s.where!(), points = mesh.geometry.attributes.position;
      if (now) s.to.copy(now);
      for (let i = 0; i < 4; i++) {
        const p = i < 2 ? s.from : s.to;
        points.setXYZ(i, p.x, p.y + (i % 2 ? 0.98 : 0.34), p.z);
      }
      points.needsUpdate = true;
      color.copy(tint).multiplyScalar((1 - t) ** 2 * 0.6);
    }
  }

  update(camera: Camera, dt: number) {
    let kept = 0;
    for (const s of this.shorts) {
      s.left -= dt;
      this.step(s, Math.min(1, 1 - s.left / s.life), camera);
      if (s.left > 0) this.shorts[kept++] = s;
      else {
        this.scene.remove(s.mesh);
        s.where = null;
        this.spare[s.kind].push(s);
      }
    }
    this.shorts.length = kept;
    if (this.flying) this.fly(dt);
    if (this.spotted) this.spots.count = 0;
    this.spotted = true;
    if (this.spots.count) this.spots.instanceMatrix.needsUpdate = true;
  }

  /** Nothing is going on any more. */
  clear() {
    for (const s of this.shorts) s.left = 0;
    for (const s of this.sparks) if (s.left > 0) s.left = 0;
  }

  private fly(dt: number) {
    this.flying = 0;
    for (let i = 0; i < SPARKS; i++) {
      const s = this.sparks[i];
      if (s.left <= -1) continue;
      s.left -= dt;
      if (s.left <= 0) {
        s.left = -1;
        this.grains.setMatrixAt(i, NONE);
        continue;
      }
      this.flying++;
      s.speed.y -= 9 * dt;
      s.speed.multiplyScalar(Math.exp(-2.4 * dt));
      s.at.addScaledVector(s.speed, dt);
      if (s.at.y < 0.02 && Math.abs(s.at.x) < 20 && Math.abs(s.at.z) < 20) {
        s.at.y = 0.02;
        s.speed.y *= -0.4;
      }
      const k = s.left / s.life;
      q.setFromUnitVectors(AHEAD, dir.copy(s.speed).normalize());
      this.grains.setMatrixAt(i, m.compose(s.at, q, size.set(0.022 * k, 0.022 * k, 0.05 + s.speed.length() * 0.018 * k)));
    }
    this.grains.visible = this.flying > 0;
    this.grains.instanceMatrix.needsUpdate = true;
  }
}
