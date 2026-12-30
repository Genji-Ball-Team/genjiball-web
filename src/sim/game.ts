// A game: you, your friends and bots, 12 at most, by v1.3.3's free-for-all rules (GenjiBall-CE 1.3.3, src/core) and settings
// (rules.ts). step() runs one tick. It has no match clock: rounds go on until you leave.
// Online (src/net) everyone moves in their own time: a tick takes whatever inputs of theirs came in. The ball flies in the
// time of the player it's after, so what they saw when they pressed is what happens.
import { Abilities } from "./abilities.ts";
import { deflectBall, flyBall, spawnBall, type Ball } from "./ball.ts";
import { Body, CENTRE, Pads, keepApart, type Wish } from "./body.ts";
import { Bot } from "./bot.ts";
import { DEFAULTS, type Rules } from "./rules.ts";
import { Orbit } from "./orbit.ts";
import { Power } from "./power.ts";
import { Random, Rule, TICK, add, angle, dist, mul, sub, ticks, towards, unit, type Vec } from "./math.ts";

export const MAX_BOTS = 11, MAX_PLAYERS = 12;
/** A ball that circles its target goes straight at it after 30 seconds, or after 5 when it is farther away than this.
 * v1.3.3 has nothing against it but "anti-orbit": there "Legacy+" can circle for good, and a bot can be circled for minutes. */
const ASTRAY = { metres: 20, near: 30, far: 5 };
/** How many degrees off a deflect may go to who the player saw in front of them, instead of who is there now. */
const SAW = 12;
const DUEL_SPOT: Vec = [15, 0, 0], DUEL_ROOT = 1.5;

export interface Buttons { deflect: boolean; dash: boolean }
export type Input = Wish & Buttons & {
  /** The ability's key is down. */
  power?: boolean;
  /** Online: the newest flight they had seen, and who a deflect would have gone to on their screen. */
  seen?: number;
  aim?: number;
};
export type GameEvent<P = Player> =
  | { kind: "round" | "duel" | "spawn" }
  | { kind: "deflect" | "dash" | "swing"; player: P; at: Vec }
  | { kind: "bounce" | "skim"; at: Vec }
  | { kind: "pad" | "power" | "sleep" | "left"; player: P; at: Vec }
  | { kind: "out"; player: P; by: P | null; at: Vec }
  | { kind: "won"; player: P };

/** Who a deflect by `me` goes to: the one closest to where they look. */
export function aimedAt<P extends { alive: boolean; body: { at: Vec } }>(players: readonly P[], me: P, facing: Vec) {
  let best: P | null = null, least = Infinity;
  for (const p of players) {
    if (!p.alive || p === me) continue;
    const off = angle(facing, sub(p.body.at, me.body.at));
    if (best && !(off < least)) continue;
    best = p;
    least = off;
  }
  return best;
}

export class Player {
  readonly abilities: Abilities;
  readonly pads: Pads;
  readonly orbit: Orbit;
  /** Their extra ability, if the rules give one. */
  readonly power: Power;
  bot: Bot | null;
  alive = true;
  /** An empty seat: whoever sat here left. */
  gone = false;
  wins = 0;
  deflects = 0;
  /** The fastest ball they sent on. */
  fastest = 0;
  /** From their last input. */
  seen = Infinity;
  aim = -1;
  /** Where it was before this tick. */
  from: Vec = [0, 0, 0];
  eyeFrom: Vec = [0, 0, 0];
  held: Vec | null = null; // the final duel holds both in place for a moment
  // v1's queue rules: a held button fires again as soon as it can
  readonly dashHeld = new Rule(0, false);
  readonly deflectHeld = new Rule(0, false);
  readonly last: Buttons = { deflect: false, dash: false };
  constructor(readonly id: number, readonly body: Body, isBot: boolean, rules: Rules) {
    this.abilities = new Abilities(rules);
    this.pads = new Pads(rules);
    this.orbit = new Orbit(rules);
    this.power = new Power(rules.ability);
    this.bot = isBot ? new Bot() : null;
  }
}

export class Game {
  readonly random: Random;
  readonly players: Player[] = [];
  readonly you: Player;
  readonly rules: Rules;
  ball: Ball | null = null;
  /** Goes up whenever the ball goes after someone else, or a new one appears. */
  flight = 0;
  /** Ticks it has flown since. */
  flown = 0;
  /** How many ticks the ball waits for its target to have seen it coming. */
  patience = 22;
  countdown: number;
  counting = false;
  duel = false;
  rounds = 0;
  speed: number;
  events: GameEvent[] = [];
  /** Who sent this ball on last. */
  lastHit: Player | null = null;
  astray = 0;
  private waited = 0;
  private after: Player | null = null;
  private over = false;
  /** Between a round being set up and its start. */
  private starting = false;
  private tick = 0;
  /** Happened between two ticks. */
  private news: GameEvent[] = [];
  private later: { at: number; run: () => void }[] = [];

  /** `seats`: with empty ones for people who may still come. */
  constructor(bots: number, readonly startSpeed: number, { rules = DEFAULTS, seed = Math.floor(Math.random() * 2 ** 31), you = 0, seats = 0 }: { rules?: Rules; seed?: number; you?: number; seats?: number } = {}) {
    this.rules = { ...rules };
    this.countdown = rules.countdown;
    this.random = new Random(seed);
    this.speed = startSpeed;
    for (let id = 0; id <= bots; id++) this.add(id !== you);
    while (this.players.length < seats) {
      const p = this.add(false);
      p.gone = true;
      p.alive = false;
    }
    this.you = this.players[you];
    this.startRound();
  }
  private add(isBot: boolean) {
    const at = this.somewhere(), middle = towards([at[0], 0, at[2]], [0, 0, 0]);
    const p = new Player(this.players.length, new Body(at, middle[0] || middle[2] ? middle : [0, 0, 1], this.rules), isBot, this.rules);
    this.players.push(p);
    return p;
  }

  get target() { return this.after; }
  set target(p: Player | null) {
    this.after = p;
    this.newFlight();
  }
  private newFlight() {
    this.flight++;
    this.waited = this.flown = 0;
  }
  get power() { return this.you.power; }
  get fastest() { return this.you.fastest; }

  // --- people coming and going ---

  /** Someone new: in a bot's place if there is one. They play from the next round on. */
  join(): Player | null {
    const { players } = this, p = players.findLast((q) => q.bot && !q.gone) ?? players.find((q) => q.gone) ?? (players.length < MAX_PLAYERS ? this.add(false) : null);
    if (!p) return null;
    p.bot = null;
    p.gone = false;
    p.wins = p.deflects = p.fastest = 0;
    this.sitOut(p);
    return p;
  }
  /** Someone left, and a bot takes over if there should be one. */
  leave(p: Player, bot: boolean) {
    p.bot = bot ? new Bot() : null;
    p.gone = !bot;
    p.seen = Infinity;
    p.aim = -1;
    p.wins = 0;
    this.sitOut(p);
  }
  private sitOut(p: Player) {
    p.alive = false;
    p.body.end();
    p.abilities.end();
    this.news.push({ kind: "left", player: p, at: [...p.body.at] });
    if (this.lastHit === p) this.lastHit = null;
    if (this.target !== p) return;
    this.removeBall();
    this.pickTarget();
  }

  private somewhere = () => add(CENTRE, [this.random.int(-10, 10), 8, this.random.int(-10, 10)]);
  get living() { return this.players.filter((p) => p.alive); }
  others = (me: Player) => this.players.filter((p) => p.alive && p !== me);
  aimedAt = (me: Player, facing = me.body.facing) => aimedAt(this.players, me, facing);

  step(input: Input | null) {
    this.advance((p) => (p === this.you ? [input] : NOTHING));
  }
  /** One tick. `inputs` has what a person did since the last one: one input as a rule, none when nothing came in, more to catch up. */
  advance(inputs: (p: Player) => readonly (Input | null)[]) {
    this.tick++;
    this.waited++;
    this.events = this.news;
    this.news = [];
    const todo = this.players.map((p) => (p.bot || !p.alive ? NOTHING : inputs(p))), most = todo.reduce((n, t) => Math.max(n, t.length), 1);
    for (let i = 0; i < most; i++) this.part((p) => (i < todo[p.id].length ? todo[p.id][i] : undefined));
    if (this.rules.antiOrbit) for (const p of this.living) {
      if (p.orbit.step(p.body.eye, this.ball, this.target === p, p.abilities.asleep)) this.putToSleep(p);
    }
    this.countDown();
    this.checkRound();
    if (!this.later.some((l) => l.at <= this.tick)) return;
    const due = this.later.filter((l) => l.at <= this.tick);
    this.later = this.later.filter((l) => l.at > this.tick);
    for (const l of due) l.run();
  }

  /** Everyone with an input moves, and the ball if it's after one of them. `undefined` is no input: they stay as they are. */
  protected part(inputOf: (p: Player) => Input | null | undefined) {
    const moves: Player[] = [];
    for (const p of this.players) {
      p.from = [...p.body.at];
      p.eyeFrom = p.body.eye;
      const input = inputOf(p);
      if (input === undefined) continue;
      if (!p.alive) p.abilities.step(false, false, false); // its cooldowns go on
      else {
        moves.push(p);
        this.move(p, input);
      }
    }
    keepApart(this.living);
    if (this.target && moves.includes(this.target)) this.moveBall();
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
      p.seen = input.seen ?? Infinity;
      p.aim = input.aim ?? -1;
      p.last.dash = input.dash;
      p.last.deflect = input.deflect;
    }
    const down = can.down;
    body.step(wish, can.step(body.dashing, dash && !down, deflect && !down, body.isRooted), down);
    if (p.held) body.put(p.held);
    const pad = this.counting ? p.pads.step(body, !down && !!(wish.hold ?? wish.jump)) : null;
    if (pad) this.events.push({ kind: "pad", player: p, at: pad });
    if (!p.bot && p.power.step(this, p, { crouch: wish.crouch, jump: wish.jump, power: !!input?.power && !down })) this.events.push({ kind: "power", player: p, at: [...body.at] });
    if (!was.dash && body.dashing) this.events.push({ kind: "dash", player: p, at: [...body.at] });
    if (!was.deflect && can.deflecting) this.events.push({ kind: "swing", player: p, at: body.eye });
  }

  // --- the ball ---

  protected moveBall() {
    const { ball, target } = this;
    if (!ball || !target?.alive || (target.seen < this.flight && this.waited < this.patience)) return;
    this.flown++;
    const flight = flyBall(ball, target.eyeFrom, target.body.eye, true, this.rules);
    for (const at of flight.bounces) this.events.push({ kind: "bounce", at });
    for (const at of flight.skims) this.events.push({ kind: "skim", at });
    this.astray += dist(ball.at, target.body.eye) > ASTRAY.metres ? 1 / ASTRAY.far : 1 / ASTRAY.near;
    if (flight.hit) this.astray = 0;
    if (this.astray * TICK >= 1) ball.dir = mul(towards(ball.at, target.body.eye), this.rules.motion === "astro" ? ball.speed : 1);
    if (flight.hit) this.reach(target, ball);
    this.speed = ball.speed;
  }

  private reach(p: Player, ball: Ball) {
    const { body, abilities: can } = p;
    if (p.bot) {
      if (ball.speed === this.rules.maxSpeed) return this.out(p, ball); // a bot never gets a ball at full speed
      if (!can.deflecting && can.canDeflect) {
        can.startDeflect();
        this.events.push({ kind: "swing", player: p, at: body.eye });
      }
    }
    if (!body.dashing && !can.deflecting) return this.out(p, ball);
    const next = this.goesTo(p);
    if (body.dashing && can.knockDown()) body.stop();
    deflectBall(ball, body.facing, this.rules);
    p.deflects++;
    p.fastest = Math.max(p.fastest, ball.speed);
    this.lastHit = p;
    this.target = next;
    this.events.push({ kind: "deflect", player: p, at: [...ball.at] });
  }

  /** Who a deflect goes to: who they saw there, if that is about right. */
  private goesTo(p: Player) {
    const next = this.aimedAt(p), saw = this.players[p.aim];
    if (!next || !saw?.alive || saw === p || saw === next) return next;
    const off = (q: Player) => angle(p.body.facing, sub(q.body.at, p.body.at));
    return off(saw) <= off(next) + SAW ? saw : next;
  }

  protected out(p: Player, ball: Ball) {
    p.alive = false;
    p.body.end();
    p.abilities.end();
    const by = this.lastHit !== p ? this.lastHit : null;
    by?.abilities.resetDash();
    this.events.push({ kind: "out", player: p, by, at: [...ball.at] });
    if (this.rules.endless && this.living.length > 1) {
      // the ball flies on, at whoever it points to
      this.target = this.living.reduce((a, b) => (angle(ball.dir, towards(ball.at, b.body.at)) < angle(ball.dir, towards(ball.at, a.body.at)) ? b : a));
      return;
    }
    this.removeBall();
    if (this.living.length > 1) this.pickTarget();
  }
  private removeBall() {
    this.astray = 0;
    this.ball = this.lastHit = null;
    this.countdown = this.rules.respawn;
  }
  private pickTarget() {
    this.target = this.random.pick(this.living) ?? null;
  }
  private countDown() {
    if (this.counting) this.countdown = Math.max(0, this.countdown - TICK);
    if (this.countdown > 0 || this.ball || !this.target?.alive) return;
    this.speed = Math.min(this.startSpeed, this.speed);
    this.ball = spawnBall(this.target.body.eye, this.speed);
    this.newFlight();
    this.events.push({ kind: "spawn" });
  }

  private putToSleep(p: Player) {
    p.abilities.sleep(this.rules.orbitSleep);
    if (this.rules.orbitSleep && p.body.dashing) p.body.stop();
    p.body.push(add(unit(this.ball!.dir), [0, 1, 0]), 10, false);
    this.events.push({ kind: "sleep", player: p, at: [...p.body.at] });
  }

  // --- rounds ---

  private wait(seconds: number, run: () => void) {
    this.later.push({ at: this.tick + ticks(seconds), run });
  }

  private startRound() {
    this.pickTarget();
    this.starting = true;
    this.wait(0.1, () => {
      this.over = this.starting = false;
      this.counting = true;
      this.countdown = this.rules.countdown;
      for (const p of this.players) {
        p.pads.reset();
        p.orbit.reset();
        p.abilities.resetDash();
      }
      this.speed = Math.min(this.startSpeed, this.speed);
      this.events.push({ kind: "round" });
    });
  }

  private checkRound() {
    const { living } = this;
    if (living.length === 1 && !this.over) {
      this.rounds++;
      living[0].wins++;
      this.endRound(living[0]);
    } else if (living.length === 2 && !this.duel && !this.over && !this.rules.endless) {
      this.duel = true;
      this.wait(TICK, () => !this.over && this.startDuel(living));
    }
  }

  /** Without a winner it just starts over. */
  endRound(winner: Player | null = null) {
    if (this.over && !this.starting) return;
    this.over = true;
    this.duel = this.starting = false;
    // nothing of the old round still happens
    this.later = [];
    for (const p of this.players) p.held = null;
    if (!winner) {
      this.removeBall();
      this.target = null;
    }
    for (const p of this.players) p.power.reset();
    this.wait(0.25, () => {
      this.counting = false;
      // unless they left, and someone else is in their place
      if (winner?.wins) this.events.push({ kind: "won", player: winner });
      this.wait(this.rules.winPause, () => {
        for (const p of this.players) {
          if (p.gone) continue;
          if (!p.alive && p.body.at[1] < -0.5) p.body.put(this.somewhere()); // out of the water
          p.alive = true;
        }
        this.startRound();
      });
    });
  }

  /** The last two are put on opposite sides and held for a moment. */
  private startDuel(two: Player[]) {
    if (this.ball) this.removeBall();
    this.pickTarget();
    for (const p of two) {
      p.power.reset();
      p.pads.reset();
    }
    this.wait(0.1, () => {
      if (this.over) return;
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

/** What a bot, or someone who is out, does in a tick. */
const NOTHING: readonly null[] = [null];
