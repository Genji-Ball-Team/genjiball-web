// Your game with friends in it. Everyone sends what they press and the host runs the game: a guest's inputs are played one by
// one, as they were pressed, and a ball that's after them only flies as they come in. So it hits, or gets deflected, exactly as on
// their own screen, and nobody has to be put back in time for it.
import { Game, MAX_PLAYERS, type GameEvent, type Input, type Player } from "../sim/game.ts";
import { DEFAULTS, type Rules } from "../sim/rules.ts";
import { BallShown } from "./ball.ts";
import { Writer } from "./bytes.ts";
import type { Match } from "./match.ts";
import { TICK, mul, type Vec } from "../sim/math.ts";
import { NOBODY, readInputs, writeSnapshot, writeWorld, type Noted, type Seen } from "./protocol.ts";
import { stateOf } from "./state.ts";
import { Walk } from "./walk.ts";

/** Inputs kept in hand, so that one that comes a little late isn't missed. */
const SPARE = 1;
/** With more than SPARE for this many ticks, or this many at once, they are played two at a time. */
const LONG = 30, MANY = 5;
/** Ticks without a word before they just stand there: a third of a second. */
const SILENT = 22;
/** More than this is given up on. */
const FULL = 30;
/** This far behind is normal. More is caught up on slowly: a tick in so many. */
const USUAL = 4, EASE = 32;
/** Ticks an event is remembered for. */
const MEMORY = 250;
/** With this many guests they hear from the host every other tick. */
const CROWD = 6;

/** After these you may be somewhere else, or ready again. */
const MOVES = new Set<GameEvent["kind"]>(["round", "duel", "won", "out", "sleep", "power", "left"]);

interface Remote {
  player: Player;
  send: (bytes: Uint8Array<ArrayBuffer>) => void;
  inputs: Map<number, Input>;
  /** The last one that was played, and what it was. */
  after: number;
  last: Input | null;
  started: boolean;
  /** Ticks without a new input, and with too many. */
  silent: number;
  crowded: number;
  /** How many may be played: one more every tick. Nobody gets faster by sending more, or slower than FULL ticks by sending less: the ball waits for them. */
  credit: number;
  /** The newest snapshot they have. */
  got: number;
  lost: boolean;
  /** They get their whole state until they have a snapshot from this tick on. */
  changed: number;
  now: (Input | null)[];
  walk: Walk;
}

export class Host implements Match {
  readonly game: Game;
  private guests = new Map<number, Remote>();
  private noted: Noted[] = [];
  private tick = 0;
  private shown: BallShown;
  private world = new Writer();

  constructor(private bots: number, speed: number, { rules = DEFAULTS, seed }: { rules?: Rules; seed?: number } = {}) {
    this.game = new Game(bots, speed, { rules, seed, seats: MAX_PLAYERS });
    this.shown = new BallShown(this.game.rules);
  }

  get players() { return this.game.players; }
  get you() { return this.game.you; }
  get rules() { return this.game.rules; }
  get rounds() { return this.game.rounds; }
  get target() { return this.game.target; }
  get speed() { return this.game.speed; }
  get counting() { return this.game.counting; }
  get countdown() { return this.game.countdown; }
  events: GameEvent[] = [];
  ball: { at: Vec } | null = null;

  /** Someone new, in a bot's place while there are any. Null when all 12 seats are taken. The round starts over, so nobody has to wait. */
  join(send: Remote["send"]): Player | null {
    const player = this.game.join();
    if (!player) return null;
    this.guests.set(player.id, { player, send, inputs: new Map(), after: 0, last: null, started: false, silent: 0, crowded: 0, credit: 0, got: this.tick, lost: false, changed: this.tick + 1, now: [], walk: new Walk() });
    this.game.endRound();
    return player;
  }
  leave(id: number) {
    const guest = this.guests.get(id), { game } = this;
    if (!guest) return;
    this.guests.delete(id);
    game.leave(guest.player, game.players.filter((p) => !p.gone).length <= this.bots + 1);
  }
  /** Inputs of theirs. Anything else is ignored: it may be anything. */
  receive(id: number, bytes: Uint8Array) {
    const guest = this.guests.get(id);
    if (!guest) return;
    let message;
    try {
      message = readInputs(bytes);
    } catch { /* cut short */ }
    if (!message) return;
    const { newest, inputs } = message;
    guest.got = Math.max(guest.got, Math.min(this.tick, message.got));
    guest.lost = message.lost;
    inputs.forEach((input, i) => {
      const n = newest - inputs.length + 1 + i;
      if (n > guest.after) guest.inputs.set(n, input);
    });
  }

  step(input: Input | null) {
    this.tick++;
    const { game } = this, { flight } = game;
    for (const guest of this.guests.values()) guest.now = take(guest);
    game.advance((p) => this.guests.get(p.id)?.now ?? [p === game.you ? input : null]);
    // the numbers a guest will go on with
    if (game.ball && game.flight !== flight) Object.assign(game.ball, { at: game.ball.at.map(Math.fround), dir: game.ball.dir.map(Math.fround), speed: Math.fround(game.ball.speed) });
    for (const e of game.events) {
      this.noted.push(this.note(e));
      if (MOVES.has(e.kind)) for (const guest of this.guests.values()) guest.changed = this.tick;
    }
    while (this.noted.length && this.noted[0].tick < this.tick - MEMORY) this.noted.shift();
    // with all of you out nobody waits for the bots
    if (this.guests.size && game.players.every((p) => p.gone || p.bot || !p.alive)) game.endRound();
    for (const { walk, player: { body } } of this.guests.values()) walk.step(body.at, mul(body.velocity, TICK));
    this.show();
    this.tell();
  }
  drawnAt = (p: { id: number }) => this.guests.get(p.id)?.walk.at;
  private show() {
    const { game, shown } = this;
    shown.know(game.ball, game.flight, game.flown, game.flown, game.target ? this.lag(game.target) : 0);
    shown.step(game.target?.body.eye ?? null);
    this.ball = shown.at && { at: shown.at };
    this.events = game.events.filter((e) => (e.kind !== "bounce" && e.kind !== "skim") || shown.isNew(e));
    this.events.push(...shown.touched);
  }
  /** Ticks until a ball that goes after them sets off. */
  private lag(p: Player) {
    const guest = this.guests.get(p.id);
    return guest ? Math.min(this.game.patience, this.tick - guest.got + guest.inputs.size) : 0;
  }
  private note(e: GameEvent): Noted {
    const { game } = this, at = "at" in e ? e.at : ([0, 0, 0] as Vec);
    const by = e.kind === "out" ? (e.by?.id ?? NOBODY) : (game.target?.id ?? NOBODY);
    return { tick: this.tick, kind: e.kind, at: [...at], player: "player" in e ? e.player.id : NOBODY, by };
  }
  private seen(p: Player): Seen {
    const { alive, gone, body, abilities } = p;
    return { lag: this.lag(p), alive, gone, grounded: body.grounded, crouching: body.crouching, dashing: body.dashing, down: abilities.down, at: body.at, facing: body.facing };
  }
  private tell() {
    const { game, guests, world, tick } = this;
    if (!guests.size || (guests.size >= CROWD && tick % 2)) return;
    world.length = 0;
    writeWorld(world, {
      counting: game.counting, countdown: game.countdown, target: game.target?.id ?? NOBODY, flight: game.flight, flown: game.flown, speed: game.speed, ball: game.ball, astray: game.astray,
      players: game.players.map((p) => this.seen(p)),
    });
    for (const { player, after, got, lost, changed, send } of guests.values()) {
      const { body, abilities } = player;
      const own = { after, at: body.at, velocity: body.velocity, deflectWait: abilities.deflectWait, dashWait: abilities.dashWait, held: !!player.held, state: lost || got < changed ? stateOf(player) : null };
      send(writeSnapshot(tick, own, this.noted.filter((e) => e.tick > got), world));
    }
  }
}

/** What to play of theirs this tick. */
function take(guest: Remote): (Input | null)[] {
  const { inputs } = guest;
  guest.credit = Math.min(FULL, guest.credit + (guest.credit > USUAL ? 1 - 1 / EASE : 1));
  if (inputs.size > FULL) {
    // far behind: on from the newest few, and they'll ask how they are
    const keep = Math.max(...inputs.keys()) - SPARE;
    for (const n of inputs.keys()) if (n < keep) inputs.delete(n);
  }
  if (!inputs.has(guest.after + 1) && inputs.size) guest.after = Math.min(...inputs.keys()) - 1; // some are lost for good
  if (!guest.started && inputs.size > SPARE) {
    guest.started = true;
    guest.credit = USUAL;
  }
  if (!guest.started || !inputs.size) {
    if (++guest.silent < SILENT && guest.credit < FULL - 1) return [];
    guest.credit = Math.max(0, guest.credit - 1);
    return [guest.last && { ...guest.last, left: 0, forward: 0, jump: false, deflect: false, dash: false, power: false, hold: false }];
  }
  guest.silent = 0;
  guest.crowded = inputs.size > SPARE + 1 ? guest.crowded + 1 : 0;
  const most = inputs.size >= MANY || guest.crowded > LONG ? 2 : 1, now: Input[] = [];
  while (now.length < most && guest.credit >= 1) {
    const next = inputs.get(guest.after + 1);
    if (!next) break;
    inputs.delete(++guest.after);
    guest.credit--;
    now.push(next);
  }
  if (most === 2) guest.crowded = 0;
  if (now.length) guest.last = now.at(-1)!;
  return now;
}
