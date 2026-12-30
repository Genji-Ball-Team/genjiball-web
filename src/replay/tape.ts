// The last 15 seconds of a game, tick by tick: where everyone was, not a video. That costs next to nothing while you play, and
// it can be looked at from anywhere. A Film is a piece of it that plays like a game does (`Played` in view/show.ts).
import type { GameEvent } from "../sim/game.ts";
import type { Match } from "../net/match.ts";
import { TICK, type Vec } from "../sim/math.ts";
import type { Actor, Played } from "../view/show.ts";

export const SECONDS = 15, TICKS = Math.round(SECONDS / TICK);
/** Numbers per tick for the game, and for each player. */
const HEAD = 11, EACH = 10;
const GROUNDED = 1, CROUCHING = 2, DASHING = 4, DOWN = 8, ALIVE = 16;

export class Tape {
  private wide: number;
  private data: Float32Array;
  private events: GameEvent<Actor>[][] = Array.from({ length: TICKS }, () => []);
  private next = 0;
  count = 0;

  constructor(private game: Match) {
    this.wide = HEAD + EACH * game.players.length;
    this.data = new Float32Array(TICKS * this.wide);
  }
  /** After a tick. `yaw` and `pitch` are where you look, `cut` says that ticks before it weren't shown. */
  record(yaw: number, pitch: number, cut = false) {
    const { game, data } = this, { ball, target } = game;
    let i = this.next * this.wide;
    this.events[this.next] = game.events;
    this.next = (this.next + 1) % TICKS;
    this.count = Math.min(TICKS, this.count + 1);
    const put = (v: number) => { data[i++] = v; };
    const all = (v: Vec) => { put(v[0]); put(v[1]); put(v[2]); };
    put(Number(!!ball));
    if (ball) all(ball.at);
    else i += 3;
    put(game.speed);
    put(target ? target.id : -1);
    put(Number(game.counting));
    put(game.countdown);
    put(yaw);
    put(pitch);
    put(Number(cut));
    for (const { body, abilities, alive } of game.players) {
      all(body.at);
      all(body.velocity);
      all(body.facing);
      put((body.grounded ? GROUNDED : 0) | (body.crouching ? CROUCHING : 0) | (body.dashing ? DASHING : 0) | (abilities.down ? DOWN : 0) | (alive ? ALIVE : 0));
    }
  }
  /** What's on it now, oldest first. */
  film() {
    const { wide, count } = this, first = (this.next - count + TICKS) % TICKS, order = Array.from({ length: count }, (_, i) => (first + i) % TICKS);
    const data = new Float32Array(count * wide);
    order.forEach((from, i) => data.set(this.data.subarray(from * wide, (from + 1) * wide), i * wide));
    return new Film(data, wide, order.map((i) => this.events[i]), this.game.you.abilities.times.deflect, this.game.you.id);
  }
}

export class Film implements Played {
  readonly length: number;
  /** The tick it is at. */
  now = 0;
  readonly players;
  readonly you: Actor;
  target: Actor | null = null;
  ball: { at: Vec } | null = null;
  speed = 0;
  counting = false;
  countdown = 0;
  events: GameEvent<Actor>[] = [];
  /** Something was left out right before this tick. */
  cut = false;
  /** In degrees, at this tick and the one before. */
  private look = { yaw: 0, pitch: 0 };
  private was = { yaw: 0, pitch: 0 };

  constructor(private data: Float32Array, private wide: number, private all: GameEvent<Actor>[][], deflect: number, you = 0) {
    this.length = all.length;
    this.players = Array.from({ length: (wide - HEAD) / EACH }, (_, id) => ({
      id, alive: true, abilities: { down: false, times: { deflect } },
      body: { at: [0, 0, 0] as Vec, velocity: [0, 0, 0] as Vec, facing: [0, 0, 1] as Vec, grounded: false, crouching: false, dashing: false },
    }));
    this.you = this.players[you];
    this.start(0);
  }
  /** Straight to a tick, as if there was nothing before it. */
  start(tick: number) {
    this.go(tick);
    this.was = { ...this.look };
    this.events = [];
  }
  go(tick: number) {
    const { data } = this;
    let i = tick * this.wide;
    const take = () => data[i++], read = (v: Vec) => { v[0] = take(); v[1] = take(); v[2] = take(); };
    this.now = tick;
    if (take()) {
      this.ball ??= { at: [0, 0, 0] };
      read(this.ball.at);
    } else {
      this.ball = null;
      i += 3;
    }
    this.speed = take();
    this.target = this.players[take()] ?? null;
    this.counting = !!take();
    this.countdown = take();
    this.was = this.look;
    this.look = { yaw: take(), pitch: take() };
    this.cut = !!take();
    for (const p of this.players) {
      const { body } = p;
      read(body.at);
      read(body.velocity);
      read(body.facing);
      const flags = take();
      body.grounded = !!(flags & GROUNDED);
      body.crouching = !!(flags & CROUCHING);
      body.dashing = !!(flags & DASHING);
      p.abilities.down = !!(flags & DOWN);
      p.alive = !!(flags & ALIVE);
    }
    this.events = this.all[tick].map((e): GameEvent<Actor> => {
      if (!("player" in e)) return e;
      const player = this.players[e.player.id];
      return e.kind === "out" ? { ...e, player, by: e.by && this.players[e.by.id] } : { ...e, player };
    });
  }
  /** Where you looked, `part` of the way from the tick before to this one, in degrees. */
  eyes(part: number) {
    const { was, look } = this, turn = ((((look.yaw - was.yaw) % 360) + 540) % 360) - 180;
    return { yaw: was.yaw + turn * part, pitch: was.pitch + (look.pitch - was.pitch) * part };
  }
}
