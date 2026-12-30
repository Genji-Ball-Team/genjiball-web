// A game: you against 1 to 11 bots, by v1.3.3's free-for-all rules (GenjiBall-CE 1.3.3, src/core). step() runs one tick.
// It has no match clock: rounds go on until you leave.
import { Abilities, DEFLECT_TICKS } from "./abilities.ts";
import { BALL, deflectBall, flyBall, spawnBall, type Ball } from "./ball.ts";
import { Body, CENTRE, keepApart, type Wish } from "./body.ts";
import { Bot } from "./bot.ts";
import { Random, Rule, TICK, add, angle, sub, ticks, towards, type Vec } from "./math.ts";

export const MAX_BOTS = 11;
const FIRST_COUNTDOWN = 5, NEXT_COUNTDOWN = 2, WIN_PAUSE = 2;
const DUEL_SPOT: Vec = [15, 0, 0], DUEL_ROOT = 1.5;

export interface Buttons { deflect: boolean; dash: boolean }
export type Input = Wish & Buttons;
export type GameEvent =
  | { kind: "round" | "duel" | "spawn" }
  | { kind: "deflect" | "dash" | "swing"; player: Player; at: Vec }
  | { kind: "bounce"; at: Vec }
  | { kind: "skim"; at: Vec }
  | { kind: "out"; player: Player; by: Player | null; at: Vec }
  | { kind: "won"; player: Player };

export class Player {
  readonly abilities = new Abilities();
  readonly bot: Bot | null;
  alive = true;
  wins = 0;
  deflects = 0;
  /** Where it was before this tick. */
  from: Vec = [0, 0, 0];
  eyeFrom: Vec = [0, 0, 0];
  held: Vec | null = null; // the final duel holds both in place for a moment
  // v1's queue rules: a held button fires again as soon as it can
  readonly dashHeld = new Rule(0, false);
  readonly deflectHeld = new Rule(0, false);
  readonly last: Buttons = { deflect: false, dash: false };
  constructor(readonly id: number, readonly body: Body, isBot: boolean) {
    this.bot = isBot ? new Bot() : null;
  }
}

export class Game {
  readonly random: Random;
  readonly players: Player[] = [];
  readonly you: Player;
  ball: Ball | null = null;
  target: Player | null = null;
  countdown = FIRST_COUNTDOWN;
  counting = false;
  duel = false;
  rounds = 0;
  speed: number;
  /** The fastest ball you sent on. */
  fastest = 0;
  events: GameEvent[] = [];
  private lastHit: Player | null = null;
  private over = false;
  private tick = 0;
  private later: { at: number; run: () => void }[] = [];

  constructor(bots: number, readonly startSpeed: number, seed = Math.floor(Math.random() * 2 ** 31)) {
    this.random = new Random(seed);
    this.speed = startSpeed;
    for (let id = 0; id <= bots; id++) {
      const at = add(CENTRE, [this.random.int(-10, 10), 8, this.random.int(-10, 10)]);
      const middle = towards([at[0], 0, at[2]], [0, 0, 0]);
      this.players.push(new Player(id, new Body(at, middle[0] || middle[2] ? middle : [0, 0, 1]), id > 0));
    }
    this.you = this.players[0];
    this.startRound();
  }

  get living() { return this.players.filter((p) => p.alive); }
  others = (me: Player) => this.players.filter((p) => p.alive && p !== me);
  /** Who a deflect by `me` goes to: the one closest to where they look. */
  aimedAt(me: Player, facing = me.body.facing) {
    let best: Player | null = null, least = Infinity;
    for (const p of this.players) {
      if (!p.alive || p === me) continue;
      const off = angle(facing, sub(p.body.at, me.body.at));
      if (best && !(off < least)) continue;
      best = p;
      least = off;
    }
    return best;
  }

  step(input: Input | null) {
    this.tick++;
    this.events = [];
    for (const p of this.players) {
      p.from = [...p.body.at];
      p.eyeFrom = p.body.eye;
    }
    const { living } = this;
    for (const p of living) this.move(p, input);
    keepApart(living);
    this.moveBall();
    this.countDown();
    this.checkRound();
    if (!this.later.some((l) => l.at <= this.tick)) return;
    const due = this.later.filter((l) => l.at <= this.tick);
    this.later = this.later.filter((l) => l.at > this.tick);
    for (const l of due) l.run();
  }

  private move(p: Player, input: Input | null) {
    const { body, abilities: can } = p;
    const was = { dash: body.dashing, deflect: can.deflecting };
    let wish: Wish = { left: 0, forward: 0, facing: body.facing, crouch: false, jump: false }, dash = false, deflect = false;
    if (p.bot) {
      const plan = p.bot.think(this, p);
      [wish, dash] = [plan, plan.dash];
    } else if (input) {
      wish = input;
      dash = p.dashHeld.due(input.dash && !body.dashing && can.canDash) || (input.dash && !p.last.dash);
      deflect = p.deflectHeld.due(input.deflect && !body.dashing && !can.deflecting && can.canDeflect) || (input.deflect && !p.last.deflect);
      p.last.dash = input.dash;
      p.last.deflect = input.deflect;
    }
    const down = can.down;
    body.step(wish, can.step(body.dashing, dash && !down, deflect && !down), down);
    if (p.held) body.put(p.held);
    if (!was.dash && body.dashing) this.events.push({ kind: "dash", player: p, at: [...body.at] });
    if (!was.deflect && can.deflecting) this.events.push({ kind: "swing", player: p, at: body.eye });
  }

  // --- the ball ---

  private moveBall() {
    const { ball, target } = this;
    if (!ball || !target?.alive) return;
    const flight = flyBall(ball, target.eyeFrom, target.body.eye);
    for (const at of flight.bounces) this.events.push({ kind: "bounce", at });
    for (const at of flight.skims) this.events.push({ kind: "skim", at });
    if (flight.hit) this.reach(target, ball);
    this.speed = ball.speed;
  }

  private reach(p: Player, ball: Ball) {
    const { body, abilities: can } = p;
    if (p.bot) {
      if (ball.speed >= BALL.maxSpeed) return this.out(p, ball); // a bot never gets a ball at full speed
      if (!can.deflecting && can.canDeflect) {
        can.startDeflect();
        this.events.push({ kind: "swing", player: p, at: body.eye });
      }
    }
    if (!body.dashing && !can.deflecting) return this.out(p, ball);
    const next = this.aimedAt(p);
    if (body.dashing && can.knockDown()) body.stop();
    deflectBall(ball, body.facing);
    p.deflects++;
    if (p === this.you) this.fastest = Math.max(this.fastest, ball.speed);
    this.lastHit = p;
    this.target = next;
    this.events.push({ kind: "deflect", player: p, at: [...ball.at] });
  }

  private out(p: Player, ball: Ball) {
    p.alive = false;
    const by = this.lastHit !== p ? this.lastHit : null;
    by?.abilities.resetDash();
    this.events.push({ kind: "out", player: p, by, at: [...ball.at] });
    this.removeBall();
    if (this.living.length > 1) this.pickTarget();
  }
  private removeBall() {
    this.ball = this.lastHit = null;
    this.countdown = NEXT_COUNTDOWN;
  }
  private pickTarget() {
    this.target = this.random.pick(this.living) ?? null;
  }
  private countDown() {
    if (this.counting) this.countdown = Math.max(0, this.countdown - TICK);
    if (this.countdown > 0 || this.ball || !this.target?.alive) return;
    this.speed = Math.min(this.startSpeed, this.speed);
    this.ball = spawnBall(this.target.body.eye, this.speed);
    this.events.push({ kind: "spawn" });
  }

  // --- rounds ---

  private wait(seconds: number, run: () => void) {
    this.later.push({ at: this.tick + ticks(seconds), run });
  }

  private startRound() {
    this.pickTarget();
    this.wait(0.1, () => {
      this.over = false;
      this.counting = true;
      this.countdown = FIRST_COUNTDOWN;
      this.speed = this.startSpeed;
      this.events.push({ kind: "round" });
    });
  }

  private checkRound() {
    const { living } = this;
    if (living.length === 1 && !this.over) {
      const winner = living[0];
      this.over = true;
      this.duel = false;
      this.rounds++;
      winner.wins++;
      this.wait(0.25, () => {
        this.counting = false;
        this.events.push({ kind: "won", player: winner });
        this.wait(WIN_PAUSE, () => {
          for (const p of this.players) p.alive = true;
          this.startRound();
        });
      });
    } else if (living.length === 2 && !this.duel && !this.over) {
      this.duel = true;
      this.wait(TICK, () => this.startDuel(living));
    }
  }

  /** The last two are put on opposite sides and held for a moment. */
  private startDuel(two: Player[]) {
    if (this.ball) this.removeBall();
    this.pickTarget();
    this.wait(0.1, () => {
      this.counting = true;
      two.forEach((p, i) => {
        p.held = i ? add(CENTRE, DUEL_SPOT) : sub(CENTRE, DUEL_SPOT);
        p.body.put(p.held);
        p.body.root(DUEL_ROOT);
        p.body.facing = towards(p.held, CENTRE);
      });
      this.events.push({ kind: "duel" });
      this.wait(0.1, () => two.forEach((p) => (p.held = null)));
    });
  }
}
export const DEFLECT_SECONDS = DEFLECT_TICKS * TICK;
