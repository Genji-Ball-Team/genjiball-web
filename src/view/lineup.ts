// Behind the menu: you and the bots you picked, in front of the moon. Changing the speed sends the ball round at that speed.
import { MathUtils, Vector3, type PerspectiveCamera, type Scene } from "three";
import { MAX_BOTS } from "../sim/game.ts";
import type { BallView } from "./ball.ts";
import type { Effects } from "./effects.ts";
import { Fighter, type Motion } from "./fighter.ts";
import { colour } from "./theme.ts";

const LAPS = 3.2; // seconds the ball keeps going round after a change
const REST = new Vector3(1.5, 2.75, 6.2);

/** The bots stand behind you in rows of four, narrow enough to stay clear of the menu. */
const spot = (i: number) => {
  const row = Math.floor(i / 4), n = i % 4, side = n % 2 ? -1 : 1, out = Math.floor(n / 2) + 1;
  return new Vector3(side * (out * 1.25 - (row % 2) * 0.62) + 0.3, 0, 7.4 - row * 1.5 - out * 0.3);
};

export class Lineup {
  bots = 0;
  private all: { fighter: Fighter; motion: Motion; there: number }[] = [];
  private laps = 0;
  private turn = 0;
  private speed = 60;
  private at = REST.clone();
  private on = false;

  constructor(private scene: Scene, private ball: BallView, private effects: Effects) {
    for (let i = 0; i <= MAX_BOTS; i++) {
      const at = i ? spot(i - 1) : new Vector3(0, 0, 9);
      const facing = new Vector3(i ? Math.sin(i * 2.4) * 0.38 - at.x * 0.05 : 0.12, 0, 1).normalize();
      this.all.push({
        fighter: new Fighter(!i), there: 0,
        motion: { at, facing, velocity: new Vector3(), grounded: true, crouching: false, dashing: false, down: false, deflect: -1, chased: false },
      });
    }
  }
  show(on: boolean) {
    this.on = on;
    for (const { fighter } of this.all) {
      if (on) this.scene.add(fighter.group);
      else this.scene.remove(fighter.group);
    }
  }
  setSpeed(speed: number, lap: boolean) {
    this.speed = speed;
    if (lap) this.laps = LAPS;
  }

  update(camera: PerspectiveCamera, time: number, dt: number, still: boolean) {
    if (!this.on) return;
    this.all.forEach((one, i) => {
      const wanted = Number(i <= this.bots);
      if (wanted && !one.there && i) this.effects.ring(one.motion.at.clone().setY(0.03), colour("soft"), 0.9, 0.4, true);
      one.there = still ? wanted : MathUtils.clamp(one.there + (wanted ? dt : -dt) * 4.5, 0, 1);
      // Invisible children still have their bone matrices updated by Three.
      const { group } = one.fighter;
      if (!one.there) return group.removeFromParent();
      if (!group.parent) this.scene.add(group);
      one.motion.at.y = (1 - one.there) ** 2 * 1.2;
      one.motion.grounded = one.there === 1;
      one.fighter.update(one.motion, time + i * 1.7, dt);
      this.effects.spot(one.motion.at, 1.8, 0.75);
      one.fighter.group.scale.setScalar(Math.max(0.001, 1 - (1 - one.there) ** 3));
    });
    // a lap round everyone, at the real speed
    const before = this.at.clone(), radius = 4.6;
    if (this.laps > 0 && !still) {
      this.laps -= dt;
      this.turn += (this.speed / radius) * dt;
      const steps = this.at.distanceTo(REST) < 0.4;
      const to = new Vector3(1.4 + Math.sin(this.turn) * radius, 1.5 + Math.sin(this.turn * 0.5) * 0.4, 5.6 + Math.cos(this.turn) * radius * 0.62);
      this.at.lerp(to, steps ? 1 - Math.exp(-42 * dt) : 1);
    } else this.at.lerp(new Vector3(REST.x, REST.y + (still ? 0 : Math.sin(time * 1.6) * 0.07), REST.z), 1 - Math.exp(-7 * dt));
    this.ball.update(this.at, this.at.clone().sub(before).divideScalar(Math.max(dt, 0.001)), false, camera, time, dt);
    this.ball.mark.visible = false;
  }
}
