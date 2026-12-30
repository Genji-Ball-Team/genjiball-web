// The bot: v1.3.3's practice bot (GenjiBall-CE 1.3.3, src/features/bot-zbozo.opy), rule by rule, one brain per bot. It plays
// a normal player: same movement, same deflect and dash. Its odd habits are the original's and are kept on purpose:
//  - it walks "towards the target" with a world direction read as its own left and forward;
//  - 8 out of 9 times it deflects in a random direction;
//  - it only deflects when the ball touches it (game.ts), so it goes down when its deflect is still locked.
// Left out: where it looks during a "ghost dash", since v1.3.3 asks for the facing direction of a vector instead of a player.
// It was never compared with a recording. How wide its "in view" is (VIEW) is a guess.
import type { Wish } from "./body.ts";
import type { Game, Player } from "./game.ts";
import { Rule, angle, dist, flat, fromAngles, isZero, mix, cross, dot, mul, ticks, towards, turn, unit, yawOf, type Vec } from "./math.ts";

const VIEW = 15;
const EDGE = 18;
const FACE = 1000 * 0.016, SNAP = 10000 * 0.016; // degrees a tick

export class Bot {
  private look: { dir?: Vec; ball?: boolean; rate: number } = { rate: 0 };
  private walk: { world?: Vec; own?: Vec; pace: number } = { pace: 0 };
  private aim: "idle" | "dodge" | "wait" | "rest" = "idle";
  private aimRest = 0;
  private walkRest = 0;
  private jumpRest = 0;
  private jumpAgain = 0;
  private hopping = false;
  private counter: "idle" | "watch" | "hold" = "idle";
  private counterRest = 0;
  private deflectFor = 0;
  private wantsDash = false;
  private follows = false; // "ghost dash": dash after a ball sent straight back
  private following = false;
  private facesBall = new Rule(0, false);
  private flails = new Rule(0.3);
  private starts = new Rule(0, false);

  /** This tick's wishes, before anyone moves. */
  think(game: Game, me: Player): Wish & { dash: boolean } {
    const { body, abilities: can } = me, { ball, random } = game;
    const eye = body.eye, onMe = game.target === me;
    const near = !!ball && dist(eye, ball.at) <= ball.speed / 10;
    const free = !body.dashing && !can.deflecting && !can.down && !this.following;

    if (this.facesBall.due(!near && free)) this.look = { ball: true, rate: FACE };
    this.pickAim(game, me, near && onMe && free);
    this.pickWalk(game, me);
    const jump = this.pickJump(game);
    if (this.flails.due(near && !this.following && !can.canDash)) {
      body.facing = randomWay(random);
      this.look = { dir: body.facing, rate: SNAP };
    }
    this.pickCounter(game, me);
    if (this.starts.due(this.follows && !!ball)) this.following = true;

    let dash = false;
    this.deflectFor = can.deflecting ? this.deflectFor + 1 : 0;
    if (this.deflectFor === ticks(game.rules.window) && (this.wantsDash || this.follows)) {
      dash = true;
      this.wantsDash = this.follows = this.following = false;
    }
    return { ...this.steer(game, me), crouch: false, jump, dash };
  }

  private pickAim(game: Game, me: Player, start: boolean) {
    const { ball } = game, eye = me.body.eye;
    if (this.aim === "idle") {
      if (!start) return;
      const canDash = me.abilities.canDash;
      this.takeAim(game, me);
      this.aim = canDash ? "wait" : "dodge";
    } else if (this.aim === "dodge") {
      // aims again until nobody is in the way
      if (game.others(me).some((p) => angle(me.body.facing, towards(eye, p.body.eye)) <= VIEW)) this.takeAim(game, me);
      else this.aim = "wait";
    } else if (this.aim === "wait") {
      if (game.target === me) return;
      if (ball && game.target) {
        const comesBack = angle(mul(ball.dir, -1), towards(game.target.body.at, ball.at)) < 20;
        if (comesBack && dist(eye, ball.at) < ball.speed) this.follows = true;
      }
      this.aim = "rest";
      this.aimRest = ticks(0.3);
    } else if (--this.aimRest <= 0) this.aim = "idle";
  }
  private takeAim(game: Game, me: Player) {
    const { random } = game, eye = me.body.eye, others = game.others(me);
    let dir: Vec;
    if (me.abilities.canDash) {
      const at = random.int(0, 8) === 0 ? random.pick(others) : undefined;
      const off = game.speed < 80 ? 35 : 10;
      dir = at ? fromAngles(yawOf(towards(eye, at.body.eye)) + random.int(-off, off), random.int(-off, off)) : randomWay(random);
    } else {
      // no dash to save it: send the ball away from everyone
      const closest = others.sort((a, b) => angle(me.body.facing, towards(eye, a.body.eye)) - angle(me.body.facing, towards(eye, b.body.eye)))[0];
      const side = random.int(0, 1) ? random.int(45, 90) : random.int(-90, -45);
      dir = fromAngles((closest ? yawOf(towards(eye, closest.body.eye)) : 0) + side, random.int(-90, 90));
    }
    this.look = { dir, rate: SNAP };
  }

  private pickWalk(game: Game, me: Player) {
    if (--this.walkRest > 0) return;
    const { random, target } = game, at = me.body.at;
    if (Math.abs(at[0]) > EDGE || Math.abs(at[2]) > EDGE) {
      this.walk = { world: towards(at, [0, 0, 0]), pace: 1 };
      this.walkRest = ticks(random.real(1, 1.5));
      return;
    }
    const to: Vec = target && target !== me ? target.body.at : [random.real(-15, 15), 0, random.real(-15, 15)];
    this.walk = { own: towards(at, to), pace: 0.8 };
    this.walkRest = ticks(random.real(0.5, 3));
  }

  private pickJump({ ball, random }: Game) {
    const again = this.jumpAgain > 0 && --this.jumpAgain === 0;
    if (this.jumpRest > 0) {
      this.jumpRest--;
      return again;
    }
    this.hopping ||= !!ball;
    if (!this.hopping) return again;
    const twice = random.int(1, 2) === 2;
    this.jumpAgain = twice ? ticks(0.35) : 0;
    this.jumpRest = twice ? ticks(0.35) + ticks(random.int(5, 15)) : ticks(random.int(3, 7));
    return true;
  }

  /** When the ball is about to come straight back at it (or at the one it hit), it turns to the ball and dashes. */
  private pickCounter(game: Game, me: Player) {
    const { ball, target } = game;
    if (this.counter === "idle") {
      if (!ball || !me.abilities.deflecting || this.deflectFor) return;
      this.counter = "watch";
      this.counterRest = ticks(0.25);
    } else if (this.counter === "watch") {
      const busy = !!target && target !== me && (target.body.dashing || target.abilities.deflecting);
      if (--this.counterRest > 0 && !busy) return;
      this.counter = "idle";
      if (!ball || !target || (target !== me && !(busy && game.lastHit === me))) return;
      if (angle(ball.dir, towards(ball.at, target.body.eye)) >= 20) return;
      this.wantsDash = true;
      me.body.facing = towards(me.body.eye, ball.at);
      this.look = { dir: me.body.facing, rate: SNAP };
      this.counter = "hold";
      this.counterRest = ticks(1);
    } else if (--this.counterRest <= 0 || me.body.dashing) {
      this.wantsDash = false;
      this.counter = "idle";
    }
  }

  private steer(game: Game, me: Player): Pick<Wish, "left" | "forward" | "facing"> {
    const { body } = me;
    let want = this.look.dir;
    if (this.look.ball) {
      const ball: Vec = game.ball?.at ?? [0, -1, 0];
      want = towards(body.eye, game.target ? mix(ball, game.target.body.eye, 0.5) : ball);
    }
    const facing = want && !isZero(want) ? turn(body.facing, want, this.look.rate) : body.facing;
    const { world, own, pace } = this.walk;
    let left = own?.[0] ?? 0, forward = own?.[2] ?? 0;
    if (world) {
      const ahead = unit(flat(facing));
      left = dot(world, cross([0, 1, 0], ahead));
      forward = dot(world, ahead);
    }
    return { facing, left: left * pace, forward: forward * pace };
  }
}

function randomWay(random: Game["random"]): Vec {
  const v: Vec = [random.int(-360, 360), random.int(-360, 360), random.int(-360, 360)];
  return isZero(v) ? [0, 0, 1] : unit(v);
}
