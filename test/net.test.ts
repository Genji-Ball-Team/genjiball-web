// Host and guests with a made-up network between them: slow, uneven and losing messages.
import { describe, expect, it } from "vitest";
import { Guest } from "../src/net/guest.ts";
import { Host } from "../src/net/host.ts";
import { Writer } from "../src/net/bytes.ts";
import { readInputs, readSnapshot, rounded, writeInputs, writeSnapshot, writeWorld, type Noted } from "../src/net/protocol.ts";
import { setState, stateOf } from "../src/net/state.ts";
import { Game, type Input } from "../src/sim/game.ts";
import { Random, dist, sub, towards, type Vec } from "../src/sim/math.ts";
import { DEFAULTS, type Rules } from "../src/sim/rules.ts";

interface Line { /** Ticks one way, extra at random, and the share that's lost. */ delay: number; jitter: number; loss: number }
const FINE: Line = { delay: 2, jitter: 0, loss: 0 };

class Net {
  now = 0;
  private flying: { at: number; run: () => void }[] = [];
  private random = new Random(7);
  constructor(private line: Line) {}
  send(run: () => void) {
    const { delay, jitter, loss } = this.line;
    if (this.random.next() >= loss) this.flying.push({ at: this.now + delay + this.random.next() * jitter, run });
  }
  tick() {
    this.now++;
    const due = this.flying.filter((m) => m.at <= this.now).sort((a, b) => a.at - b.at);
    this.flying = this.flying.filter((m) => m.at > this.now);
    for (const m of due) m.run();
  }
}

/** Someone who plays well: looks at the ball that's after them and presses when it's nearly there. */
class Person {
  private random: Random;
  constructor(seed: number, private walks = true) {
    this.random = new Random(seed);
  }
  private way = { left: 0, forward: 0 };
  think(g: Host | Guest): Input {
    const { you, ball, target } = g, me = you.body, eye: Vec = [me.at[0], me.at[1] + 1.2, me.at[2]];
    if (this.random.next() < 0.02) this.way = this.walks ? { left: this.random.int(-1, 1), forward: this.random.int(-1, 1) } : { left: 0, forward: 0 };
    const others = g.players.filter((p) => p.alive && p !== you), next = others[0];
    const near = !!ball && target === you && dist(ball.at, eye) < 1.2 + g.speed * 0.12;
    const facing = next ? towards(me.at, next.body.at) : me.facing;
    // back from the edge
    const out = Math.max(Math.abs(me.at[0]), Math.abs(me.at[2])) > 15;
    return { ...(out ? { left: 0, forward: 1 } : this.way), facing: out && !near ? towards(eye, [0, 1.2, 0]) : facing, crouch: false, jump: false, hold: false, dash: false, power: g.rules.ability !== "none" && this.random.next() < 0.01, deflect: near && this.random.next() < 0.7 };
  }
}

interface Setup { line?: Line; bots?: number; speed?: number; guests?: number; ticks?: number; rules?: Rules; seed?: number; walks?: boolean; check?: (host: Host, guests: Guest[], tick: number) => void }
function play({ line = FINE, bots = 1, speed = 60, guests: count = 1, ticks = 4000, rules = DEFAULTS, seed = 29, walks = true, check }: Setup) {
  const host = new Host(bots, speed, { rules, seed }), net = new Net(line), guests: Guest[] = [];
  for (let i = 0; i < count; i++) {
    const player = host.join((bytes) => {
      const copy = bytes.slice();
      net.send(() => guest.receive(copy));
    })!;
    const guest: Guest = new Guest(player.id, host.players.length, { ...rules }, (bytes) => {
      const copy = bytes.slice();
      net.send(() => host.receive(player.id, copy));
    });
    guests.push(guest);
  }
  const people = [host, ...guests].map((g, i) => ({ g, person: new Person(seed + i, walks) }));
  for (let t = 0; t < ticks; t++) {
    net.tick();
    for (const { g, person } of people) g.step(g.you.alive ? person.think(g) : null);
    check?.(host, guests, t);
  }
  return { host, guests };
}

describe("messages", () => {
  it("come out as they went in", () => {
    const input = rounded({ left: 1, forward: -0.5, facing: [0.6, 0, 0.8], crouch: true, jump: false, hold: true, deflect: true, dash: false, power: false, seen: 70000, aim: 3 });
    expect(rounded(input)).toEqual(input);
    expect(readInputs(writeInputs({ newest: 9, got: 8, lost: true, inputs: [input, input] }))).toEqual({ newest: 9, got: 8, lost: true, inputs: [input, input] });
  });
  it("that make no sense are ignored", () => {
    const host = new Host(1, 60, { seed: 1 }), p = host.join(() => {})!, random = new Random(1);
    for (let i = 0; i < 3000; i++) {
      const bytes = Uint8Array.from({ length: random.int(0, 60) }, () => random.int(0, 255));
      if (i % 2 && bytes.length) bytes[0] = 1;
      host.receive(p.id, bytes);
      host.step(null);
    }
    for (const q of host.players) expect([...q.body.at, ...q.body.velocity].every(Number.isFinite)).toBe(true);
    expect(() => readSnapshot(new Uint8Array(0))).toThrow();
  });
  it("sent slowly don't slow down the ball", () => {
    // how far a ball after them gets, of what it could
    const pace = (every: number) => {
      const host = new Host(1, 60, { seed: 3 }), p = host.join(() => {})!, idle = { left: 0, forward: 0, facing: [0, 0, 1] as Vec, crouch: false, jump: false, hold: false, deflect: false, dash: false, power: false };
      let n = 0, waited = 0, flown = 0;
      for (let t = 1; t <= 6000; t++) {
        if (t % every === 0) host.receive(p.id, writeInputs({ newest: ++n, got: t, lost: false, inputs: [{ ...idle, seen: host.game.flight }] }));
        const { flight, flown: was } = host.game;
        host.step(null);
        if (host.game.target !== p || !host.game.ball || host.game.flight !== flight) continue;
        waited++;
        flown += host.game.flown - was;
      }
      return flown / waited;
    };
    expect(pace(1)).toBeGreaterThan(0.8);
    // a ball that sets off still waits up to a third of a second for them
    expect(pace(21)).toBeGreaterThan(0.5);
  });
  it("with places that can't be are refused, and a host can't fill a guest's memory", () => {
    let last: Uint8Array | null = null;
    const host = new Host(1, 60, { seed: 1 }), p = host.join((bytes) => (last = bytes.slice()))!;
    const guest = new Guest(p.id, host.players.length, { ...DEFAULTS }, () => {});
    for (let t = 0; t < 2000; t++) {
      host.step(null);
      const bytes: Uint8Array<ArrayBuffer> = last!.slice() as Uint8Array<ArrayBuffer>, broken = bytes.slice();
      new DataView(broken.buffer).setFloat32(9, t % 2 ? NaN : Infinity);
      expect(() => readSnapshot(broken)).toThrow();
      guest.receive(bytes);
    }
    const kept = guest as unknown as { snapshots: unknown[]; due: unknown[] };
    expect(kept.snapshots.length).toBeLessThanOrEqual(250);
    expect(kept.due.length).toBeLessThanOrEqual(250);
  });
  it("carry a player's whole state", () => {
    const a = new Game(3, 60, { seed: 4 }), b = new Game(3, 60, { seed: 5 });
    for (let i = 0; i < 500; i++) a.step({ left: 1, forward: 1, facing: [0, 0, 1], crouch: false, jump: i % 50 === 0, hold: false, deflect: i % 90 === 0, dash: i % 200 === 0 });
    const state = stateOf(a.you);
    expect(state.length).toBeLessThan(256);
    expect(state.every((n) => typeof n === "number" && !Number.isNaN(n))).toBe(true);
    expect(setState(b.you, state)).toBe(true);
    expect(stateOf(b.you)).toEqual(state);
  });
});

const lines: [string, Line][] = [
  ["no delay", { delay: 0, jitter: 0, loss: 0 }],
  ["50 ms ping", { delay: 1.5, jitter: 0.5, loss: 0 }],
  ["100 ms ping, uneven", { delay: 3, jitter: 2, loss: 0.01 }],
  ["200 ms ping, 3% lost", { delay: 6, jitter: 3, loss: 0.03 }],
];
describe.each(lines)("%s", (_, line) => {
  it("deflects count as they were seen", () => {
    let pressed = 0, died = 0;
    const { guests: [guest] } = play({
      line, ticks: 20000, bots: 1,
      check: (_h, [g]) => {
        for (const e of g.events) {
          if (e.kind === "deflect" && e.player === g.you) pressed++;
          if (e.kind === "out" && e.player === g.you) died++;
        }
      },
    });
    expect(pressed).toBeGreaterThan(30);
    expect(Math.abs(guest.you.deflects - pressed)).toBeLessThanOrEqual(Math.ceil(pressed * 0.03));
  });
  it("the ball never jumps on anyone's screen", () => {
    const was: (Vec | null)[] = [null, null], jumps = [0, 0];
    let seen = 0;
    play({
      line, ticks: 8000,
      check: (host, [guest]) => [host, guest].forEach((g, i) => {
        const at = g.ball?.at ?? null, before = was[i];
        was[i] = at && [...at];
        if (!at || !before) return;
        seen++;
        // against how fast it flies there
        const share = Math.hypot(...sub(at, before)) / (g.speed * 0.016);
        if (share > 1.5) jumps[i]++;
      }),
    });
    expect(seen).toBeGreaterThan(1000);
    // a graze that hit on one screen and missed on the other: once in ten minutes or so
    expect(Math.max(...jumps)).toBeLessThanOrEqual(2);
  });
});

it("people walk without being put right", () => {
  const { guests: [guest] } = play({ line: { delay: 4, jitter: 0, loss: 0 }, ticks: 3000, bots: 3 });
  expect(guest.fixes).toBeLessThan(40);
});

it.each([["fast", 200, DEFAULTS], ["another motion", 80, { ...DEFAULTS, motion: "astro" }], ["endless", 90, { ...DEFAULTS, endless: true }], ["anti-orbit and pads", 60, { ...DEFAULTS, antiOrbit: true, pads: true }], ["taking the ball", 60, { ...DEFAULTS, ability: "target" }]] as [string, number, Rules][])("%s, with three guests and bots", (_, speed, rules) => {
  const heard = [0, 0, 0];
  const { host, guests } = play({
    line: { delay: 3, jitter: 2, loss: 0.02 }, guests: 3, bots: 5, speed, rules, ticks: 5000,
    check: (_h, all) => all.forEach((g, i) => (heard[i] += g.events.filter((e) => e.kind === "deflect").length)),
  });
  for (const g of guests) {
    expect(g.ready).toBe(true);
    expect(heard[guests.indexOf(g)]).toBeGreaterThan(10);
    const there = host.players[g.you.id];
    if (g.you.alive && there.alive) expect(dist(g.you.body.at, there.body.at)).toBeLessThan(4);
  }
});

/** A host and a guest without anything lost, `between` runs every tick. */
function pair(seed: number, bots: number, ticks: number, between: (t: number, host: Host, guest: Guest, seat: number) => void, hears: (t: number) => boolean = () => true) {
  let t = 0;
  const host = new Host(bots, 60, { seed }), p = host.join((bytes) => guest.receive(bytes.slice()))!;
  const guest: Guest = new Guest(p.id, host.players.length, { ...DEFAULTS }, (bytes) => hears(t) && host.receive(p.id, bytes.slice()));
  for (; t < ticks; t++) {
    host.step(null);
    guest.step(null);
    between(t, host, guest, p.id);
  }
}
it("goes on after a long time without a word", () => {
  const seen: number[] = [];
  pair(29, 1, 1500, (t, host, _g, seat) => t % 100 === 99 && seen.push(host.players[seat].body.at.length + (host as unknown as { guests: Map<number, { after: number }> }).guests.get(seat)!.after), (t) => t < 500 || t >= 900);
  expect(seen.at(-1)! - seen.at(-2)!).toBe(100);
});
it("nobody wins a round by someone coming in, at whatever moment", () => {
  for (let at = 0; at < 420; at += 3) {
    const host = new Host(1, 60, { seed: 29 });
    for (let t = 0; t < at; t++) host.step(null);
    const { rounds } = host, p = host.join(() => {})!;
    let started = 0;
    for (let t = 0; t < 260 && !(t && host.ball); t++) {
      host.step(null);
      started += host.events.filter((e) => e.kind === "round").length;
    }
    expect([at, host.rounds, started, p.alive]).toEqual([at, rounds, 1, true]);
  }
});
it("someone who never says anything doesn't hold up the round", () => {
  const host = new Host(1, 60, { seed: 2 });
  host.join(() => {});
  for (let t = 0; t < 4000; t++) host.step(null);
  expect(host.rounds).toBeGreaterThan(2);
});
it("a win stays with whoever won, not with their seat", () => {
  let won = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const host = new Host(1, 60, { seed }), p = host.join(() => {})!;
    let told = 0;
    for (let t = 0; t < 4000 && !p.wins && !host.you.wins; t++) host.step(null);
    if (!p.wins) continue;
    won++;
    host.leave(p.id);
    expect(host.join(() => {})).toBe(p);
    for (let t = 0; t < 100; t++) {
      host.step(null);
      told += host.events.filter((e) => e.kind === "won").length;
    }
    expect(told).toBe(0);
  }
  expect(won).toBeGreaterThan(2);
});
it("when it's full, the round goes on", () => {
  const host = new Host(1, 60, { seed: 5 });
  for (let i = 0; i < 11; i++) host.join(() => {});
  for (let t = 0; t < 2000 && !host.game.ball; t++) host.step(null);
  expect(host.game.ball).not.toBe(null);
  expect(host.join(() => {})).toBe(null);
  expect(host.game.ball).not.toBe(null);
});
it("leaves out small things first when there's too much to tell", () => {
  const host = new Host(1, 60, { seed: 1 });
  let last: Uint8Array | null = null;
  host.join((bytes) => (last = bytes.slice()));
  host.step(null);
  const { own, world } = readSnapshot(last!)!, w = new Writer();
  writeWorld(w, world);
  const events: Noted[] = Array.from({ length: 90 }, (_, i) => ({ tick: 100, kind: i === 0 ? "out" : i === 1 ? "won" : "swing", at: [0, 0, 0], player: 1, by: 2 }));
  expect(readSnapshot(writeSnapshot(100, own, events, w).slice())!.events.map((e) => e.kind)).toEqual(["out", "won"]);
});
it("others walk evenly on a bad line", () => {
  const steps: number[] = [], was: (Vec | null)[] = [null, null];
  play({
    line: { delay: 6, jitter: 4, loss: 0.03 }, bots: 1, ticks: 6000,
    check: (host, [guest]) => [[host, guest.you], [guest, host.you]].forEach(([g, p], i) => {
      const there = (g as Host).players[(p as { id: number }).id], at = (g as Host).drawnAt(there)!, before = was[i];
      was[i] = there.alive ? [...at] : null;
      if (before && there.alive) steps.push(dist(before, at));
    }),
  });
  // but for being put somewhere else
  expect(steps.filter((s) => s > 0.6 && s < 3).length / steps.length).toBeLessThan(0.002);
});

it("twelve can play, and leave", () => {
  const { host, guests } = play({ line: { delay: 2, jitter: 1, loss: 0.01 }, guests: 11, ticks: 2500 });
  expect(host.join(() => {})).toBe(null);
  expect(guests.every((g) => g.ready)).toBe(true);
  for (const g of guests.slice(1)) host.leave(g.you.id);
  for (let i = 0; i < 1500; i++) host.step(null);
  expect(host.players.filter((p) => !p.gone)).toHaveLength(2);
});
