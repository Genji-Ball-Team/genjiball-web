// The replay screen: plays a film over and over, from your eyes, behind the ball or over the arena, and saves it as a video.
import type { GbButton } from "@genji-ball-team/ui/button.js";
import type { GbSegmented } from "@genji-ball-team/ui/segmented.js";
import { Vector3 } from "three";
import { ISLAND } from "../sim/ball.ts";
import { TICK } from "../sim/math.ts";
import type { Sound } from "../sound.ts";
import type { Show } from "../view/show.ts";
import type { Stage } from "../view/stage.ts";
import { TICKS, type Film } from "./tape.ts";
import { Video } from "./video.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
/** Seconds the last moment stays before it starts again, and the least there is of a film. */
const HOLD = 0.7, SHORTEST = Math.round(1 / TICK);
const to = new Vector3(), at = new Vector3(), UP = new Vector3(0, 1, 0);

export class Replay {
  private film: Film | null = null;
  private owed = 0;
  private held = 0;
  /** The part that plays, in ticks. */
  private from = 0;
  private to = 0;
  private view = $<GbSegmented>("replay-view");
  private ends = [$<HTMLInputElement>("replay-from"), $<HTMLInputElement>("replay-to")] as const;
  private line = $("replay-line");
  private save = $<GbButton>("replay-save");
  private button = $<GbButton>("replay-pause");
  private paused = false;
  private video: Video | null = null;
  /** Behind the ball: which way it goes, smoothed, and where it was last. */
  private way = new Vector3(0, 0, 1);
  private last: Vector3 | null = null;
  private seconds = 0;
  private jump = true; // the camera goes straight to its place

  /** `eyes` puts the camera where you had it. */
  constructor(private show: Show, private stage: Stage, private canvas: HTMLCanvasElement, private sound: Sound, private eyes: (film: Film, part: number, time: number, dt: number) => void) {
    this.view.addEventListener("change", () => (this.jump = true));
    this.ends.forEach((input, i) => input.addEventListener("input", () => {
      const v = input.valueAsNumber;
      if (i) this.to = Math.max(v, this.from + SHORTEST);
      else this.from = Math.min(v, this.to - SHORTEST);
      this.marks();
      // the start of what you picked, or its end
      this.start(i ? Math.max(this.from, this.to - SHORTEST) : this.from);
    }));
    this.button.addEventListener("click", () => this.pause());
    this.save.hidden = !Video.kind;
    this.save.addEventListener("click", () => (this.video ? this.stop() : this.record()));
    document.addEventListener("visibilitychange", () => this.video?.hold(document.hidden));
  }

  /** Stands still, or goes on. A video plays through. */
  pause(paused = !this.paused) {
    this.paused = paused && !this.video;
    this.button.classList.toggle("paused", this.paused);
    this.button.setAttribute("aria-label", this.paused ? "Play" : "Pause");
  }
  open(film: Film) {
    this.pause(false);
    this.film = film;
    this.from = 0;
    this.to = film.length - 1;
    for (const input of this.ends) input.max = String(this.to);
    this.view.value = "you";
    this.last = null;
    this.seconds = 0;
    this.marks();
    this.start(0);
  }
  close() {
    this.stop();
    this.film = null;
    this.sound.ball(null);
  }
  private start(tick: number) {
    this.film!.start(tick);
    this.show.open(this.film!);
    this.owed = this.held = 0;
    this.jump = true;
  }
  private marks() {
    const { from, to } = this, end = this.film!.length - 1;
    [this.ends[0].valueAsNumber, this.ends[1].valueAsNumber] = [from, to];
    this.line.style.setProperty("--from", String(from / end));
    this.line.style.setProperty("--to", String(to / end));
    $("replay-long").textContent = `${((to - from) * TICK).toFixed(1)} s`;
  }

  frame(time: number, dt: number) {
    const { film, show, stage: { camera } } = this, passed = dt;
    if (!film) return;
    // the last moment stays for a bit
    if (this.paused) dt = 0;
    if (film.now >= this.to) {
      this.held += dt;
      if (this.held > HOLD) {
        if (this.video) void this.finish();
        this.start(this.from);
      }
    } else for (this.owed += dt; this.owed >= TICK && film.now < this.to; this.owed -= TICK) {
      film.go(film.now + 1);
      show.ticked(film, camera.position);
      if (!film.cut) continue;
      film.events = [];
      show.ticked(film, camera.position);
    }
    const part = film.now >= this.to ? 1 : this.owed / TICK;
    show.draw(film, part, camera, time, dt, null);
    this.look(film, part, time, passed);
    camera.updateMatrixWorld();
    const ball = show.ball.at, side = ball ? to.copy(ball).applyMatrix4(camera.matrixWorldInverse).normalize().x : 0;
    this.sound.ball(ball && !this.held && !this.paused ? ball.distanceTo(camera.position) : null, film.speed, side);
    this.line.style.setProperty("--now", String(Math.min(1, (film.now + part - 1) / (film.length - 1))));
  }
  /** Right after the canvas was drawn. */
  drawn() {
    const film = this.film!;
    this.video?.frame(film.ball ? film.speed.toFixed(0) : "", film.target === film.you);
  }

  // --- where it's seen from ---

  private look(film: Film, part: number, time: number, dt: number) {
    const { stage, show } = this, { camera } = stage, view = this.view.value, first = this.jump;
    this.jump = false;
    this.seconds += dt;
    if (view === "you") return this.eyes(film, part, time, dt);
    show.fighterOf(film.you).fighter.firstPerson = false;
    stage.shift = stage.rise = 0;
    const ball = show.ball.at;
    if (ball) {
      if (!this.last) this.way.set(0, 0, 0);
      else if (ball.distanceToSquared(this.last) > 1e-6) this.way.lerp(at.subVectors(ball, this.last).normalize(), 1 - Math.exp(-9 * dt));
      this.last = (this.last ?? new Vector3()).copy(ball);
    }
    if (view === "ball" && this.last && this.way.lengthSq() > 1e-4) {
      stage.fov = 90;
      const way = at.copy(this.way).normalize();
      camera.position.copy(this.last).addScaledVector(way, -6.5).addScaledVector(UP, 2);
      if (Math.max(Math.abs(camera.position.x), Math.abs(camera.position.z)) < ISLAND + 0.5) camera.position.y = Math.max(0.35, camera.position.y);
      camera.lookAt(to.copy(this.last).addScaledVector(way, 7));
      return;
    }
    // slowly round the arena
    stage.fov = 75;
    const turn = 0.7 + this.seconds * 0.13;
    to.set(Math.sin(turn) * 24, 9.5, Math.cos(turn) * 24);
    camera.position.lerp(to, first ? 1 : 1 - Math.exp(-4 * dt));
    camera.lookAt(0, 0.6, 0);
  }

  // --- the video ---

  private record() {
    this.pause(false);
    this.start(this.from);
    this.video = new Video(this.canvas, this.sound.tap());
    this.video.start();
    this.saving();
  }
  private saving() {
    this.save.textContent = this.video ? "Cancel" : "Save video";
    this.save.setAttribute("variant", this.video ? "secondary" : "primary");
    document.body.toggleAttribute("data-filming", !!this.video);
    for (const input of this.ends) input.disabled = !!this.video;
    this.button.disabled = !!this.video;
  }
  /** Without keeping it. */
  private stop() {
    void this.video?.stop();
    this.video = null;
    this.saving();
  }
  private async finish() {
    const { video } = this;
    this.video = null;
    this.saving();
    const file = await video!.stop(), href = URL.createObjectURL(file);
    Object.assign(document.createElement("a"), { href, download: file.name }).click();
    setTimeout(() => URL.revokeObjectURL(href), 60_000);
  }
}
/** Enough to look at. */
export const enough = (ticks: number) => ticks > SHORTEST && ticks <= TICKS;
