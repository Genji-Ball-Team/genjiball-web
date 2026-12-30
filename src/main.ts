import "@genji-ball-team/ui/button.js";
import { MathUtils, Vector3 } from "three";
import { Input, facingOf } from "./input.ts";
import { Replay, enough } from "./replay/replay.ts";
import { Tape } from "./replay/tape.ts";
import { Game } from "./sim/game.ts";
import { TICK, type Vec } from "./sim/math.ts";
import { Sound } from "./sound.ts";
import { drawing } from "./ui/crosshair.ts";
import { CrosshairPanel } from "./ui/crosshair-panel.ts";
import { Editor } from "./ui/editor.ts";
import { Full } from "./ui/full.ts";
import { Graphics } from "./ui/graphics.ts";
import { Hud } from "./ui/hud.ts";
import { setupOf, type Setup } from "./ui/link.ts";
import { flip, keep, setUpMenu, slide } from "./ui/menu.ts";
import { RulesPanel } from "./ui/rules.ts";
import { Settings } from "./ui/settings.ts";
import "./ui/style.css";
import { Lineup } from "./view/lineup.ts";
import { Auto, guess, screen as size } from "./view/quality.ts";
import { Show, type Played } from "./view/show.ts";
import { Stage } from "./view/stage.ts";
import { createWorld } from "./view/world.ts";

const $ = (id: string) => document.getElementById(id)!;
/** Played with fingers. At first a guess, then whatever pressed last outside a round: a tablet can have a mouse too. */
let touch = matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches;
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
document.body.toggleAttribute("data-touch", touch);
await document.fonts.load("800 40px Saira");

const canvas = $("view");
const stage = new Stage(canvas as HTMLCanvasElement, () => {
  pause();
  closeReplay();
}, async () => {
  world.mirror();
  await stage.warm(show.effects.samples);
  still = false;
});
const { camera } = stage;
const world = createWorld(stage.renderer, stage.scene, touch ? 1024 : 2048);
const sound = new Sound(), input = new Input(canvas), hud = new Hud();
const show = new Show(stage.scene, sound);
const lineup = new Lineup(stage.scene, show.ball, show.effects);

type Screen = "menu" | "play" | "paused" | "replay";
let screen: Screen = "menu";
let game: Game | null = null;
let tape: Tape | null = null;
let owed = 0; // seconds the game still has to catch up with
let skipping = false;
let paused = 0;
let last = performance.now();
let fought = false; // the ball has been in play this round

let resized = false, still = false; // still: what's on the canvas is right
addEventListener("resize", () => (resized = true));

/** The place as the rules have it. On the menu the bubble only shows with a panel open: there it would hide the moon. */
function arrange() {
  // switched off, it is gone: nothing unseen may push you
  const bubble = picks.bubble ? picks.rules.bubble : 0;
  if (game) game.rules.bubble = bubble;
  const rules = game?.rules ?? { ...picks.rules, bubble };
  world.arrange(rules, !!game);
  world.arena.bubble.visible = bubble > 0 && (screen !== "menu" || "panel" in document.body.dataset);
}
const picks = setUpMenu((now, what) => {
  lineup.bots = now.bots;
  lineup.setSpeed(now.speed, what === "speed");
  Object.assign(input, { sensitivity: now.sens, touchSensitivity: now.touchSens / 100, invert: now.invert });
  show.aims = now.aims;
  show.ball.marks = now.marks;
  sound.volume = now.volume / 100;
  sound.hums = now.hum / 100;
  sound.setOn(sound.on);
  if (what) arrange();
  if (screen === "paused") redraw(); // it shows right away
});
/** The paused game. */
function redraw() {
  if (!game) return;
  show.draw(game, owed / TICK, camera, last / 1000, 0, game.you.alive ? input.facing : null);
  placeCamera(game, input.facing, input.pitch, 0, 0);
  still = false;
}
input.keys = picks.keys;
sound.setOn(picks.sound);

const auto = new Auto(picks.level < 0 ? guess(stage.chip) : picks.level, touch ? 1 : 0, size, () => {
  graphics.apply();
  picks.level = auto.level;
  keep();
});
/** Nobody is playing: how things are drawn may change. */
const between = () => screen !== "play" || !fought;
const graphics = new Graphics(picks, auto, (look) => {
  stage.set(look, !between());
  show.effects.soft = !look.shadows;
  still = false;
});
const hudTab = document.querySelector<HTMLElement>('#settings [data-tab="hud"]')!;
let crosshair: CrosshairPanel | undefined;
$("aim").innerHTML = drawing(picks.crosshair);
const settings = new Settings(picks, () => {
  if (!hudTab.hidden) crosshair ??= new CrosshairPanel(hudTab, () => picks.crosshair, keep);
  graphics.show();
  arrange();
  asked = 0;
});
const rules = new RulesPanel(picks, () => {
  arrange();
  asked = 0;
});
const full = new Full(picks, () => {
  const playing = screen === "play" || performance.now() - paused < 500;
  pause();
  return playing;
});
const editor = new Editor(hud, () => picks.layout, () => touch, () => picks.rate, keep, () => {
  if (game) hud.open(game);
});
editor.arrange();
/** Now that nobody is. */
function settle() {
  auto.settle();
  graphics.apply();
}

function go(to: Screen) {
  screen = to;
  document.body.dataset.screen = to;
  lineup.show(to === "menu");
  arrange();
  if (to === "play") {
    settings.panel.close();
    return rules.panel.close();
  }
  sound.ball(null);
  settle();
}
/** Which press of Play or Resume is waiting for the mouse: none once something else was pressed. */
let asked = 0, asks = 0;
const note = (text: string) => document.querySelectorAll(".note").forEach((e) => (e.textContent = text));
async function play() {
  if (stage.lost || asked) return;
  const mine = (asked = ++asks);
  sound.start();
  input.keys = picks.keys;
  note("");
  const got = touch || (await input.lock(() => asked === mine));
  if (asked !== mine) {
    if (!asked && screen !== "play") document.exitPointerLock();
    return;
  }
  asked = 0;
  if (!got) return note("The browser didn't hand over the mouse. Press it again.");
  if (stage.lost) return document.exitPointerLock?.();
  // second: it uses up the click, and the mouse may take a few tries
  void full.enter();
  if (!game) {
    game = new Game(picks.bots, picks.speed, { rules: picks.rules });
    tape = new Tape(game);
    $("from-link").hidden = true;
    show.open(game);
    hud.open(game);
    input.lookAlong(game.you.body.facing);
    owed = 0;
    skipping = fought = false;
  }
  go("play");
}
function pause() {
  if (screen !== "play" || !game) return;
  $("stat-wins").textContent = `${game.you.wins} of ${game.rounds}`;
  $("stat-deflects").textContent = String(game.you.deflects);
  $("stat-speed").textContent = game.fastest.toFixed(0);
  paused = performance.now();
  document.exitPointerLock?.();
  input.release();
  go("paused");
  $("resume").focus();
}
function leave() {
  asked = 0;
  note("");
  show.close();
  game = tape = null;
  go("menu");
}

// --- the last seconds again ---

let back: (() => void) | null = null; // from the replay to the game
const replay = new Replay(show, stage, canvas as HTMLCanvasElement, sound, (film, part, time, dt) => {
  const { yaw, pitch } = film.eyes(part);
  placeCamera(film, facingOf(yaw, pitch), pitch, time, dt);
});
function openReplay() {
  pause();
  if (screen !== "paused" || !tape || !enough(tape.count) || stage.lost) return;
  back = show.aside();
  replay.open(tape.film());
  go("replay");
}
function closeReplay() {
  if (screen !== "replay") return;
  replay.close();
  back?.();
  back = null;
  go("paused");
  redraw();
  $("resume").focus();
}
$("open-replay").addEventListener("click", openReplay);
$("again").addEventListener("click", openReplay);
$("replay-back").addEventListener("click", closeReplay);
addEventListener("keydown", (e) => {
  if (screen !== "replay" || (e.key !== "Escape" && !picks.keys.replay.includes(e.code))) return;
  e.stopImmediatePropagation();
  closeReplay();
}, true);

// --- a setup from a link ---

/** Takes it over, and the # out of the address: a reload keeps what you changed since. */
function useLink() {
  const setup = setupOf(location.hash);
  if (!setup) return;
  history.replaceState(null, "", location.pathname + location.search);
  const { bots, speed, rules: old, bubble } = picks, mine: Setup = { bots, speed, rules: old };
  const use = (s: Setup) => {
    slide("bots", s.bots);
    slide("speed", s.speed);
    rules.use(s.rules);
  };
  use(setup);
  $("from-link").hidden = false;
  $("undo-link").onclick = () => {
    use(mine);
    if (picks.bubble !== bubble) {
      flip("bubble");
      arrange();
    }
    $("from-link").hidden = true;
    $("play").focus();
  };
}
useLink();
addEventListener("hashchange", useLink);
function skip() {
  if (game && !game.you.alive) skipping = true;
}
const nameSound = () => ($("sound").textContent = sound.on ? "Turn sound off" : "Turn sound on");
nameSound();

$("menu").addEventListener("submit", (e) => {
  e.preventDefault();
  void play();
});
$("resume").addEventListener("click", () => void play());
$("leave").addEventListener("click", leave);
$("skip").addEventListener("click", skip);
$("touch-pause").addEventListener("click", pause);
$("sound").addEventListener("click", () => {
  sound.start();
  sound.setOn(!sound.on);
  picks.sound = sound.on;
  keep();
  nameSound();
});
input.onLeave = pause;
input.onPress = (what) => {
  if (what === "view") flip("first");
  if (what === "replay") openReplay();
  if (what === "full" && full.possible) full.want(!full.on);
  // only gets here in full screen with the keyboard ours: otherwise the browser lets go of the mouse by itself
  if (what === "escape") document.exitPointerLock();
  if (what === "jump") skip();
};
input.addTouch($("stick"), { touchDeflect: $("deflect"), touchDash: $("dash"), touchPower: $("power"), touchJump: $("touch-jump") });
addEventListener("visibilitychange", () => document.hidden && pause());
// Ctrl + W closes the tab, and crouching while running is Ctrl + W
addEventListener("beforeunload", (e) => screen === "play" && !touch && e.preventDefault());

let pressed = "";
addEventListener("pointerdown", (e) => (pressed = e.pointerType), true);
addEventListener("click", (e) => {
  if (screen === "play" || !e.detail || !pressed) return; // detail 0: with a key
  if (touch === (pressed !== "mouse")) return;
  touch = !touch;
  document.body.toggleAttribute("data-touch", touch);
  editor.arrange();
}, true);

// --- one frame ---

function tick(g: Game) {
  if (!g.you.alive) input.forget();
  g.step(g.you.alive ? input.take() : null);
  if (skipping) return;
  show.ticked(g, camera.position);
  tape!.record(input.yaw, input.pitch);
  announce(g);
}
function announce(g: Game) {
  for (const e of g.events) {
    if (e.kind === "spawn") fought = true;
    else if (e.kind === "duel") {
      if (g.you.alive) input.lookAlong(g.you.body.facing);
      hud.say("Final duel");
    } else if (e.kind === "won") {
      const yours = e.player === g.you;
      fought = false;
      settle();
      hud.say(yours ? "You won the round" : "Round lost");
      yours ? sound.won() : sound.lost();
    } else if (e.kind === "out" && e.player === g.you && g.living.length > 1) hud.say("You're out");
    else if (e.kind === "sleep" && e.player === g.you) hud.say("Asleep: you kept the ball circling");
  }
}
/** Plays the rest of the round without showing it. */
function skipRound(g: Game) {
  const until = performance.now() + 12;
  while (performance.now() < until) {
    tick(g);
    if (!g.you.alive) continue;
    skipping = false;
    show.ticked(g, camera.position);
    show.ticked(g, camera.position);
    input.lookAlong(g.you.body.facing);
    tape!.record(input.yaw, input.pitch, true);
    return;
  }
}

const behind = new Vector3(), look = new Vector3(), wanted = new Vector3();
/** Your camera, in the game or a replay of it. */
function placeCamera(g: Played, eyes: Vec, pitch: number, time: number, dt: number) {
  const { you } = g, facing = look.fromArray(eyes);
  const me = show.fighterOf(you);
  me.fighter.firstPerson = picks.first && you.alive;
  stage.shift = stage.rise = 0;
  if (you.alive) {
    stage.fov = picks.fov;
    camera.position.copy(me.motion.at).y += you.body.crouching ? 0.84 : 1.2;
    if (!picks.first) {
      // behind and above, so you never stand in front of what you aim at; aiming up doesn't drag it down to your feet
      const up = Math.min(facing.y, 0.12), level = Math.sqrt(1 - up * up) / Math.max(0.001, Math.hypot(facing.x, facing.z));
      behind.set(facing.x * level, up, facing.z * level).multiplyScalar(-picks.distance);
      camera.position.y += 0.95;
      camera.position.add(behind);
      camera.position.y = Math.max(0.25, camera.position.y);
    }
    camera.lookAt(wanted.copy(camera.position).add(facing));
  } else {
    // out: the whole arena, turned with the mouse
    stage.fov = 80;
    wanted.set(-facing.x, 0, -facing.z).normalize().multiplyScalar(25).setY(Math.max(4, 11 - pitch * 0.12));
    camera.position.lerp(wanted, 1 - Math.exp(-3.5 * dt));
    camera.lookAt(0, 0.5, 0);
  }
  if (show.shake && picks.shake && !calm) {
    const k = show.shake ** 2 * 0.02;
    camera.rotation.x += Math.sin(time * 91) * k;
    camera.rotation.z += Math.sin(time * 77) * k * 1.3;
  }
}
function menuCamera(time: number, dt: number) {
  const phone = innerWidth <= Math.min(760, innerHeight), drift = calm ? 0 : Math.sin(time * 0.18);
  stage.fov = phone ? 46 : 62;
  stage.shift = phone || editor.on ? 0 : 0.19;
  stage.rise = editor.on ? 0 : phone ? 0.24 : 0.04;
  const far = MathUtils.lerp(4.6, 6.6, Math.min(1, picks.bots / 6)) + (phone ? 4 : 0);
  wanted.set(drift * 0.5, 1.15, 9 + far);
  camera.position.lerp(wanted, camera.position.lengthSq() ? 1 - Math.exp(-3.7 * dt) : 1);
  camera.lookAt(drift * 0.12, 1.35, 6);
}

function frame(now: number) {
  const gap = Math.max(0, now - last), dt = Math.min(0.1, gap / 1000), time = now / 1000;
  last = now;
  if (stage.lost || document.hidden) return;
  if (resized) {
    resized = false;
    auto.wait(1000);
    graphics.apply();
  }
  // nothing moves: no need to draw it again and again
  if (screen === "paused" && still) return;
  still = screen === "paused";
  if (skipping || still || screen === "replay") auto.wait();
  else auto.frame(gap, between());
  if (picks.rate && screen === "play") hud.rate(now);
  else if (!editor.on) hud.noRate();
  if (screen === "menu") {
    menuCamera(time, dt);
    lineup.update(camera, time, dt, calm);
    show.effects.update(camera, dt);
  } else if (screen === "replay") {
    replay.frame(time, dt);
  } else if (game) {
    const running = screen === "play";
    if (running && skipping) skipRound(game);
    else if (running) for (owed += dt; owed >= TICK; owed -= TICK) tick(game);
    if (running) {
      const facing = input.facing;
      show.draw(game, owed / TICK, camera, time, dt, game.you.alive ? facing : null);
      placeCamera(game, facing, input.pitch, time, dt);
      camera.updateMatrixWorld();
      const at = show.ball.at;
      const side = at ? look.copy(at).applyMatrix4(camera.matrixWorldInverse).normalize().x : 0;
      sound.ball(at ? at.distanceTo(camera.position) : null, game.speed, side);
      hud.update(game, camera, at);
    }
  }
  world.update(time, show.ball.at, show.ball.colour);
  if (game) world.arena.update(time, 1 - game.you.pads.wait / game.rules.padCooldown);
  stage.render();
  if (screen === "replay") replay.drawn();
}
go("menu");
await stage.warm(show.effects.samples);
last = performance.now();
stage.renderer.setAnimationLoop(frame);
document.body.dataset.ready = "";
if (import.meta.env.DEV) Object.assign(window, { gb: { get game() { return game; }, stage, input, show, lineup, auto, graphics, picks, replay, get tape() { return tape; } } });
