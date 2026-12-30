// How a player moves: walking, jumping, dashing and swimming back. Every number was measured from recordings of Overwatch at
// v1.3.3's "agile" mobility; test/moves.test.ts replays them. Other mobilities are the same numbers, scaled.
import { ISLAND, SPAWN } from "./ball.ts";
import { Rule, TICK, add, cross, dist, dot, flat, isZero, len, mul, sub, ticks, unit, type Vec } from "./math.ts";
import { DEFAULTS, mobilityOf, padsOf, radiusOf, type Rules } from "./rules.ts";

const SPEED = 6, GRAVITY = 17.47, JUMP = 6, AIR_JUMP = 9;
const GROUND_ACCEL = 35, FRICTION = 15, AIR_ACCEL = 3.5;
const COAST = 5.5, COAST_DECAY = 2.1, FALL_DRAG = 0.0152;
const BACKWARDS = 0.9, CROUCHED = 0.5;
const DASH_SPEED = 50, DASH_LENGTH = 15, DASH_TICKS = 25;
export const RADIUS = 0.5;
const EYE = 1.2, CROUCHED_EYE = 0.84;
/** The middle of the arena is off limits: players are pushed out this far before they touch the bubble round it. */
export const CENTRE = SPAWN;
const BEFORE_BUBBLE = 0.5;
/** How far outside the arena's radius players are thrown back. */
const TOO_FAR = 5;

/** What a player wants this tick. `left` and `forward` are -1 to 1. */
export interface Wish { left: number; forward: number; facing: Vec; crouch: boolean; jump: boolean; /** The jump key is down. */ hold?: boolean }

export class Body {
  velocity: Vec = [0, 0, 0];
  grounded = false;
  crouching = false;
  private airJumped = false;
  private dashLeft = 0;
  private dashMetres = 0;
  private dashDir: Vec = [0, 0, 0];
  private dashWindup = false;
  private pushed = false;
  private rooted = 0;
  /** Share of the normal speed and gravity: a dash drops them, in water there is no gravity. */
  private move = 1;
  private gravity = 1;
  private slow = new DashSlow();
  private water: Water;
  private mobility: ReturnType<typeof mobilityOf>;

  constructor(public at: Vec, public facing: Vec = [0, 0, -1], rules: Rules = DEFAULTS) {
    this.water = new Water(rules);
    this.mobility = mobilityOf(rules);
  }

  get eye(): Vec { return [this.at[0], this.at[1] + (this.crouching ? CROUCHED_EYE : EYE), this.at[2]]; }
  get dashing() { return this.dashLeft > 0; }
  get isRooted() { return this.rooted > 0; }
  root(seconds: number) { this.rooted = Math.max(this.rooted, ticks(seconds)); }
  /** Ends a dash. */
  stop() {
    this.dashLeft = this.dashMetres = 0;
    this.dashWindup = false;
    this.velocity = [0, Math.min(0, this.velocity[1]), 0];
  }
  /** Out: nothing it was doing goes on. */
  end() {
    this.stop();
    this.rooted = 0;
  }
  /** Online: someone else, as they were last seen. */
  pose(at: Vec, facing: Vec, dashing: boolean) {
    this.at = at;
    this.facing = facing;
    this.velocity = [0, 0, 0];
    this.dashLeft = Number(dashing);
  }
  put(at: Vec) {
    this.at = [...at];
    this.velocity = [0, 0, 0];
    this.grounded = false;
  }

  step(wish: Wish, dash: boolean, down: boolean) {
    if (down || this.rooted > 0) wish = { left: 0, forward: 0, facing: down ? this.facing : wish.facing, crouch: false, jump: false };
    this.walk(wish, dash);
    if (this.rooted > 0) this.rooted--;
    const share = this.slow.step(this.dashing);
    if (share !== null) {
      this.move = share;
      if (!this.water.floating) this.gravity = share;
    }
    this.water.step(this);
  }
  setGravity(share: number) { this.gravity = share; }

  /** A Workshop impulse. Without `add` it only makes sure the speed that way is at least `speed`. */
  push(direction: Vec, speed: number, adds: boolean) {
    const by = mul(unit(direction), speed);
    for (const i of [0, 1, 2]) {
      if (adds) this.velocity[i] += by[i];
      else if (by[i] > 0) this.velocity[i] = Math.max(this.velocity[i], by[i]);
      else if (by[i] < 0) this.velocity[i] = Math.min(this.velocity[i], by[i]);
    }
    this.pushed = true;
    if (by[1] > 0) this.grounded = false;
  }

  private walk(wish: Wish, dash: boolean) {
    this.facing = [...wish.facing];
    this.crouching = wish.crouch && this.grounded;
    const was = this.grounded;
    if (this.dashing) this.dashLeft--;
    if (dash && !this.dashing) this.startDash();
    if (this.dashing) {
      if (this.dashWindup) this.dashWindup = false;
      else if (this.dashMetres > 0) return this.dashOn();
    }
    if (this.pushed) {
      this.pushed = false;
      return this.moveOn(was);
    }
    const [dir, speed] = this.wanted(wish);
    const jumps = wish.jump && this.grounded;
    const g = GRAVITY * this.mobility.gravity * this.gravity, top = SPEED * this.mobility.move * this.move;
    let run = flat(this.velocity), vy = this.velocity[1];
    if (this.grounded && !jumps) {
      const now = len(run);
      if (now > 0) run = mul(run, Math.max(0, now - Math.max(now, top) * FRICTION * TICK) / now);
      if (!isZero(dir)) run = speedUp(mul(dir, dot(run, dir)), dir, speed, GROUND_ACCEL * top * TICK);
    } else if (isZero(dir)) {
      const now = len(run), excess = now - COAST * this.mobility.move * this.move;
      if (excess > 0) run = mul(run, (now - excess * COAST_DECAY * TICK) / now);
    } else run = speedUp(mul(dir, dot(run, dir)), dir, speed, AIR_ACCEL * top * TICK);

    if (jumps) {
      vy = JUMP * this.mobility.jump - g * TICK;
      this.grounded = false;
    } else if (!this.grounded) {
      vy -= g * TICK;
      if (vy < 0) vy += FALL_DRAG * vy * vy * TICK;
      if (wish.jump && !this.airJumped) {
        vy = AIR_JUMP * this.mobility.jump;
        this.airJumped = true;
      }
    }
    this.velocity = [run[0], vy, run[2]];
    this.moveOn(was);
  }

  private wanted({ left, forward }: Wish): [Vec, number] {
    const stick = Math.min(1, Math.hypot(left, forward));
    if (stick < 1e-5) return [[0, 0, 0], 0];
    const ahead = unit(flat(this.facing)), side = cross([0, 1, 0], ahead);
    if (forward < 0) forward *= BACKWARDS;
    const l = Math.hypot(left, forward);
    let speed = SPEED * this.mobility.move * this.move * stick * (1 - (1 - BACKWARDS) * Math.max(0, -forward / l));
    if (this.crouching) speed *= CROUCHED;
    return [unit(add(mul(side, left / l), mul(ahead, forward / l))), speed];
  }

  /** One still tick, then 50 m/s along the aim for 15 m, or as far as the aim reaches the ground. */
  private startDash() {
    const aim = unit(this.facing), eye = this.eye;
    let reach = DASH_LENGTH;
    if (aim[1] < 0 && eye[1] > 0) {
      const t = eye[1] / -aim[1], hit = add(eye, mul(aim, t));
      if (t < reach && Math.abs(hit[0]) <= ISLAND && Math.abs(hit[2]) <= ISLAND) reach = t;
    }
    const level = aim[1] < 0 && this.grounded;
    this.dashDir = level ? unit(flat(aim)) : aim;
    this.dashMetres = level ? reach * len(flat(aim)) : reach;
    this.dashLeft = DASH_TICKS;
    this.dashWindup = true;
  }
  private dashOn() {
    const metres = Math.min(DASH_SPEED * TICK, this.dashMetres), from = this.at;
    this.dashMetres -= metres;
    this.grounded = false;
    const to = add(from, mul(this.dashDir, metres)), at = outOfIsland(from, to);
    if (at[0] !== to[0] || at[2] !== to[2]) this.dashMetres = 0;
    if (stepsUp(from, at) || (at[1] < 0 && from[1] >= 0 && over(at))) at[1] = 0;
    this.at = at;
    this.velocity = this.dashMetres > 0 ? mul(sub(at, from), 1 / TICK) : [0, 0, 0];
  }

  private moveOn(was: boolean) {
    const from = this.at;
    this.at = outOfIsland(from, add(from, mul(this.velocity, TICK)));
    const vy = this.velocity[1], up = stepsUp(from, this.at) && vy <= STEP_RISE;
    const lands = vy <= 0 && this.at[1] <= 0 && from[1] >= 0 && over(this.at);
    this.grounded = up || lands;
    if (!this.grounded) return;
    if (lands || was) this.at[1] = 0;
    this.velocity[1] = 0;
    this.airJumped = false;
  }
}

function speedUp(run: Vec, dir: Vec, wanted: number, most: number): Vec {
  const by = Math.min(most, wanted - dot(run, dir));
  return by > 0 ? add(run, mul(dir, by)) : run;
}

// --- the island's edge ---

/** Just under the top the island's side doesn't block: a swimmer steps up onto it. */
const LEDGE = 0.15, LEDGE_REACH = ISLAND + 0.19, STEP_RISE = 0.001;
const REACH = ISLAND + RADIUS;
const within = (p: Vec, edge: number) => Math.abs(p[0]) < edge && Math.abs(p[2]) < edge;
const over = (p: Vec) => Math.abs(p[0]) <= REACH && Math.abs(p[2]) <= REACH;
const onLedge = (p: Vec) => p[1] < 0 && p[1] >= -LEDGE;
const stepsUp = (from: Vec, to: Vec) => onLedge(from) && onLedge(to) && within(to, LEDGE_REACH);

/** Coming from below or the side, the island is a wall: out through the face nearest to where the move started. */
export function outOfIsland(from: Vec, to: Vec): Vec {
  const at: Vec = [...to];
  if (to[1] >= 0 || from[1] >= 0 || !within(to, REACH) || (onLedge(from) && onLedge(to))) return at;
  const i = REACH - Math.abs(from[0]) <= REACH - Math.abs(from[2]) ? 0 : 2;
  at[i] = Math.sign(from[i] || to[i] || 1) * REACH;
  return at;
}

// --- v1's rules on top of the movement ---

/** After a dash, speed and gravity drop to nothing and climb back over about a second and a half. */
class DashSlow {
  private percent = 100;
  private climbing = false;
  private running = false;
  private wait = 0;
  private dashing = false;
  private was = false;
  /** The new share of speed and gravity, or null when it stays as it is. Reacts a tick late, updates every 0.1 s. */
  step(dashing: boolean): number | null {
    const now = this.dashing;
    this.dashing = dashing;
    if (this.climbing) {
      this.percent = Math.min(100, this.percent + Math.max(16, this.percent) ** 1.25 * TICK);
      this.climbing = this.percent < 100;
    }
    if (now && !this.was) {
      this.percent = this.wait = 0;
      this.climbing = this.running = true;
    }
    this.was = now;
    if (!this.running || (this.wait > 0 && --this.wait > 0)) return null;
    this.running = this.percent < 100;
    this.wait = this.running ? ticks(0.1) : 0;
    return this.percent / 100;
  }
}

/** The off-limits middle, and the water: it holds players up, and further out it pushes them back to the island. */
class Water {
  floating = false;
  private inBubble = new Rule(0.25);
  private tooFar = new Rule(0, false);
  private surface = new Rule(0.1);
  private below = new Rule(0.1);
  private outer = new Rule(0.05);
  private deep = new Rule(0.008);
  private leaves = new Rule(0, false);
  private ashore = new Rule(0, false);
  private fresh = true;
  private last: { at: Vec; vy: number; dashing: boolean } = { at: [0, 0, 0], vy: 0, dashing: false };
  private far: number;

  constructor(private rules: Rules) {
    this.far = radiusOf(rules) + TOO_FAR;
  }

  step(body: Body) {
    // most rules see the state of a tick ago
    const { at: p, vy, dashing } = this.fresh ? { at: body.at, vy: body.velocity[1], dashing: body.dashing } : this.last;
    this.fresh = false;
    const sinking = vy <= 0 && !dashing;
    const float = (on: boolean) => {
      this.floating = on;
      body.setGravity(on ? 0 : 1);
    };
    const inwards = () => sub(CENTRE, body.at);
    const past = (q: Vec, edge: number) => !(Math.abs(q[0]) <= edge && Math.abs(q[2]) <= edge);

    const { bubble } = this.rules; // may be switched off during a game
    if (this.inBubble.due(bubble > 0 && dist(p, CENTRE) < bubble + BEFORE_BUBBLE)) {
      body.push(sub(body.at, CENTRE), 10, false);
      body.push([0, 1, 0], 1.5, true);
    }
    if (this.tooFar.due(Math.hypot(p[0], p[2]) > this.far)) {
      if (body.dashing) body.stop();
      body.push(flat(inwards()), 20, false);
      body.push([0, 1, 0], 3, false);
      body.root(3);
    }
    if (this.surface.due(body.at[1] < 0 && p[1] >= -0.15 && sinking)) {
      if (within(body.at, SHORE)) this.surface.stop();
      else {
        float(true);
        if (body.velocity[1] < 0) {
          body.velocity[1] = 0.001;
          body.push([0, 1, 0], 0.001, false);
        }
      }
    }
    if (this.below.due(p[1] < -0.15 && p[1] >= -1.25 && sinking)) {
      if (within(body.at, SHORE)) this.below.stop();
      else {
        float(true);
        body.push([0, 1, 0], 1, false);
      }
    }
    if (this.outer.due(past(p, 35) && p[1] <= 0 && p[1] >= -1.5 && !dashing)) {
      const hard = past(body.at, 37);
      body.push(flat(inwards()), hard ? 10 : 5, !hard);
      this.outer.waitFor(hard ? 0.1 : 0.05);
    }
    if (this.deep.due(p[1] < -1.5)) {
      if (this.rules.ledgeFix && within(body.at, 21)) body.push(flat(sub(body.at, CENTRE)), 2, true);
      else {
        body.push([0, 1, 0], 2, false);
        body.push(inwards(), 2, true);
      }
      if (past(body.at, 35)) {
        body.push(inwards(), 3, true);
        body.push([0, 1, 0], 0.3, false);
      }
    }
    if (this.leaves.due(this.landed(body) && this.floating)) float(false);
    if (this.ashore.due(within(p, SHORE))) float(false);
    this.last = { at: [...body.at], vy: body.velocity[1], dashing: body.dashing };
  }
  private landed = (body: Body) => body.at[1] >= 0;
}
const SHORE = 20.25;

/** Four pads that throw you up when you jump on them. Every player has their own wait. */
export class Pads {
  /** Seconds until they work again. */
  wait: number;
  private jumps = new Rule(0, false);
  constructor(private rules: Rules) {
    this.wait = rules.padCooldown;
  }
  /** v1.3.3 starts every round and final duel with a second less to wait. */
  reset() {
    this.wait = this.rules.padCooldown - 1;
  }
  /** The pad that threw this player up, if one did. */
  step(body: Body, holdsJump: boolean): Vec | null {
    const { rules } = this;
    if (!rules.pads) return null;
    this.wait = Math.max(0, this.wait - TICK);
    const near = padsOf(rules).map(([x, z]): Vec => [x, CENTRE[1], z]).find((pad) => dist(body.at, pad) <= rules.padRange);
    if (!this.jumps.due(!!near && this.wait === 0 && holdsJump)) return null;
    body.push([0, 1, 0], rules.padStrength, false);
    this.wait = rules.padCooldown;
    return near!;
  }
}

/** Players block each other, except while dashing. Whoever walked in is moved back; two standing still share it. */
export function keepApart(bodies: { body: Body; from: Vec }[]) {
  const solid = bodies.filter(({ body }) => !body.dashing);
  const start = solid.map(({ body, from }) => sub(body.at, from));
  solid.forEach(({ body: a }, i) => {
    for (let j = i + 1; j < solid.length; j++) {
      const b = solid[j].body;
      const gap = flat(sub(a.at, b.at)), metres = len(gap);
      if (metres >= RADIUS * 2 || Math.abs(a.at[1] - b.at[1]) >= EYE + 0.09) continue;
      const away: Vec = metres ? mul(gap, 1 / metres) : [1, 0, 0];
      const byA = Math.max(0, -dot(start[i], away)), byB = Math.max(0, dot(start[j], away));
      const share = byA + byB ? byA / (byA + byB) : 0.5, overlap = RADIUS * 2 - metres;
      shove(a, away, overlap * share);
      shove(b, mul(away, -1), overlap * (1 - share));
    }
  });
}
function shove(body: Body, dir: Vec, metres: number) {
  body.at = outOfIsland(body.at, add(body.at, mul(dir, metres)));
  const into = dot(body.velocity, dir);
  if (into < 0) body.velocity = sub(body.velocity, mul(dir, into));
}
