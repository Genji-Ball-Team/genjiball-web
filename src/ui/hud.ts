// What's on screen while you play.
import { Vector3, type PerspectiveCamera } from "three";
import type { Match } from "../net/match.ts";
import { SETTINGS, type Choice } from "../sim/rules.ts";

const $ = (id: string) => document.getElementById(id)!;
const POWERS = (SETTINGS.find((s) => s.name === "ability") as Choice).choices;

export class Hud {
  private hud = $("hud");
  private alive = $("alive");
  private dots: HTMLElement[] = [];
  private ready = new Map<HTMLElement, number>();
  private local = new Vector3();
  private projected = new Vector3();
  private message = $("message");
  private arrow = $("arrow");
  private speed = $("ball-speed");
  private frames = $("frames");
  private counted = 0;
  private since = 0;
  private hide = 0;
  private texts = new Map<Element, string>();

  open(game: Match) {
    this.dots = game.players.map(() => document.createElement("i"));
    this.alive.replaceChildren(...this.dots);
    this.message.classList.remove("on");
    const { kind } = game.you.power;
    $("power").hidden = kind === "none";
    $("power").querySelector("b")!.textContent = POWERS[kind];
  }
  /** Something of everything, to see where it goes. */
  sample(rate: boolean) {
    this.alive.replaceChildren(...["you", "target", "", "out"].map((className) => Object.assign(document.createElement("i"), { className })));
    this.hud.classList.remove("watching");
    this.speed.classList.remove("yours");
    this.text(this.speed, "128");
    this.text($("score"), "Won 2 of 5 rounds");
    this.text(this.frames, rate ? "144 fps" : "");
    this.message.textContent = "You won the round";
    this.message.classList.remove("won");
    this.arrow.style.visibility = "hidden";
  }
  /** `won` is said in green. */
  say(text: string, won = false) {
    this.message.textContent = text;
    this.message.classList.toggle("won", won);
    this.message.classList.add("on");
    clearTimeout(this.hide);
    this.hide = window.setTimeout(() => this.message.classList.remove("on"), 1800);
  }
  private text(element: Element, text: string) {
    if (this.texts.get(element) === text) return;
    this.texts.set(element, text);
    element.textContent = text;
  }

  update(game: Match, camera: PerspectiveCamera, ball: Vector3 | null) {
    const { you, players, target } = game;
    let living = 0, here = 0;
    for (let i = 0; i < players.length; i++) {
      const p = players[i], dot = this.dots[i], state = `${p === you ? "you " : ""}${!p.alive ? "out" : p === target && game.ball ? "target" : ""}`;
      if (dot.hidden !== p.gone) dot.hidden = p.gone;
      if (!p.gone) here++;
      if (p.alive) living++;
      if (dot.className !== state) dot.className = state;
    }
    const label = `${living} of ${here} still in`;
    if (this.alive.getAttribute("aria-label") !== label) this.alive.setAttribute("aria-label", label);
    this.text($("score"), game.rounds ? `Won ${you.wins} of ${game.rounds} ${game.rounds === 1 ? "round" : "rounds"}` : "");
    this.hud.classList.toggle("watching", !you.alive);
    this.text(this.speed, game.ball ? game.speed.toFixed(0) : "");
    this.speed.classList.toggle("yours", target === you && !!game.ball);

    const can = you.abilities;
    this.ability($("deflect"), can.deflecting, can.deflectWait, can.down ? can.times.down : can.times.lock);
    this.ability($("dash"), you.body.dashing, can.dashWait, can.times.dash);
    this.ability($("power"), false, you.power.wait, you.power.full);
    this.point(camera, target === you && you.alive ? ball : null);
  }
  /** Counts frames, and shows how many there were every half second. */
  rate(now: number) {
    this.counted++;
    const passed = now - this.since;
    if (passed < 500) return;
    // the first count began before it was shown
    if (passed < 1000) this.text(this.frames, `${Math.round((this.counted * 1000) / passed)} fps`);
    this.since = now;
    this.counted = 0;
  }
  noRate() {
    this.text(this.frames, "");
  }
  private ability(box: HTMLElement, on: boolean, wait: number, full: number) {
    box.classList.toggle("on", on);
    box.classList.toggle("wait", !on && wait > 0);
    const ready = 1 - Math.min(1, wait / full);
    if (this.ready.get(box) === ready) return;
    this.ready.set(box, ready);
    box.style.setProperty("--ready", String(ready));
  }
  /** Points to the ball when it's after you and out of view. */
  private point(camera: PerspectiveCamera, ball: Vector3 | null) {
    const p = ball && this.local.copy(ball).applyMatrix4(camera.matrixWorldInverse);
    const seen = p && p.z < 0 && this.projected.copy(p).applyMatrix4(camera.projectionMatrix);
    const hidden = !p || (seen && Math.abs(seen.x) < 0.95 && Math.abs(seen.y) < 0.95);
    this.arrow.style.visibility = hidden ? "hidden" : "visible";
    if (hidden) return;
    const a = Math.atan2(p.x, p.y || 0.001), far = Math.min(innerWidth, innerHeight) * 0.24;
    this.arrow.style.transform = `translate(${Math.sin(a) * far}px, ${-Math.cos(a) * far}px) rotate(${a}rad)`;
  }
}
