import { expect, test } from "vitest";
import { Game, MAX_BOTS, type GameEvent, type Input } from "../src/sim/game.ts";
import { len, sub } from "../src/sim/math.ts";

const idle: Input = { left: 0, forward: 0, facing: [0, 0, 1], crouch: false, jump: false, deflect: false, dash: false };
function play(game: Game, seconds: number, input: (g: Game) => Input | null = () => idle) {
  const events: GameEvent[] = [];
  for (let i = 0; i < seconds / 0.016; i++) {
    game.step(input(game));
    events.push(...game.events);
  }
  return events;
}
/** Deflects whenever the ball gets close, aimed at a bot. */
const good = (g: Game): Input => {
  const { ball, you } = g, near = !!ball && g.target === you && len(sub(ball.at, you.body.eye)) < ball.speed * 0.15 + 2;
  return { ...idle, facing: you.body.facing, deflect: near };
};

for (const bots of [1, 3, MAX_BOTS]) {
  test(`${bots} bots: rounds are played, won, and start again`, () => {
    const game = new Game(bots, 60, { seed: 7 });
    const events = play(game, 600, good);
    const won = events.filter((e) => e.kind === "won");
    expect(game.players).toHaveLength(bots + 1);
    expect(won.length).toBeGreaterThanOrEqual(bots > 5 ? 1 : 2); // with many bots a round takes minutes
    expect(game.rounds).toBeGreaterThanOrEqual(won.length);
    expect(game.players.reduce((n, p) => n + p.wins, 0)).toBe(game.rounds);
    expect(events.filter((e) => e.kind === "out").length).toBeGreaterThanOrEqual(won.length * bots);
    expect(events.filter((e) => e.kind === "deflect").length).toBeGreaterThan(20);
    for (const p of game.players) expect(p.body.at.every((v) => Number.isFinite(v) && Math.abs(v) < 80)).toBe(true);
    console.log(`${bots} bots: ${game.rounds} rounds in 10 minutes, you won ${game.you.wins}, fastest deflect ${game.fastest.toFixed(0)}`);
  });
}

test("the ball starts at the chosen speed, every time", () => {
  for (const speed of [20, 60, 200]) {
    const game = new Game(2, speed, { seed: 3 });
    let seen = 0;
    play(game, 120, (g) => {
      if (g.events.some((e) => e.kind === "spawn")) {
        seen++;
        expect(g.ball?.speed ?? speed).toBeCloseTo(speed, 0);
      }
      return idle;
    });
    expect(seen).toBeGreaterThan(2);
  }
});

test("standing still gets you out, by a bot or by the first ball", () => {
  const out = play(new Game(1, 60, { seed: 5 }), 120).find((e) => e.kind === "out" && !e.player.bot);
  expect(out).toBeDefined();
});

test("the last two are put on opposite sides", () => {
  const game = new Game(1, 60, { seed: 5 });
  const events = play(game, 0.3);
  expect(events.some((e) => e.kind === "duel")).toBe(true);
  expect(game.players.map((p) => Math.round(p.body.at[0]))).toEqual([-15, 15]);
});
