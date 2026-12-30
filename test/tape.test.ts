import { describe, expect, it } from "vitest";
import { Tape, TICKS } from "../src/replay/tape.ts";
import { Game } from "../src/sim/game.ts";

/** Plays on, and writes down what a replay should show. */
function play(ticks: number) {
  const game = new Game(4, 60, { seed: 5 }), tape = new Tape(game);
  const seen: { at: number[][]; alive: boolean[]; ball: number[] | null; target: number | undefined; speed: number; events: string[] }[] = [];
  for (let i = 0; i < ticks; i++) {
    game.step(null);
    tape.record(i * 7, i % 50, i === ticks - 40);
    seen.push({
      at: game.players.map((p) => [...p.body.at]), alive: game.players.map((p) => p.alive), ball: game.ball && [...game.ball.at], target: game.target?.id, speed: game.speed,
      events: game.events.map((e) => e.kind + ("player" in e ? e.player.id : "")),
    });
  }
  return { film: tape.film(), seen: seen.slice(-TICKS) };
}
const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 3));

describe("the last seconds", () => {
  // shorter than it, and long enough to go round a few times
  for (const ticks of [200, TICKS, TICKS * 3 + 123]) it(`are what happened, after ${ticks} ticks`, () => {
    const { film, seen } = play(ticks);
    expect(film.length).toBe(Math.min(ticks, TICKS));
    let happened = 0;
    seen.forEach((was, i) => {
      film.go(i);
      film.players.forEach((p, id) => close(p.body.at, was.at[id]));
      expect(film.players.map((p) => p.alive)).toEqual(was.alive);
      expect(!!film.ball).toBe(!!was.ball);
      if (was.ball) close(film.ball!.at, was.ball);
      expect(film.target?.id).toBe(was.target);
      expect(film.speed).toBeCloseTo(was.speed, 2);
      expect(film.events.map((e) => e.kind + ("player" in e ? e.player.id : ""))).toEqual(was.events);
      expect(film.cut).toBe(i === seen.length - 40);
      // everyone in it is from the film, not from the game that goes on
      for (const e of film.events) if ("player" in e) expect(film.players).toContain(e.player);
      happened += film.events.length;
    });
    if (ticks > TICKS) expect(happened).toBeGreaterThan(0);
  });
  it("don't change while the game goes on", () => {
    const game = new Game(2, 60, { seed: 1 }), tape = new Tape(game);
    const on = (n: number) => { for (let i = 0; i < n; i++) { game.step(null); tape.record(0, 0); } };
    on(100);
    const film = tape.film(), before = (film.start(50), [...film.players[1].body.at]);
    on(TICKS * 2);
    film.start(50);
    expect(film.players[1].body.at).toEqual(before);
  });
  it("look the short way round", () => {
    const game = new Game(1, 60, { seed: 1 }), tape = new Tape(game);
    for (const yaw of [350, 730, 10]) { game.step(null); tape.record(yaw, 0); }
    const film = tape.film();
    film.go(1);
    expect(film.eyes(0.5).yaw).toBeCloseTo(360);
    film.go(2);
    expect(film.eyes(1).yaw % 360).toBeCloseTo(10);
  });
});
