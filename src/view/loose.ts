import { Matrix4, Quaternion, Vector3 } from "three";

const turn = new Quaternion(), back = new Matrix4(), one = new Vector3(1, 1, 1);

/** A loose piece: a rigid body that bounces on a few of its points. */
export class Loose {
  readonly at = new Vector3();
  readonly turn = new Quaternion();
  readonly speed = new Vector3();
  readonly spin = new Vector3();
  points: Vector3[] = [];
  constructor(private size: number) {}
  start(middle: Vector3, points: Vector3[]) {
    this.at.copy(middle);
    this.turn.identity();
    this.points = points.map((p) => p.clone().sub(middle));
  }
  /** The same at any frame rate: long frames are cut up, and rubbing along the floor counts by time. */
  step(floor: number, dt: number) {
    const parts = Math.ceil(dt * 120 - 0.01), rub = 1 - 0.65 ** ((dt / parts) * 60);
    for (let i = 0; i < parts; i++) this.move(floor, dt / parts, rub);
  }
  private move(floor: number, dt: number, rub: number) {
    this.speed.y -= 15 * dt;
    this.at.addScaledVector(this.speed, dt);
    this.turn.premultiply(turn.set(this.spin.x * dt * 0.5, this.spin.y * dt * 0.5, this.spin.z * dt * 0.5, 1)).normalize();
    const arm = new Vector3(), push = new Vector3(), heavy = this.size ** 2;
    let deep = 0;
    for (const p of this.points) {
      arm.copy(p).applyQuaternion(this.turn);
      const under = floor - this.at.y - arm.y;
      if (under <= 0) continue;
      deep = Math.max(deep, under);
      const fast = push.copy(this.spin).cross(arm).add(this.speed);
      if (fast.y > 0) continue;
      push.set(-fast.x * rub, -fast.y * 1.25, -fast.z * rub).divideScalar(1 + (arm.x ** 2 + arm.z ** 2) / heavy);
      this.speed.add(push);
      this.spin.addScaledVector(arm.cross(push), 1 / heavy);
    }
    this.at.y += deep;
    if (deep) this.spin.multiplyScalar(Math.exp(-5 * dt));
  }
  matrix = (into: Matrix4, middle: Vector3) => into.compose(this.at, this.turn, one).multiply(back.makeTranslation(-middle.x, -middle.y, -middle.z));
}
