// A fighter: a swordsman under a hat that is the logo's disc. This file moves it: poses (poses.ts) are mixed by
// what the player is doing, arms and legs reach for their places, and feet stay where they were put down. The model itself
// is in model.ts.
import { AdditiveBlending, Color, DoubleSide, Euler, MathUtils, Matrix4, Mesh, Quaternion, RingGeometry, ShaderMaterial, Vector3 } from "three";
import { ISLAND } from "../sim/ball.ts";
import { Loose } from "./loose.ts";
import { Model, REST, type BoneName } from "./model.ts";
import { AIR, CROUCH, DASH, DOWN, FLOAT, READY, RUN, mix, type Pose } from "./poses.ts";
import { CUT_NORMAL } from "./solids.ts";
import { colour } from "./theme.ts";
import { SEA } from "./world.ts";

export interface Motion {
  at: Vector3; velocity: Vector3; facing: Vector3;
  grounded: boolean; crouching: boolean; dashing: boolean; down: boolean;
  /** 0 to 1 through a deflect, or -1. */
  deflect: number;
  /** The ball is after this one. */
  chased: boolean;
}

// --- small helpers ---

const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);
const smooth = (t: number) => t * t * (3 - 2 * t);
const part = (t: number, from: number, to: number) => MathUtils.clamp((t - from) / (to - from), 0, 1);
const turned = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const UP = new Vector3(0, 1, 0), AHEAD = new Vector3(0, 0, 1);
const euler = new Euler(), spare = new Quaternion(), basis = new Matrix4();
const runLocal = new Vector3(), homeLocal = new Vector3(), hinge = new Vector3();
const right = new Vector3(), left = new Vector3(), along = new Vector3(), hold = new Vector3();
const turn = new Quaternion(), leftTurn = new Quaternion();
const idle = colour("edge", 0.5), flash = colour("fg", 1.9), danger = colour("down"), pulse = danger.clone();
const [ax, ay, az, reach, bendTo] = Array.from({ length: 5 }, () => new Vector3());
/** Turned by `yaw` first, then leaned ahead and to the side as seen from the hips. */
const leaned = (q: Quaternion, ahead: number, yaw: number, sideways: number) =>
  q.setFromEuler(euler.set(ahead, 0, sideways)).multiply(spare.setFromAxisAngle(UP, yaw));
/** The rotation with `y` as its up axis and x as close to `x` as it goes. */
const facingAlong = (q: Quaternion, x: Vector3, y: Vector3) => {
  az.crossVectors(x, y).normalize();
  return q.setFromRotationMatrix(basis.makeBasis(ax.crossVectors(y, az), y, az));
};

const offset = (bone: BoneName, from: BoneName) => REST[bone].clone().sub(REST[from]);
const SIDES = [
  { name: "L", side: 1, shoulder: offset("armL", "chest"), hip: offset("thighL", "pelvis") },
  { name: "R", side: -1, shoulder: offset("armR", "chest"), hip: offset("thighR", "pelvis") },
] as const;
const UPPER_ARM = REST.armL.y - REST.foreL.y, FOREARM = REST.foreL.y - REST.handL.y;
const THIGH = REST.thighL.y - REST.shinL.y, SHIN = REST.shinL.y - REST.footL.y;
const PALM = new Vector3(0, REST.sword.y - REST.handR.y, 0);
/** The middle of the left hand on the grip, and on the sheath as seen from the hips. */
const SECOND_HAND = -0.1, SHEATH = new Vector3(0.004, -0.018, -0.045), SHEATH_ALONG = new Vector3(-0.1, 0.4, 0.9).normalize();

// --- the swing: one cut in the plane of the logo's cut, from low on the sword side to high on the other ---

const ACROSS = new Vector3(CUT_NORMAL.y, -CUT_NORMAL.x, 0);
/** The plane rises a little ahead, so that the sweep is wide open to a camera behind and above. */
const INTO = AHEAD.clone().addScaledVector(CUT_NORMAL, 0.3).normalize();
const FROM = -2.25, TO = 2.05;
/** The blade's angle in that plane through a swing (0 to 1) and the way back (1 to 2): 0 is straight ahead. */
const swingAngle = (t: number) => {
  if (t < 0.1) return FROM - 0.18 * smooth(t / 0.1);
  if (t < 0.52) return MathUtils.lerp(FROM - 0.18, TO, 1 - (1 - part(t, 0.1, 0.52)) ** 2.4);
  return t < 1 ? TO + 0.12 * part(t, 0.52, 1) : MathUtils.lerp(TO + 0.12, FROM, smooth(t - 1));
};
const inPlane = (v: Vector3, angle: number, length: number) => v.copy(ACROSS).multiplyScalar(Math.sin(angle) * length).addScaledVector(INTO, Math.cos(angle) * length);
const SWEEP = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(ACROSS, INTO, ACROSS.clone().cross(INTO))), LEVEL = new Quaternion();
const ARC = { inner: 0.62, outer: 1.2 };
/** The light the blade leaves behind. */
const swingArc = (tint: Color) => {
  const mesh = new Mesh(new RingGeometry(ARC.inner, ARC.outer, 72, 1), new ShaderMaterial({
    uniforms: { tint: { value: tint }, head: { value: 0 }, power: { value: 0 } },
    transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
    vertexShader: `varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `varying vec2 p; uniform vec3 tint; uniform float head; uniform float power;
      void main() {
        float behind = head - atan(p.x, p.y), r = (length(p) - ${ARC.inner}) / ${(ARC.outer - ARC.inner).toFixed(2)};
        float a = step(0., behind) * smoothstep(1.9, 0., behind);
        gl_FragColor = vec4(tint * a * a * smoothstep(.1, 1., r) * smoothstep(1., .96, r) * power, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  return mesh;
};

interface Foot { at: Vector3; from: Vector3; world: Vector3; held: boolean; step: number; pitch: number; yaw: number }

export class Fighter {
  private model: Model;
  private sides;
  private arc: ReturnType<typeof swingArc>;
  private pose = { ...READY };
  private weight = { run: 0, crouch: 0, air: 0, dash: 0, float: 0, down: 0 };
  private yaw = 0;
  private lean = new Vector3();
  private hipTurn = 0;
  private stride = 0;
  private swing = -1;
  private feet: Foot[] = SIDES.map(() => ({ at: new Vector3(), from: new Vector3(), world: new Vector3(), held: false, step: 1, pitch: 0, yaw: 0 }));
  private blade = new Quaternion();
  private cloth = { at: new Vector3(), speed: new Vector3() };
  private was = new Vector3(0, -999, 0);
  private headless = false;
  private pop = 1;
  /** Seconds since it was cut in two, or -1. */
  private fallen = -1;
  private pieces = [new Loose(0.3), new Loose(0.34), new Loose(0.35)]; // upper half, lower half, sword
  private middles = [new Vector3(), new Vector3(), new Vector3()];
  /** How the sword was held when it happened. */
  private held = { at: new Vector3(), turn: new Quaternion() };

  constructor(you: boolean) {
    this.model = new Model(you);
    const { bones } = this.model;
    this.sides = SIDES.map(({ name, side, hip, shoulder }) => ({
      side, hip, shoulder, foot: bones[`foot${name}`], thigh: bones[`thigh${name}`], shin: bones[`shin${name}`],
      upper: bones[`arm${name}`], fore: bones[`fore${name}`], hand: bones[`hand${name}`], cap: bones[`shoulder${name}`],
    }));
    this.arc = swingArc(colour(you ? "green" : "fg"));
    this.group.add(this.arc);
  }
  get group() { return this.model.group; }
  dispose() {
    this.model.dispose();
    this.arc.geometry.dispose();
    this.arc.material.dispose();
  }
  /** Only the hands and the sword, in front of the eyes. */
  set firstPerson(on: boolean) {
    this.headless = on && this.fallen < 0;
    this.model.armsOnly = this.headless;
  }

  update(m: Motion, time: number, dt: number) {
    if (this.fallen >= 0) return this.drop(dt);
    const { group } = this, { bones } = this.model;
    this.pop = Math.min(1, this.pop + dt * 4);
    group.scale.setScalar(1 - (1 - this.pop) ** 3);
    const jumped = this.was.distanceTo(m.at) > 6;
    this.was.copy(m.at);
    group.position.copy(m.at);
    const yaw = Math.atan2(m.facing.x, m.facing.z), pitch = Math.asin(MathUtils.clamp(m.facing.y, -1, 1));
    this.yaw += turned(this.yaw, yaw) * (this.headless || jumped ? 1 : ease(24, dt));
    group.rotation.y = this.yaw;

    // how it moves, as it feels it: x left, z ahead
    const run = runLocal.set(m.velocity.x, 0, m.velocity.z).applyAxisAngle(UP, -this.yaw), speed = run.length();
    const floating = m.at.y < -0.03 && m.at.y > -1.3 && Math.max(Math.abs(m.at.x), Math.abs(m.at.z)) > ISLAND - 0.6;
    const standing = m.grounded && !floating, w = this.weight;
    const to = (from: number, on: boolean | number, rate: number) => from + (Number(on) - from) * (jumped ? 1 : ease(rate, dt));
    w.run = to(w.run, standing && !m.dashing ? Math.min(1, speed / 8) : 0, 11);
    w.crouch = to(w.crouch, m.crouching, 15);
    w.air = to(w.air, !m.grounded && !m.dashing, 13);
    w.dash = to(w.dash, m.dashing, 30);
    w.float = to(w.float, floating && !m.dashing, 9);
    w.down = to(w.down, m.down, 13);
    const p = Object.assign(this.pose, READY);
    mix(p, RUN, w.run);
    mix(p, CROUCH, w.crouch * (1 - w.run * 0.5));
    mix(p, AIR, w.air);
    mix(p, FLOAT, w.float);
    mix(p, DASH, w.dash);
    mix(p, DOWN, w.down);

    // the hips turn to where it runs, or away from there when it backs off
    const way = speed > 0.5 && standing ? Math.atan2(run.x, run.z) : 0, back = Math.abs(way) > 1.9;
    this.hipTurn += (MathUtils.clamp(back ? turned(Math.PI, way) : way, -1, 1) * Math.min(1, speed / 4) - this.hipTurn) * ease(12, dt);
    this.lean.lerp(ax.copy(run).multiplyScalar(standing ? 0.03 : 0.012), jumped ? 1 : ease(9, dt));

    const cycle = MathUtils.lerp(0.78, 0.4, Math.min(1, speed / 11));
    this.stride = (this.stride + (standing ? dt / cycle : dt * 0.6)) % 1;
    const beat = this.stride * Math.PI * 2, breath = Math.sin(time * 1.9 + this.was.x);
    const s = this.swingOn(m.deflect, dt), cutting = s < 0 ? 0 : s < 1 ? part(s, 0, 0.08) : 1 - smooth(part(s, 1.45, 2));
    const wound = cutting ? Math.sin(MathUtils.clamp(swingAngle(s) * 0.7, -1.5, 1.5)) * cutting : 0;

    // --- hips, chest, head ---
    const { pelvis, chest, head } = bones, still = 1 - w.run;
    const hips = p.hips * (1 - cutting) + this.hipTurn + wound * 0.35;
    pelvis.position.set(this.lean.x * 0.12, p.y + Math.cos(beat * 2) * 0.026 * w.run + breath * 0.004 * still - Math.abs(wound) * 0.03, p.z + this.lean.z * 0.12 + cutting * 0.03);
    leaned(pelvis.quaternion, p.lean + this.lean.z * 0.9, hips + Math.sin(beat) * 0.16 * w.run, -this.lean.x * 0.8);
    this.put("chest", "pelvis");
    leaned(chest.quaternion, p.lean + p.bend + this.lean.z * 1.1 + breath * 0.012 * still, p.chest * (1 - cutting) + this.hipTurn * 0.35 + wound * 0.75 - Math.sin(beat) * 0.2 * w.run, -this.lean.x * 1.1);
    this.put("head", "chest");
    leaned(head.quaternion, -pitch * 0.6 + p.look + this.lean.z * 0.25 + p.bend * 0.2, 0, -this.lean.x * 0.4);
    // the sheath hangs from the belt, so it only leans with half of what the hips do
    this.put("sheath", "pelvis");
    leaned(bones.sheath.quaternion, (p.lean + this.lean.z * 0.9) * 0.35, hips, -this.lean.x * 0.4);
    if (this.headless) this.beforeEyes(m, pitch);

    this.placeLegs(m, run, speed, standing, cycle, jumped, dt);
    this.placeArms(p, s, cutting, beat, dt, jumped);
    this.placeCloth(m, hips, speed, jumped, dt);

    const light = m.chased ? pulse.copy(danger).multiplyScalar(2.1 + Math.sin(time * 16) * 0.5) : m.deflect >= 0 ? flash : idle;
    this.model.glow.value.lerp(light, ease(20, dt));
  }

  /** Puts a bone where it belongs on the one it hangs from. */
  private put(bone: BoneName, on: BoneName) {
    const { bones } = this.model;
    bones[bone].position.copy(REST[bone]).sub(REST[on]).applyQuaternion(bones[on].quaternion).add(bones[on].position);
  }
  /** Follows the deflect, and takes a moment longer to bring the blade back. */
  private swingOn(deflect: number, dt: number) {
    if (deflect >= 0) this.swing = deflect;
    else if (this.swing >= 0) this.swing = this.swing < 1 ? 1 : this.swing + dt / 0.34;
    if (this.swing >= 2) this.swing = -1;
    return this.swing;
  }

  private placeLegs(m: Motion, run: Vector3, speed: number, standing: boolean, cycle: number, jumped: boolean, dt: number) {
    const { bones } = this.model, { weight: w } = this, walking = standing && !m.dashing && !m.down && speed > 0.7;
    const down = Math.min(0.6, 0.6 / (speed * cycle + 0.01)), quick = jumped ? 1 : ease(m.dashing ? 30 : 17, dt);
    const hips = this.pose.hips * (1 - w.run) + this.hipTurn, wide = w.crouch * 0.05;
    for (let i = 0; i < SIDES.length; i++) {
      const { side, hip, foot: bone, thigh, shin } = this.sides[i];
      const foot = this.feet[i], home = homeLocal.set(side * (0.105 + wide), 0, side * (0.15 + wide)), yaw = i ? hips - 0.25 : hips * 0.3;
      home.lerp(ax.set(side * 0.07, 0, 0), w.run);
      let pitch = 0, aim = yaw;
      if (walking) {
        const t = (this.stride + i * 0.5) % 1;
        if (t < down) {
          // on the ground: it stays put while the body moves over it
          if (!foot.held) foot.world.copy(foot.at.copy(home).addScaledVector(run, (down * cycle) / 2)).applyAxisAngle(UP, this.yaw).add(m.at);
          foot.held = true;
          this.stay(foot, m);
          pitch = Math.max(0, t / down - 0.6) * 0.9 * w.run;
        } else {
          const s = (t - down) / (1 - down), high = Math.sin(Math.PI * s ** 0.75);
          if (foot.held) foot.from.copy(foot.at);
          foot.held = false;
          foot.at.lerpVectors(foot.from, ax.copy(home).addScaledVector(run, (down * cycle) / 2), smooth(s));
          foot.at.addScaledVector(run, -0.013 * Math.sin(Math.PI * Math.min(1, s * 2.2))); // pushes off
          foot.at.y = high * (0.07 + 0.24 * w.run * (1 - s * 0.5));
          pitch = (Math.sin(Math.PI * Math.min(1, s * 1.5)) * 1.15 - Math.max(0, s - 0.6) * 0.8) * Math.min(1, speed / 7) * (run.z < 0 ? 0.3 : 1);
        }
        foot.step = 1;
        aim = this.hipTurn;
      } else if (standing && !m.dashing && !m.down) {
        // standing: a foot only moves when it's too far from where it should be, one at a time
        const other = this.feet[1 - i];
        if (!foot.held && foot.step >= 1) {
          foot.step = jumped ? 1 : 0.3;
          foot.from.copy(foot.at);
          if (jumped) foot.at.copy(home);
        }
        if (foot.held) {
          this.stay(foot, m);
          if ((foot.at.distanceTo(home) > 0.1 || Math.abs(turned(foot.yaw, yaw)) > 0.5) && other.held) {
            foot.held = false;
            foot.step = 0;
            foot.from.copy(foot.at);
          }
        } else {
          foot.step = Math.min(1, foot.step + dt / 0.17);
          foot.at.lerpVectors(foot.from, home, smooth(foot.step));
          foot.at.y = Math.max(foot.from.y * (1 - foot.step), Math.sin(Math.PI * foot.step) * 0.07);
          if (foot.step >= 1) {
            foot.held = true;
            foot.world.copy(foot.at.copy(home)).applyAxisAngle(UP, this.yaw).add(m.at);
          }
        }
        if (foot.held) aim = foot.yaw;
      } else {
        foot.held = false;
        foot.step = 1;
        const kick = Math.sin(this.stride * Math.PI * 2 + i * Math.PI);
        if (m.down) {
          ax.set(side * 0.13, i ? 0.05 : 0, i ? -0.4 : 0.2);
          pitch = i ? 1.15 : 0;
        } else if (m.dashing) {
          ax.set(side * 0.08, i ? 0.36 : 0.12, i ? -0.62 : -0.34);
          pitch = i ? 1.35 : 0.7;
        } else if (w.float > 0.4) {
          ax.set(side * 0.13, 0.03 + kick * 0.05, 0.04 * side + kick * 0.05);
          pitch = 0.75;
        } else {
          const rising = MathUtils.clamp(m.velocity.y / 10, -1, 1);
          ax.set(side * 0.1, i ? 0.14 : 0.3 + rising * 0.06, i ? -0.28 - rising * 0.06 : 0.14).addScaledVector(this.lean, -0.3);
          pitch = i ? 1.05 : 0.35 + rising * 0.2;
        }
        foot.at.lerp(ax, quick);
      }
      foot.pitch += (pitch - foot.pitch) * (jumped ? 1 : ease(26, dt));
      foot.yaw += turned(foot.yaw, aim) * (jumped ? 1 : ease(18, dt));

      bone.quaternion.setFromAxisAngle(UP, foot.yaw).multiply(spare.setFromAxisAngle(ax.set(1, 0, 0), foot.pitch));
      // the toes stay on the ground when the heel comes up
      const heel = foot.held || m.down ? Math.sin(foot.pitch) * 0.13 : 0;
      bone.position.set(foot.at.x, foot.at.y + REST.footL.y + heel, foot.at.z);
      thigh.position.copy(hip).applyQuaternion(bones.pelvis.quaternion).add(bones.pelvis.position);
      bendTo.set(side * 0.22, 0.12, 1).applyAxisAngle(UP, foot.yaw * 0.6 + hips * 0.4);
      this.limb(thigh.position, bone.position, THIGH, SHIN, bendTo, 1, thigh.quaternion, shin.position, shin.quaternion);
    }
  }
  /** Where a foot on the ground is now, never further away than the leg is long. */
  private stay(foot: Foot, m: Motion) {
    foot.at.copy(foot.world).sub(m.at).applyAxisAngle(UP, -this.yaw).setY(0);
    const far = Math.hypot(foot.at.x, foot.at.z);
    if (far > 0.45) foot.at.multiplyScalar(0.45 / far);
  }

  private placeArms(p: Pose, s: number, cutting: number, beat: number, dt: number, jumped: boolean) {
    const { bones } = this.model, { chest, sheath: scabbard, sword } = bones, { run } = this.weight, near = this.headless;
    // the sword hand first, then the blade, then the other hand
    right.set(p.rx, p.ry, p.rz - Math.sin(beat) * 0.03 * run);
    along.set(p.bx, p.by, p.bz).normalize();
    if (near) {
      right.set(-0.15, 0.33 + Math.sin(beat * 2) * 0.006 * run, 0.42);
      along.set(0.09, 0.1, 0.99).normalize().applyQuaternion(chest.quaternion);
    }
    right.applyQuaternion(chest.quaternion).add(chest.position);
    hold.subVectors(right, bones.armR.position);
    const angle = s < 0 ? 0 : swingAngle(s);
    if (cutting) {
      // the hand leads and the blade follows; in first person it all turns with the view
      const view = near ? chest.quaternion : LEVEL, pivot = new Vector3(-0.05, near ? 0.26 : 0.13, near ? 0.16 : 0.06).applyQuaternion(view).add(chest.position).setX(-0.05);
      const hand = inPlane(new Vector3(), MathUtils.clamp(angle * 0.72 + 0.25, -1.9, 1.75), 0.36).applyQuaternion(view).add(pivot);
      right.lerp(hand, cutting);
      along.lerp(inPlane(ax, angle, 1).applyQuaternion(view), cutting).normalize();
      hold.lerp(inPlane(ax, angle + Math.PI / 2, 0.4).applyQuaternion(view), cutting);
      this.arc.position.copy(pivot);
      this.arc.quaternion.copy(view).multiply(SWEEP);
    }
    this.arc.visible = s >= 0 && s < 1;
    this.arc.material.uniforms.head.value = angle;
    this.arc.material.uniforms.power.value = 1.5 * (1 - part(s, 0.4, 0.95)) * part(s, 0.1, 0.2);
    // the edge looks where the arm points
    ay.copy(hold).addScaledVector(along, -hold.dot(along)).normalize().negate();
    turn.setFromRotationMatrix(basis.makeBasis(ax.crossVectors(ay, along), ay, along));
    this.blade.slerp(turn, jumped || cutting === 1 ? 1 : ease(near ? 40 : 24, dt));
    this.arm(1, right, this.blade);
    sword.quaternion.copy(this.blade);
    sword.position.copy(PALM).applyQuaternion(this.blade).add(bones.handR.position);

    left.set(p.lx, p.ly, p.lz + Math.sin(beat) * 0.2 * run).applyQuaternion(chest.quaternion).add(chest.position);
    leftTurn.copy(chest.quaternion).multiply(spare.setFromAxisAngle(ax.set(1, 0, 0), -0.7));
    const grip = near ? 1 - cutting : p.grip * (1 - cutting), sheath = near ? 0 : p.sheath * (1 - cutting);
    if (cutting) left.lerp(ax.set(0.3, near ? -0.3 : -0.02, -0.2).applyQuaternion(chest.quaternion).add(chest.position), cutting);
    if (sheath) {
      left.lerp(ax.copy(SHEATH).applyQuaternion(scabbard.quaternion).add(scabbard.position), sheath);
      ay.copy(UP).addScaledVector(SHEATH_ALONG, -SHEATH_ALONG.y).normalize();
      turn.setFromRotationMatrix(basis.makeBasis(ax.crossVectors(ay, SHEATH_ALONG), ay, SHEATH_ALONG)).premultiply(scabbard.quaternion);
      leftTurn.slerp(turn, sheath);
    }
    if (grip) {
      left.lerp(ax.set(0, 0, SECOND_HAND).applyQuaternion(this.blade).add(sword.position), grip);
      leftTurn.slerp(this.blade, grip);
    }
    this.arm(0, left, leftTurn);
  }
  /** Reaches with an arm so that the palm is at `palm`. */
  private arm(i: number, palm: Vector3, turn: Quaternion) {
    const { bones } = this.model, { side, shoulder, upper, fore, hand, cap } = this.sides[i];
    upper.position.copy(shoulder).applyQuaternion(bones.chest.quaternion).add(bones.chest.position);
    hand.position.copy(PALM).applyQuaternion(turn).negate().add(palm);
    bendTo.set(side * 0.55, -0.5, -1).applyQuaternion(bones.chest.quaternion);
    this.limb(upper.position, hand.position, UPPER_ARM, FOREARM, bendTo, -1, upper.quaternion, fore.position, fore.quaternion);
    hand.quaternion.copy(turn);
    // the forearm takes half of the wrist's twist
    ax.set(1, 0, 0).applyQuaternion(turn);
    ay.set(0, 1, 0).applyQuaternion(fore.quaternion);
    if (ax.addScaledVector(ay, -ax.dot(ay)).lengthSq() > 0.05) fore.quaternion.slerp(facingAlong(spare, ax, ay), 0.5);
    cap.position.copy(upper.position);
    cap.quaternion.copy(bones.chest.quaternion).slerp(upper.quaternion, 0.45);
  }
  /** Two bones from `root` to `end`, bent towards `pole`. `end` comes closer when it's out of reach. */
  private limb(root: Vector3, end: Vector3, a: number, b: number, pole: Vector3, way: 1 | -1, first: Quaternion, joint: Vector3, second: Quaternion) {
    reach.copy(end).sub(root);
    const far = MathUtils.clamp(reach.length(), 0.12, (a + b) * 0.998);
    reach.normalize();
    end.copy(root).addScaledVector(reach, far);
    const out = pole.addScaledVector(reach, -pole.dot(reach)).normalize(), along = (a * a - b * b + far * far) / (2 * far);
    joint.copy(root).addScaledVector(reach, along).addScaledVector(out, Math.sqrt(Math.max(0, a * a - along * along)));
    hinge.crossVectors(out, reach).multiplyScalar(way);
    facingAlong(first, hinge, ay.copy(root).sub(joint).normalize());
    facingAlong(second, hinge, ay.copy(joint).sub(end).normalize());
  }
  /** In first person the arms hang from the eyes. */
  private beforeEyes(m: Motion, pitch: number) {
    const { chest } = this.model.bones;
    chest.quaternion.setFromAxisAngle(ax.set(1, 0, 0), -pitch);
    chest.position.set(0, -0.56, -0.02).applyQuaternion(chest.quaternion);
    chest.position.y += m.crouching ? 0.84 : 1.2;
  }

  /** The panel at the hip swings behind the body's movement. */
  private placeCloth(m: Motion, hips: number, speed: number, jumped: boolean, dt: number) {
    const { bones } = this.model, { at, speed: v } = this.cloth, step = Math.min(dt, 0.033);
    const drag = ax.copy(m.velocity).multiplyScalar(speed > 14 ? 0.045 : 0.075).applyAxisAngle(UP, -this.yaw), swing = ay.set(MathUtils.clamp(drag.z, -0.25, 1.15), 0, MathUtils.clamp(-drag.x, -0.5, 0.12));
    if (!m.grounded) swing.x += MathUtils.clamp(-m.velocity.y * 0.05, -0.3, 0.7);
    if (jumped) {
      at.copy(swing);
      v.set(0, 0, 0);
    }
    v.addScaledVector(swing.sub(at), 130 * step).multiplyScalar(Math.exp(-11 * step));
    at.addScaledVector(v, step);
    this.put("clothA", "pelvis");
    leaned(bones.clothA.quaternion, at.x * 0.7 + this.pose.lean * 0.35, hips, at.z);
    this.put("clothB", "clothA");
    leaned(bones.clothB.quaternion, at.x * 1.15 + v.x * 0.03, hips, at.z * 1.2);
  }

  // --- out ---

  /** Cut in two along the logo's cut: the halves slide off each other and fall, and burn away from the cut. */
  fall(push: Vector3) {
    this.firstPerson = false;
    this.fallen = 0;
    this.arc.visible = false;
    const { bones } = this.model, at = (...list: BoneName[]) => list.map((name) => bones[name].position);
    const point = bones.chest.position.clone().lerp(bones.head.position, 0.25), local = push.clone().applyAxisAngle(UP, -this.yaw).clampLength(0, 5);
    this.model.split(CUT_NORMAL, point);
    this.model.inside.value.copy(colour("down", 2.2));
    const grip = this.held.at.copy(bones.sword.position), tip = ax.set(0, 0, 0.85).applyQuaternion(this.held.turn.copy(bones.sword.quaternion)).add(grip).clone();
    const [upper, lower, sword] = this.pieces, [a, b, c] = this.middles;
    a.copy(bones.head.position).lerp(point, 0.4);
    b.copy(bones.pelvis.position);
    c.copy(grip).lerp(tip, 0.3);
    const rim = [0, 1, 2, 3].map((k) => ax.set(Math.sin(k * 1.57) * 0.24, 0.15, Math.cos(k * 1.57) * 0.24).applyQuaternion(bones.head.quaternion).add(bones.head.position).clone());
    upper.start(a, [...rim, ...at("armL", "foreL", "handL", "foreR", "handR"), point]);
    lower.start(b, [...at("footL", "footR", "shinL", "shinR"), point, ax.copy(b).setZ(b.z - 0.12).clone(), ax.copy(b).setZ(b.z + 0.12).clone()]);
    sword.start(c, [grip, tip]);
    const slide = ACROSS.clone().multiplyScalar(-1.5), wild = () => Math.random() - 0.5;
    upper.speed.copy(local).multiplyScalar(0.55).add(slide).setY(1.9);
    upper.spin.set(local.z * 0.5, wild() * 2, 2.6 - local.x * 0.4);
    lower.speed.copy(local).multiplyScalar(0.18).addScaledVector(slide, -0.25);
    lower.spin.set(local.z * 0.3 + 0.3, wild(), -0.9 - local.x * 0.25);
    sword.speed.copy(local).multiplyScalar(0.4).add(ax.set(-1.2 + wild(), 4.2, wild()));
    sword.spin.set(7 + wild() * 5, wild() * 4, 5);
  }
  rise() {
    if (this.fallen < 0) return;
    this.fallen = this.swing = -1;
    this.pop = 0;
    this.was.y = -999;
    this.model.join();
    this.model.bones.sword.scale.setScalar(1);
    this.group.visible = true;
  }
  private drop(dt: number) {
    this.fallen += dt;
    this.group.visible = this.fallen < 1.6;
    if (!this.group.visible) return;
    const { group, model, pieces, middles } = this, { position: at } = group, t = this.fallen;
    const floor = (Math.max(Math.abs(at.x), Math.abs(at.z)) < ISLAND ? 0 : SEA) - at.y;
    for (const piece of pieces) piece.step(floor + 0.03, Math.min(dt, 0.033));
    pieces.slice(0, 2).forEach((piece, i) => piece.matrix(model.halves[i].piece.value, middles[i]));
    // the sword is drawn with the upper half but flies on its own
    const { sword } = model.bones, own = pieces[2].matrix(new Matrix4(), middles[2]).multiply(basis.compose(this.held.at, this.held.turn, ax.set(1, 1, 1)));
    own.premultiply(basis.copy(model.halves[0].piece.value).invert()).decompose(sword.position, sword.quaternion, ax);
    sword.scale.setScalar(1 - smooth(part(t, 1.25, 1.55)));
    const gone = part(t, 0.75, 1.5);
    model.burnt.value = gone * gone * 1.05;
    model.inside.value.copy(colour("down", MathUtils.lerp(1.1, 2.4, Math.max(1 - t * 3, gone))));
    model.glow.value.lerp(colour("bg"), ease(3, dt));
    group.scale.setScalar(1);
  }
}
