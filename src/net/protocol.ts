// What goes between host and guest every tick. Both may get lost or come in the wrong order: a guest sends every input until the
// host has it, the host sends every event until the guest has it, and of the rest only the newest counts.
import type { Ball } from "../sim/ball.ts";
import type { GameEvent, Input } from "../sim/game.ts";
import { clamp, type Vec } from "../sim/math.ts";
import { Reader, Writer } from "./bytes.ts";

const INPUTS = 1, SNAPSHOT = 2;
export const NOBODY = 255;
/** Inputs in one message at most: half a second of them. */
export const MOST_INPUTS = 30;
const MOST_EVENTS = 60;
const RAD = Math.PI / 180, YAW = 65536 / 360, PITCH = 32767 / 90;

// --- guest to host ---

export interface Inputs { /** Of the last input. */ newest: number; /** The newest snapshot they have. */ got: number; /** They need their whole state. */ lost: boolean; inputs: Input[] }

const bits = (...on: (boolean | undefined)[]) => on.reduce((all, b, i) => all | (Number(!!b) << i), 0);
function writeFacing(w: Writer, [x, y, z]: Vec) {
  w.u16(Math.round((Math.atan2(x, z) / RAD) * YAW) & 0xffff);
  w.i16(Math.round((Math.asin(clamp(y, -1, 1)) / RAD) * PITCH));
}
function facing(yaw: number, pitch: number): Vec {
  const c = Math.cos(pitch * RAD);
  return [Math.sin(yaw * RAD) * c, Math.sin(pitch * RAD), Math.cos(yaw * RAD) * c];
}

function writeInput(w: Writer, i: Input) {
  w.u32(i.seen ?? 0);
  w.u8(i.aim === undefined || i.aim < 0 ? NOBODY : i.aim);
  w.i8(Math.round(clamp(i.left, -1, 1) * 100));
  w.i8(Math.round(clamp(i.forward, -1, 1) * 100));
  writeFacing(w, i.facing);
  w.u8(bits(i.crouch, i.jump, i.hold, i.deflect, i.dash, i.power));
}
function readInput(r: Reader): Input {
  const seen = r.u32(), aim = r.u8(), left = clamp(r.i8() / 100, -1, 1), forward = clamp(r.i8() / 100, -1, 1);
  const way = facing(r.u16() / YAW, r.i16() / PITCH), on = r.u8(), has = (i: number) => !!(on & (1 << i));
  return { seen, aim: aim === NOBODY ? -1 : aim, left, forward, facing: way, crouch: has(0), jump: has(1), hold: has(2), deflect: has(3), dash: has(4), power: has(5) };
}
/** For every message: sending one copies it. */
const out = new Writer(), once = new Writer();
/** As the host will read it. The guest has to play by the same rounded numbers. */
export function rounded(input: Input): Input {
  once.length = 0;
  writeInput(once, input);
  return readInput(new Reader(once.bytes()));
}

export function writeInputs({ newest, got, lost, inputs }: Inputs): Uint8Array<ArrayBuffer> {
  const w = out;
  w.length = 0;
  w.u8(INPUTS);
  w.u32(newest);
  w.u32(got);
  w.u8(bits(lost));
  w.u8(inputs.length);
  for (const i of inputs) writeInput(w, i);
  return w.bytes();
}
/** Null when it's something else. Throws when it's cut short. */
export function readInputs(bytes: Uint8Array): Inputs | null {
  const r = new Reader(bytes);
  if (r.u8() !== INPUTS) return null;
  const newest = r.u32(), got = r.u32(), lost = !!r.u8(), count = Math.min(MOST_INPUTS, r.u8());
  return { newest, got, lost, inputs: Array.from({ length: count }, () => readInput(r)) };
}

// --- host to guest ---

/** The same for everyone. */
export interface World {
  counting: boolean;
  countdown: number;
  target: number;
  flight: number;
  /** Ticks the ball has flown since. */
  flown: number;
  speed: number;
  ball: Ball | null;
  astray: number;
  players: Seen[];
}
export interface Seen { /** Ticks until they see something and the host has their answer. */ lag: number; alive: boolean; gone: boolean; grounded: boolean; crouching: boolean; dashing: boolean; down: boolean; at: Vec; facing: Vec }
/** For one guest: how they were right after their input number `after`. */
export interface Own { after: number; at: Vec; velocity: Vec; deflectWait: number; dashWait: number; /** Held in place. */ held: boolean; /** Only when they asked. */ state: ArrayLike<number> | null }
export interface Noted { tick: number; kind: GameEvent["kind"]; at: Vec; player: number; /** Whoever sent the ball. For a bounce: who it was after. */ by: number }
export interface Snapshot { tick: number; own: Own; events: Noted[]; world: World }

/** Only something to see or hear: with too much to tell, these are left out first. */
const SMALL = new Set<GameEvent["kind"]>(["dash", "swing", "bounce", "skim", "pad"]);
const KINDS: readonly GameEvent["kind"][] = ["round", "duel", "spawn", "deflect", "dash", "swing", "bounce", "skim", "pad", "power", "sleep", "left", "out", "won"];

export function writeWorld(w: Writer, { counting, countdown, target, flight, flown, speed, ball, astray, players }: World) {
  w.u8(bits(counting, !!ball, !!ball?.ghost));
  w.u16(Math.round(clamp(countdown, 0, 60) * 1000));
  w.u8(target);
  w.u32(flight);
  w.u16(Math.min(65535, flown));
  w.f32(speed);
  if (ball) {
    w.vec(ball.at);
    w.vec(ball.dir);
    w.u16(ball.curve);
    w.f32(ball.age ?? Infinity);
    w.f32(astray);
    if (ball.ghost) for (const v of [Number(ball.ghost.raised), ball.ghost.was, ball.ghost.stalled, ball.ghost.wait]) w.f32(v);
  }
  w.u8(players.length);
  for (const p of players) {
    w.u8(bits(p.alive, p.grounded, p.crouching, p.dashing, p.down, p.gone));
    w.u8(clamp(Math.round(p.lag), 0, 255));
    w.near(p.at);
    writeFacing(w, p.facing);
  }
}
function readWorld(r: Reader): World {
  const flags = r.u8(), countdown = r.u16() / 1000, target = r.u8(), flight = r.u32(), flown = r.u16(), speed = r.real();
  let ball: Ball | null = null, astray = 0;
  if (flags & 2) {
    ball = { at: r.vec(), dir: r.vec(), speed, curve: r.u16(), age: r.f32() };
    astray = r.real();
    if (flags & 4) ball.ghost = { raised: !!r.f32(), was: r.f32(), stalled: r.real(), wait: r.real() };
  }
  const players = Array.from({ length: r.u8() }, (): Seen => {
    const on = r.u8();
    return { alive: !!(on & 1), grounded: !!(on & 2), crouching: !!(on & 4), dashing: !!(on & 8), down: !!(on & 16), gone: !!(on & 32), lag: r.u8(), at: r.near(), facing: facing(r.u16() / YAW, r.i16() / PITCH) };
  });
  return { counting: !!(flags & 1), countdown, target, flight, flown, speed, ball, astray, players };
}

/** `world` was written once, for everyone. */
export function writeSnapshot(tick: number, own: Own, events: readonly Noted[], world: Writer): Uint8Array<ArrayBuffer> {
  const w = out;
  w.length = 0;
  w.u8(SNAPSHOT);
  w.u32(tick);
  w.u32(own.after);
  w.vec(own.at);
  w.vec(own.velocity);
  w.u16(clamp(own.deflectWait, 0, 65535));
  w.u16(clamp(own.dashWait, 0, 65535));
  w.u8(bits(own.held));
  w.u8(own.state?.length ?? 0);
  for (let i = 0; i < (own.state?.length ?? 0); i++) w.f32(own.state![i]);
  const late = (events.length > MOST_EVENTS ? events.filter((e) => !SMALL.has(e.kind)) : events).slice(-MOST_EVENTS);
  w.u8(late.length);
  for (const e of late) {
    w.u8(KINDS.indexOf(e.kind));
    w.u8(Math.min(255, tick - e.tick));
    w.u8(e.player);
    w.u8(e.by);
    w.near(e.at);
  }
  w.add(world);
  return w.bytes();
}
export function readSnapshot(bytes: Uint8Array): Snapshot | null {
  const r = new Reader(bytes);
  if (r.u8() !== SNAPSHOT) return null;
  const tick = r.u32(), after = r.u32(), at = r.vec(), velocity = r.vec(), deflectWait = r.u16(), dashWait = r.u16(), held = !!r.u8(), long = r.u8();
  const state = long ? Float32Array.from({ length: long }, () => r.real()) : null;
  const events = Array.from({ length: Math.min(MOST_EVENTS, r.u8()) }, (): Noted => ({ kind: KINDS[r.u8()] ?? "skim", tick: tick - r.u8(), player: r.u8(), by: r.u8(), at: r.near() }));
  return { tick, own: { after, at, velocity, deflectWait, dashWait, held, state }, events, world: readWorld(r) };
}
