// What the screens need from a game, whoever runs it: yours against bots (sim/game.ts), one you host, or one you joined.
import type { Abilities } from "../sim/abilities.ts";
import type { Pads } from "../sim/body.ts";
import type { Input } from "../sim/game.ts";
import type { Power } from "../sim/power.ts";
import type { Rules } from "../sim/rules.ts";
import type { Actor, Played } from "../view/show.ts";

export interface Fighting extends Actor {
  gone: boolean;
  readonly abilities: Abilities;
  readonly pads: Pads;
  readonly power: Power;
  wins: number;
  deflects: number;
  fastest: number;
}
export interface Match extends Played {
  readonly players: readonly (Actor & { gone: boolean })[];
  readonly you: Fighting;
  readonly rules: Rules;
  readonly rounds: number;
  step(input: Input | null): void;
}
