// The extra abilities (v1.3.3's "custom abilities", src/features/abilities.opy), for people only: its bot has none. The fourth,
// "critical slash", is left out: the rule that speeds the ball up is switched off in v1.3.3, so it does nothing there.
import { wallAt } from "./ball.ts";
import type { Game, Player } from "./game.ts";
import { TICK, add, mul, ticks, towards } from "./math.ts";
import type { Rules } from "./rules.ts";

const JUMP = 25, REACH = 20;
/** Seconds until it works again. "Target" also turned the ball, or didn't. */
const WAIT = { jump: 10, blink: 10, turned: 20, kept: 15 };
/** After the key comes up: pressing again in this time leaves the ball's way as it is. */
const AGAIN = 0.15;

export class Power {
  /** Seconds to go. */
  wait = 0;
  /** What `wait` counts down from. */
  full = 10;
  private ready = false;
  private asked: "no" | "held" | "let go" = "no";
  private again = 0;
  constructor(readonly kind: Rules["ability"]) {}

  reset() {
    this.wait = 0;
  }
  private used(seconds: number) {
    this.wait = this.full = seconds;
    this.asked = "no";
    this.ready = false;
    return true;
  }
  /** Every tick you are in. True when it was used. */
  step(game: Game, me: Player, keys: { crouch: boolean; jump: boolean; power: boolean }): boolean {
    if (this.kind === "none") return false;
    this.wait = Math.max(0, this.wait - TICK);
    const { body } = me, was = this.ready;
    this.ready = false;
    if (this.kind === "target") return this.takeBall(game, me, keys.power);
    if (this.wait > 0) return false;
    if (this.kind === "jump") {
      // crouch and jump, or the ability's own key
      this.ready = body.grounded && body.crouching;
      if (!(was && keys.jump) && !(body.grounded && keys.power)) return false;
      body.push([0, 1, 0], JUMP, false);
      return this.used(WAIT.jump);
    }
    if (body.dashing || !keys.power) return false;
    // as far as you look, or up to the island
    const eye = body.eye, move = mul(body.facing, REACH), wall = wallAt(eye, move);
    body.at = add(eye, mul(move, wall ? wall.t : 1));
    body.grounded = false;
    me.eyeFrom = body.eye; // it passes through the ball
    return this.used(WAIT.blink);
  }
  /** You become the target, and the ball turns straight to you unless you press twice. */
  private takeBall(game: Game, me: Player, key: boolean) {
    const { ball } = game;
    if (this.asked === "no") {
      if (key && ball && game.target !== me && !this.wait) this.asked = "held";
      return false;
    }
    if (this.asked === "held") {
      if (key) return false;
      this.asked = "let go";
      this.again = ticks(AGAIN);
      return false;
    }
    if (--this.again > 0) return false;
    this.asked = "no";
    if (!ball) return false;
    game.target = me;
    if (key) return this.used(WAIT.kept);
    ball.dir = towards(ball.at, me.body.eye);
    return this.used(WAIT.turned);
  }
}
