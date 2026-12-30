// Someone else's game that you joined. You and a ball that's after you move here at once, by the same rules as at the host (`Mirror`),
// and the host's answers only correct that when something turned out differently. Everyone else, and a ball that's after them, is
// shown as the host had it a moment ago: `clock` runs evenly, just far enough behind that the next snapshot is always there.
import type { Abilities } from "../sim/abilities.ts";
import type { Ball } from "../sim/ball.ts";
import { Game, aimedAt, type GameEvent, type Input, type Player } from "../sim/game.ts";
import { TICK, add, clamp, dist, len, mix, mul, sub, unit, type Vec } from "../sim/math.ts";
import type { Rules } from "../sim/rules.ts";
import type { Actor } from "../view/show.ts";
import { BallShown, copyOf } from "./ball.ts";
import type { Fighting, Match } from "./match.ts";
import { MOST_INPUTS, NOBODY, readSnapshot, rounded, writeInputs, type Noted, type Snapshot } from "./protocol.ts";
import { setState } from "./state.ts";
import { Walk } from "./walk.ts";

/** How many of your own ticks are kept to compare. */
const PAST = 256;
/** Off by less than this is a rounding error, in metres. */
const CLOSE = 0.02, BALL_CLOSE = 0.1;
/** Someone this near may push you: they are a bit further on than you see, so then it may be off by more, unless the ball is after you. */
const BUMP = 1.7, BUMPED = 0.5;
/** Where you are fades to where you should be. More than this is a teleport. */
const LEFT = 0.85, TELEPORT = 3;
/** Ticks behind the newest snapshot: at least this, and at most. */
const BEHIND = 1, FARTHEST = 14;
/** The clock is set right this gently. */
const STEER = 0.05, HARDEST = 0.12;

const IDLE: Input = { left: 0, forward: 0, facing: [0, 0, 1], crouch: false, jump: false, hold: false, deflect: false, dash: false, power: false };
/** Only from here: you've seen them already. */
const OWN = new Set<GameEvent["kind"]>(["dash", "swing", "pad", "deflect"]);

/** Your part of the game: you and a ball that's after you. The others are only there to aim at and to bump into. */
class Mirror extends Game {
  /** The ball got you, as far as we know. The host has the last word. */
  hit = false;
  override patience = Infinity;
  play(input: Input) {
    this.events = [];
    this.part((p) => (p === this.you ? input : undefined));
    return this.events;
  }
  protected override out() {
    this.hit = true;
  }
  protected override moveBall() {
    if (!this.hit) super.moveBall();
  }
  chase(ball: Ball | null, flight: number) {
    this.target = ball && this.you;
    this.ball = ball;
    this.flight = flight;
    this.hit = false;
  }
}

/** One of the others, as drawn. */
interface Face extends Actor { gone: boolean; walk: Walk; /** How far they go in a tick. */ move: Vec; abilities: { down: boolean; times: Abilities["times"] }; body: { at: Vec; velocity: Vec; facing: Vec; grounded: boolean; crouching: boolean; dashing: boolean } }
interface Past { n: number; input: Input; at: Vec; velocity: Vec; deflectWait: number; dashWait: number; flight: number; ball: Vec | null }

/** Snapshots and events kept, about four seconds of them. */
const MOST = 250;

export class Guest implements Match {
  readonly players: (Actor & { gone: boolean })[];
  readonly you: Fighting;
  target: Actor | null = null;
  ball: { at: Vec } | null = null;
  speed = 0;
  counting = false;
  countdown = 0;
  rounds = 0;
  events: GameEvent<Actor>[] = [];
  /** Something came in: there is a game to show. */
  ready = false;
  /** Ticks since the host was heard. */
  silent = 0;
  /** Times something went differently than shown, for the tests. */
  fixes = 0;

  private mirror: Mirror;
  private me: Player;
  private faces: Face[];
  private off: Vec = [0, 0, 0];
  private shown: BallShown;
  private n = 0;
  private past: Past[] = [];
  private lost = true;
  private clock = 0;
  private best = -Infinity;
  private late = BEHIND;
  private snapshots: Snapshot[] = [];
  private newest: Snapshot | null = null;
  private heard = 0;
  private due: Noted[] = [];
  /** The last flight that came after you here, and one that's over. */
  private mine = -1;

  constructor(seat: number, seats: number, readonly rules: Rules, private send: (bytes: Uint8Array<ArrayBuffer>) => void) {
    const mirror = (this.mirror = new Mirror(seats - 1, 60, { rules, seed: 1, you: seat })), me = (this.me = mirror.you);
    mirror.chase(null, -1);
    this.shown = new BallShown(rules);
    this.faces = mirror.players.map(({ id }): Face => ({
      id, alive: false, gone: true, walk: new Walk(), move: [0, 0, 0], abilities: { down: false, times: me.abilities.times },
      body: { at: [0, 0, 0], velocity: [0, 0, 0], facing: [0, 0, 1], grounded: true, crouching: false, dashing: false },
    }));
    const guest = this;
    const body = {
      get at() { return add(me.body.at, guest.off); },
      get velocity() { return me.body.velocity; },
      get facing() { return me.body.facing; },
      get grounded() { return me.body.grounded; },
      get crouching() { return me.body.crouching; },
      get dashing() { return me.body.dashing; },
    };
    this.you = { id: seat, alive: false, gone: false, body, abilities: me.abilities, pads: me.pads, power: me.power, wins: 0, deflects: 0, fastest: 0 };
    this.players = this.faces.map((f) => (f.id === seat ? this.you : f));
    me.alive = false;
  }

  // --- what the host says ---

  receive(bytes: Uint8Array) {
    const s = readSnapshot(bytes);
    if (!s || (this.newest && s.tick <= this.newest.tick) || s.world.players.length !== this.players.length) return;
    this.silent = 0;
    this.newest = s;
    this.snapshots.push(s);
    // before there's a game to show, only the newest count
    if (this.snapshots.length > MOST) this.snapshots.shift();
    for (const e of s.events) if (e.tick > this.heard) this.hear(e);
    this.heard = s.tick;
    this.check(s);
  }
  private hear(e: Noted) {
    const { you } = this, yours = e.player === you.id;
    if (e.kind === "out" && yours) {
      // as soon as it's known, and the ball is gone
      if (this.shown.flight >= 0 && this.mirror.target) this.shown.none(this.mirror.flight);
      this.mirror.chase(null, this.mirror.flight);
      e.tick = 0;
    }
    if (e.kind === "deflect" && yours) you.deflects++;
    this.due.push(e);
    if (this.due.length > MOST) this.due.shift();
  }
  /** Did it go there as it went here? */
  private check({ own, world }: Snapshot) {
    const { you, me, mirror } = this, seen = world.players[you.id], past = this.past.find((p) => p.n === own.after);
    this.past = this.past.filter((p) => p.n >= own.after);
    mirror.counting = world.counting;
    me.held = own.held ? own.at : null;
    if (own.state) {
      if (you.alive !== seen.alive) me.alive = you.alive = seen.alive;
      return this.correct(own.after, own.state);
    }
    if (you.alive !== seen.alive || !past) return void (this.lost = true);
    const after = world.target === you.id && !!world.ball;
    const bumps = !past.ball && world.players.some((p, id) => id !== you.id && p.alive && dist(p.at, own.at) < BUMP);
    this.lost ||= dist(past.at, own.at) > (bumps ? BUMPED : CLOSE) || (!bumps && dist(past.velocity, own.velocity) > 0.5) || Math.abs(past.deflectWait - own.deflectWait) > 1 || Math.abs(past.dashWait - own.dashWait) > 1;
    // the ball after you: it has to be on the same flight, at the same place
    if (after && past.flight === world.flight) this.lost ||= !!past.ball && dist(past.ball, world.ball!.at) > BALL_CLOSE;
    else if (after && past.flight > world.flight) this.lost = true;
    else if (past.ball && past.flight === this.mine && world.flight > past.flight && you.alive) this.lost = true;
  }
  /** On from how you were there after input `after`, with everything pressed since. */
  private correct(after: number, state: ArrayLike<number>) {
    const { me, mirror, you } = this, { world } = this.newest!, was = add(me.body.at, this.off), ball = mirror.ball && [...mirror.ball.at] as Vec;
    if (!setState(me, state)) return;
    if (this.lost && this.ready) this.fixes++;
    this.lost = false;
    if (world.target === you.id && world.ball && world.flight <= this.mine) {
      mirror.chase(copyOf(world.ball), world.flight);
      mirror.patience = world.flown ? 0 : Infinity;
      mirror.astray = world.astray;
    } else if (mirror.target) mirror.chase(null, world.flight);
    const { flight } = mirror;
    for (const p of this.past) {
      if (p.n <= after) continue;
      mirror.play(p.input);
      this.keep(p);
    }
    const off = sub(was, me.body.at);
    this.off = this.ready && len(off) < TELEPORT ? off : [0, 0, 0];
    this.ready = true;
    if (mirror.target !== me && mirror.ball) this.sentOn(); // deflected again on the way here
    else if (mirror.ball && mirror.flight === flight) {
      if (this.shown.flight > flight) this.shown.flight = -1; // that deflect never happened
      if (ball) this.shown.nudge(sub(ball, mirror.ball.at));
    }
  }

  // --- one tick ---

  step(input: Input | null) {
    this.events = [];
    this.silent++;
    if (!this.newest || !this.ready) return;
    const now = this.runClock(), { mirror, me, you } = this;
    this.show(now);
    this.begin(now);
    const { facing } = input ?? me.body;
    const aim = you.alive ? aimedAt(mirror.players, me, facing)?.id : undefined;
    const pressed = rounded({ ...(input ?? { ...IDLE, facing }), seen: Math.max(0, now.world.flight), aim });
    const done: Past = { n: ++this.n, input: pressed, at: me.body.at, velocity: me.body.velocity, deflectWait: 0, dashWait: 0, flight: 0, ball: null };
    this.past.push(done);
    if (this.past.length > PAST) this.past.shift();
    const mine = mirror.play(pressed);
    this.keep(done);
    this.off = mul(this.off, LEFT);
    for (const e of mine) if (e.kind !== "power") this.events.push(this.here(e));
    if (mirror.ball && mirror.target !== me) this.sentOn();
    this.showBall(now);
    this.speak();
  }
  private speak() {
    const inputs = this.past.slice(-MOST_INPUTS).map((p) => p.input);
    this.send(writeInputs({ newest: this.n, got: this.newest!.tick, lost: this.lost, inputs }));
  }
  private keep(p: Past) {
    const { me, mirror } = this, { body, abilities } = me;
    Object.assign(p, { at: [...body.at], velocity: [...body.velocity], deflectWait: abilities.deflectWait, dashWait: abilities.dashWait, flight: mirror.flight, ball: mirror.ball && mirror.target === me ? [...mirror.ball.at] : null });
  }
  private here(e: GameEvent): GameEvent<Actor> {
    return "player" in e ? ({ ...e, player: this.players[e.player.id] } as GameEvent<Actor>) : e;
  }

  /** The host's time that's shown now, and what was the case then. */
  private runClock(): Snapshot {
    const newest = this.newest!, ahead = newest.tick - this.n;
    this.best = Math.max(ahead, this.best - 0.002);
    this.late = clamp(Math.max(this.best - ahead, this.late * 0.995), BEHIND, FARTHEST);
    const wanted = this.n + 1 + this.best - this.late - 0.5, off = wanted - (this.clock + 1);
    this.clock = Math.abs(off) > 2 * FARTHEST ? wanted : this.clock + 1 + clamp(off * STEER, -HARDEST, HARDEST);
    const all = this.snapshots;
    while (all.length > 1 && all[1].tick <= this.clock) all.shift();
    return all[0];
  }

  /** The others, between two snapshots. */
  private show(now: Snapshot) {
    const next = this.snapshots[1] ?? now, part = next === now ? 0 : clamp((this.clock - now.tick) / (next.tick - now.tick), 0, 1), { world } = now;
    this.counting = world.counting;
    this.countdown = Math.max(0, world.countdown - (world.counting ? Math.max(0, this.clock - now.tick) * TICK : 0));
    for (const face of this.faces) {
      const a = world.players[face.id], b = next.world.players[face.id], player = this.mirror.players[face.id];
      if (player === this.me) continue;
      const { body } = face, was = body.at, far = dist(a.at, b.at) > TELEPORT * 3;
      face.alive = player.alive = a.alive;
      face.gone = a.gone;
      body.at = far ? a.at : mix(a.at, b.at, part);
      if (next !== now) face.move = far ? [0, 0, 0] : mul(sub(b.at, a.at), 1 / (next.tick - now.tick));
      face.walk.step(body.at, face.move);
      body.facing = unit(mix(a.facing, b.facing, part));
      const moved = mul(sub(body.at, was), 1 / TICK);
      body.velocity = len(moved) > 80 ? [0, 0, 0] : mix(body.velocity, moved, 0.35);
      Object.assign(body, { grounded: a.grounded, crouching: a.crouching, dashing: a.dashing });
      face.abilities.down = a.down;
      player.body.pose([...body.at], body.facing, a.dashing);
      player.body.crouching = a.crouching;
    }
    const due = this.due.filter((e) => e.tick <= this.clock);
    if (!due.length) return;
    this.due = this.due.filter((e) => e.tick > this.clock);
    for (const e of due) this.happen(e, world.speed);
  }
  drawnAt = (p: { id: number }) => (p.id === this.you.id ? undefined : this.faces[p.id].walk.at);
  private happen({ kind, at, player, by }: Noted, speed: number) {
    const { you, players } = this, p = players[player];
    if (p === you && OWN.has(kind)) return void (kind === "deflect" && (you.fastest = Math.max(you.fastest, speed)));
    if (kind === "bounce" || kind === "skim") {
      if (by !== you.id && this.shown.isNew({ kind, at })) this.events.push({ kind, at });
    } else if (kind === "round" || kind === "duel" || kind === "spawn") this.events.push({ kind });
    else if (!p) return;
    else if (kind === "won") {
      this.rounds++;
      if (p === you) you.wins++;
      this.events.push({ kind, player: p });
    } else if (kind === "out") this.events.push({ kind, player: p, by: players[by] ?? null, at });
    else this.events.push({ kind, player: p, at });
  }

  // --- the ball ---

  /** A ball that has just set off after you, on your screen: from here on it flies in your time. */
  private begin(now: Snapshot) {
    const { world } = now, { you, mirror } = this, latest = this.newest!.world;
    if (world.target !== you.id || !world.ball || world.flight <= this.mine || !you.alive) return;
    this.mine = world.flight;
    if (latest.flight !== world.flight || !latest.ball) return;
    mirror.chase(copyOf(latest.ball), latest.flight);
    mirror.patience = Infinity;
    // the host didn't wait any longer: it's under way already
    if (latest.flown) this.lost = true;
    mirror.astray = latest.astray;
  }
  /** Your deflect, or a ball that passed on: it sets off at once, and the real one when the host has it and the next one saw it. */
  private sentOn() {
    const { mirror, shown } = this, next = mirror.target!, ball = mirror.ball!, { flight } = mirror;
    const wait = this.n - this.snapshots[0].own.after + this.snapshots[0].world.players[next.id].lag;
    if (flight > shown.flight || shown.flight < 0) shown.launch(ball, flight, wait);
    mirror.chase(null, flight);
    this.target = this.players[next.id];
    this.speed = ball.speed;
  }
  private showBall({ tick, world }: Snapshot) {
    const { shown, mirror, me, you, players } = this;
    if (mirror.ball) {
      shown.yours(mirror.ball, mirror.flight);
      this.target = you;
      this.speed = mirror.ball.speed;
    } else {
      const next = this.snapshots[1]?.world, there = world.target === NOBODY ? null : players[world.target];
      if (world.flight >= shown.flight && !(world.ball && there === you && world.flight <= this.mine)) {
        this.target = there;
        this.speed = world.speed;
        const part = next ? (this.clock - tick) / (this.snapshots[1].tick - tick) : 0;
        const flown = next?.flight === world.flight && next.ball ? world.flown + (next.flown - world.flown) * clamp(part, 0, 1) : world.flown;
        shown.know(world.ball, world.flight, world.flown, flown, there ? world.players[there.id].lag : 0);
      }
      shown.step(shown.flight >= 0 && this.target ? this.eyeOf(this.target) : null);
      this.events.push(...shown.touched);
    }
    this.ball = shown.at && { at: shown.at };
    // where a ball that got you waits for the host's word, it stays at you
    if (mirror.hit && mirror.ball) mirror.ball.at = add(mirror.ball.at, sub(me.body.eye, me.eyeFrom));
  }
  private eyeOf = (p: Actor) => this.mirror.players[p.id].body.eye;
}

