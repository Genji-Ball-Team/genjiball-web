// Draws a game: moves everything between the last two ticks and plays what happened.
import { CanvasTexture, Color, Mesh, MeshBasicMaterial, RingGeometry, Sprite, SpriteMaterial, SRGBColorSpace, Vector3, type PerspectiveCamera, type Scene } from "three";
import { ISLAND } from "../sim/ball.ts";
import { aimedAt, type GameEvent } from "../sim/game.ts";
import { TICK, type Vec } from "../sim/math.ts";
import type { Sound } from "../sound.ts";
import { BallView } from "./ball.ts";
import { Effects } from "./effects.ts";
import { Fighter, type Motion } from "./fighter.ts";
import { C, colour } from "./theme.ts";

/** Just above the unseen water players float on. */
const FLOAT = -0.14;
/** Further than this in one tick is a teleport: not smoothed. */
const TELEPORT = 9;
const v3 = (v: Vec) => new Vector3(...v);
const ballAt = new Vector3(), ballSpeed = new Vector3();
/** What is drawn of a game: a running one, or a replay (replay/tape.ts). */
export interface Actor {
  readonly id: number;
  alive: boolean;
  readonly body: { at: Vec; velocity: Vec; facing: Vec; grounded: boolean; crouching: boolean; readonly dashing: boolean };
  readonly abilities: { readonly down: boolean; readonly times: { readonly deflect: number } };
}
export interface Played {
  readonly players: readonly Actor[];
  readonly you: Actor;
  /** Where to draw someone, when that's not just where they are. */
  drawnAt?(p: Actor): Vec | undefined;
  target: Actor | null;
  ball: { at: Vec } | null;
  speed: number;
  counting: boolean;
  countdown: number;
  events: GameEvent<Actor>[];
}
interface Shown { fighter: Fighter; from: Vector3; to: Vector3; swing: number; ripple: number; motion: Motion }

export class Show {
  readonly ball: BallView;
  readonly effects: Effects;
  /** 0 to 1, fades by itself. */
  shake = 0;
  /** A ring under who your deflect would go to. */
  aims = true;
  private shown = new Map<Actor, Shown>();
  private ballFrom: Vector3 | null = null;
  private ballTo: Vector3 | null = null;
  private count = new Countdown();
  private chased = ringOnFloor("down", 0.62, 0.74);
  private aimed = ringOnFloor("green", 0.6, 0.65);
  private counted = 0;

  constructor(private scene: Scene, private sound: Sound) {
    this.ball = new BallView(scene);
    this.effects = new Effects(scene);
    scene.add(this.count.sprite, this.chased, this.aimed);
  }

  /** Takes the game away without ending it, to show something else. The function brings it back. */
  aside() {
    const { shown, ballFrom, ballTo } = this, trail = this.ball.trail;
    for (const { fighter } of shown.values()) this.scene.remove(fighter.group);
    this.shown = new Map();
    this.close();
    return () => {
      this.close();
      for (const { fighter } of shown.values()) this.scene.add(fighter.group);
      Object.assign(this, { shown, ballFrom, ballTo });
      this.ball.trail = trail;
    };
  }
  open(game: Played) {
    this.close();
    // out before we came: nothing to see until they are back
    for (const p of game.players) if (p.alive || p === game.you) this.enter(p, p === game.you);
  }
  private enter(p: Actor, you: boolean) {
    const fighter = new Fighter(you), at = v3(p.body.at);
    this.scene.add(fighter.group);
    fighter.group.visible = p.alive;
    this.shown.set(p, {
      fighter, from: at.clone(), to: at, swing: -1, ripple: 0,
      motion: { at: at.clone(), velocity: new Vector3(), facing: new Vector3(), grounded: false, crouching: false, dashing: false, down: false, deflect: -1, chased: false },
    });
  }
  close() {
    for (const { fighter } of this.shown.values()) {
      this.scene.remove(fighter.group);
      fighter.dispose();
    }
    this.shown.clear();
    this.ballFrom = this.ballTo = null;
    this.count.sprite.visible = this.chased.visible = this.aimed.visible = false;
    this.ball.update(null, new Vector3(), false, undefined as never, 0, 1);
    this.effects.clear();
    this.shake = 0;
  }

  /** Right after a tick. `ear` is where sounds are heard. */
  ticked(game: Played, ear: Vector3) {
    for (const p of game.players) if (p.alive && !this.shown.has(p)) this.enter(p, false);
    for (const [p, s] of this.shown) {
      s.from.copy(s.to);
      s.to.fromArray(game.drawnAt?.(p) ?? p.body.at);
      if (s.from.distanceTo(s.to) > TELEPORT) s.from.copy(s.to);
    }
    const was = this.ballTo;
    this.ballTo = game.ball ? v3(game.ball.at) : null;
    this.ballFrom = was ?? this.ballTo;
    for (const e of game.events) this.play(e, game, ear);
    if (game.counting && !game.ball) {
      const now = Math.ceil(game.countdown);
      if (now !== this.counted && now > 0 && now <= 3) this.sound.tick(false);
      this.counted = now;
    }
  }

  private play(e: GameEvent<Actor>, game: Played, ear: Vector3) {
    if ("player" in e && !this.shown.has(e.player)) return;
    const at = "at" in e ? v3(e.at) : new Vector3(), near = Math.min(1, 1.4 / (1 + ear.distanceTo(at) / 14));
    if (e.kind === "deflect") {
      const yours = e.player === game.you, tint = colour(yours ? "green" : "fg", 1.6);
      this.effects.slash(at, tint, yours ? 2.6 : 2);
      this.effects.spray(at, tint, 16, 9, v3(e.player.body.facing));
      this.sound.hit(game.speed, yours ? 1 : near);
      if (yours) this.shake = Math.max(this.shake, 0.35);
    } else if (e.kind === "swing") {
      this.shown.get(e.player)!.swing = 0;
      if (e.player === game.you) this.sound.swing();
    } else if (e.kind === "dash") {
      const { motion } = this.shown.get(e.player)!;
      this.effects.streak(v3(e.at), () => (e.player.body.dashing && e.player.alive ? motion.at : null), colour(e.player === game.you ? "green" : "soft"));
      if (e.player === game.you) this.sound.dash();
    } else if (e.kind === "bounce") {
      this.effects.ring(at.setY(Math.max(at.y, 0.03)), colour("fg", 0.9), 1.3, 0.4, true);
      this.effects.spray(at, colour("soft"), 6, 5);
      this.sound.bounce(near);
    } else if (e.kind === "skim") {
      this.effects.ring(at, colour("fg", 0.9), 2, 0.5, true);
    } else if (e.kind === "pad") {
      const tint = colour(e.player === game.you ? "green" : "soft", 1.2);
      this.effects.ring(at.setY(0.05), tint, 3.2, 0.5, true);
      this.effects.spray(at, tint, 10, 8, new Vector3(0, 1, 0));
      this.sound.bounce(near);
    } else if (e.kind === "power") {
      this.effects.ring(at.setY(at.y + 0.9), colour("green", 1.4), 2.4, 0.45);
      this.effects.spray(at, colour("green"), 18, 8);
      this.sound.dash();
    } else if (e.kind === "sleep") {
      this.effects.ring(at.setY(at.y + 0.9), colour("soft"), 2, 0.7);
      this.sound.lost();
    } else if (e.kind === "left") {
      const { fighter } = this.shown.get(e.player)!;
      if (!e.player.alive) fighter.group.visible = false;
    } else if (e.kind === "out") {
      const s = this.shown.get(e.player)!, middle = s.to.clone().setY(s.to.y + 0.8), tint = colour("down", 1.7);
      const push = middle.clone().sub(e.by ? v3(e.by.body.at) : at).setY(0).normalize().multiplyScalar(4);
      s.fighter.fall(push);
      this.effects.slash(middle, tint, 5);
      this.effects.ring(s.to.clone().setY(ground(s.to)), tint, 3.4, 0.6, true);
      this.effects.spray(middle, tint, 46, 13);
      this.sound.out(e.player === game.you ? 1 : near);
      this.shake = Math.max(this.shake, e.player === game.you ? 1 : 0.5 * near);
    } else if (e.kind === "spawn") {
      this.effects.ring(v3([0, 1.2, 0]), colour("fg"), 2.6, 0.5);
      this.sound.tick(true);
    }
  }

  /** `part` is how far we are between the last two ticks. */
  draw(game: Played, part: number, camera: PerspectiveCamera, time: number, dt: number, facing: Vec | null) {
    const { you, target } = game;
    for (const [p, s] of this.shown) {
      const m = s.motion;
      if (p.alive) {
        s.fighter.rise();
        s.fighter.group.visible = true;
        m.at.lerpVectors(s.from, s.to, part);
      }
      m.velocity.fromArray(p.body.velocity);
      m.facing.fromArray(p === you && facing && p.alive ? facing : p.body.facing);
      m.grounded = p.body.grounded || (p.body.at[1] < 0 && p.body.at[1] > -1);
      m.crouching = p.body.crouching;
      m.dashing = p.body.dashing;
      m.down = p.abilities.down;
      m.chased = target === p && !!game.ball;
      if (s.swing >= 0) s.swing += dt / (you.abilities.times.deflect * TICK);
      if (s.swing > 1) s.swing = -1;
      m.deflect = s.swing;
      s.fighter.update(m, time, dt);
      if (p.alive) this.effects.spot(m.at, 1.8, 0.75);
      // the water that holds players up can't be seen: ripples show it's there
      s.ripple -= dt;
      if (p.alive && s.ripple <= 0 && m.at.y < 0 && m.at.y > -1.3) {
        this.effects.ring(m.at.clone().setY(FLOAT), colour("soft", 0.8), 1.5, 0.9, true);
        s.ripple = 0.35;
      }
    }
    const at = this.ballTo && this.ballFrom ? ballAt.lerpVectors(this.ballFrom, this.ballTo, part) : null;
    if (at) ballSpeed.subVectors(this.ballTo!, this.ballFrom!).multiplyScalar(62.5);
    this.ball.update(at, ballSpeed, target === you, camera, time, dt);
    if (at) this.effects.spot(at, 0.5, 0.8);

    const chased = target?.alive ? this.shown.get(target) : undefined;
    this.chased.visible = !!chased;
    if (chased) this.chased.position.copy(chased.motion.at).setY(ground(chased.motion.at));
    const next = this.aims && facing && you.alive ? aimedAt(game.players, you, facing) : null, aimed = next && this.shown.get(next);
    this.aimed.visible = !!aimed;
    if (aimed) this.aimed.position.copy(aimed.motion.at).setY(ground(aimed.motion.at) + 0.005);
    this.count.show(game.ball || !game.counting ? 0 : Math.ceil(game.countdown), target === you, camera);
    this.shake = Math.max(0, this.shake - dt * 3.2);
    this.effects.update(camera, dt);
  }
  fighterOf = (p: Actor) => this.shown.get(p)!;
}

/** What someone there stands or floats on. */
const ground = ({ x, z }: Vector3) => (Math.max(Math.abs(x), Math.abs(z)) < ISLAND ? 0.02 : FLOAT);
function ringOnFloor(name: keyof typeof C, inner: number, outer: number) {
  const mesh = new Mesh(new RingGeometry(inner, outer, 64), new MeshBasicMaterial({ color: colour(name, 1.2), transparent: true, opacity: 0.9, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.visible = false;
  return mesh;
}

/** The seconds until the ball, above the middle of the arena. */
class Countdown {
  readonly sprite: Sprite;
  private canvas = Object.assign(document.createElement("canvas"), { width: 256, height: 256 });
  private texture = new CanvasTexture(this.canvas);
  private drawn = "";
  constructor() {
    this.texture.colorSpace = SRGBColorSpace;
    this.sprite = new Sprite(new SpriteMaterial({ map: this.texture, transparent: true, depthWrite: false }));
    this.sprite.position.set(0, 3.1, 0);
    this.sprite.visible = false;
  }
  show(seconds: number, yours: boolean, camera: PerspectiveCamera) {
    this.sprite.visible = seconds > 0;
    if (!seconds) return;
    this.sprite.scale.setScalar(Math.max(2.4, camera.position.distanceTo(this.sprite.position) * 0.16));
    const text = `${seconds}${yours}`;
    if (text === this.drawn) return;
    this.drawn = text;
    const g = this.canvas.getContext("2d")!;
    g.clearRect(0, 0, 256, 256);
    g.font = "800 230px Saira";
    g.fontStretch = "condensed";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = `#${new Color(yours ? C.down : C.fg).getHexString()}`;
    g.fillText(String(seconds), 128, 140);
    this.texture.needsUpdate = true;
  }
}
