// Mouse and keyboard, or fingers, to what the player wants.
import { defaults, wheel, type Action } from "./keys.ts";
import type { Input as Wanted } from "./sim/game.ts";
import { clamp, type Vec } from "./sim/math.ts";

/** Degrees per mouse count at Overwatch sensitivity 1. The figure sensitivity converters use; not measured here. */
const OVERWATCH = 0.0066;
const TOUCH_TURN = 0.3; // degrees per pixel
const STEEPEST = 89;
const RAD = Math.PI / 180;

/** The way these degrees look. */
export function facingOf(yaw: number, pitch: number): Vec {
  const c = Math.cos(pitch * RAD);
  return [Math.sin(yaw * RAD) * c, Math.sin(pitch * RAD), Math.cos(yaw * RAD) * c];
}

export class Input {
  yaw = 0;
  pitch = 0;
  sensitivity = 5;
  touchSensitivity = 1;
  /** Up is down. */
  invert = false;
  keys = defaults();
  /** An action's key was pressed, or Esc. */
  onPress: (what: Action | "escape") => void = () => {};
  onLeave: () => void = () => {};
  /** Pixels looked around with a finger. */
  dragged = 0;
  private held = new Set<string>();
  /** Pressed since the last tick: a tap shorter than a tick still counts. */
  private fresh = new Set<string>();
  private jumps = 0;
  private stick = { x: 0, y: 0 };
  private lift = () => {}; // every finger

  constructor(private canvas: HTMLElement) {
    document.addEventListener("pointerlockchange", () => {
      if (this.locked) return;
      this.release();
      this.onLeave();
    });
    document.addEventListener("mousemove", (e) => this.locked && this.look(e.movementX, e.movementY, OVERWATCH * this.sensitivity));
    document.addEventListener("mousedown", (e) => this.locked && this.press(`mouse${e.button}`));
    document.addEventListener("mouseup", (e) => {
      if (this.locked) e.preventDefault(); // side buttons would go back a page
      this.held.delete(`mouse${e.button}`);
    });
    document.addEventListener("wheel", (e) => {
      const code = wheel(e);
      if (!this.locked || !e.deltaY || this.held.has(code)) return;
      this.press(code);
      setTimeout(() => this.held.delete(code), 40); // a wheel has no "up": long enough for a tick to see it
    }, { passive: true });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    addEventListener("keydown", (e) => {
      if (!this.locked) return;
      e.preventDefault();
      if (e.repeat) return;
      if (e.code === "Escape") return this.onPress("escape");
      this.press(e.code);
    });
    addEventListener("keyup", (e) => this.held.delete(e.code));
    addEventListener("blur", () => this.release());
  }

  private hold(code: string) {
    this.held.add(code);
    this.fresh.add(code);
  }
  private press(code: string) {
    this.hold(code);
    for (const action of Object.keys(this.keys) as Action[]) {
      if (!this.keys[action].includes(code)) continue;
      if (action === "jump") this.jumps++;
      this.onPress(action);
    }
  }

  get locked() { return document.pointerLockElement === this.canvas; }
  /** The browser refuses for a moment after Esc, so this tries again, for as long as it's `wanted`. */
  async lock(wanted: () => boolean, tries = 4): Promise<boolean> {
    for (; tries > 0 && wanted(); tries--) {
      for (const options of [{ unadjustedMovement: true }, undefined]) {
        try {
          await this.canvas.requestPointerLock(options);
          if (this.locked) return true;
        } catch { /* no raw mouse input, or too soon */ }
      }
      await new Promise((done) => setTimeout(done, 450));
    }
    return this.locked;
  }

  lookAlong([x, y, z]: Vec) {
    this.yaw = Math.atan2(x, z) / RAD;
    this.pitch = Math.asin(clamp(y, -1, 1)) / RAD;
  }
  get facing() { return facingOf(this.yaw, this.pitch); }
  private look(x: number, y: number, degrees: number) {
    this.yaw -= x * degrees;
    this.pitch = clamp(this.pitch - (this.invert ? -y : y) * degrees, -STEEPEST, STEEPEST);
  }
  /** Nothing is held any more. */
  release() {
    this.held.clear();
    this.forget();
    this.lift();
  }
  /** Presses that weren't used, while you are out. */
  forget() {
    this.fresh.clear();
    this.jumps = 0;
  }

  /** What is wanted this tick. A press of jump counts once. */
  take(): Wanted {
    const down = (code: string) => this.held.has(code) || this.fresh.has(code);
    const on = (action: Action, button = "") => down(button) || this.keys[action].some(down);
    const jump = this.jumps > 0;
    if (jump) this.jumps--;
    const wanted = {
      left: Number(on("left")) - Number(on("right")) - this.stick.x,
      forward: Number(on("forward")) - Number(on("back")) - this.stick.y,
      facing: this.facing,
      crouch: on("crouch"),
      jump,
      deflect: on("deflect", "touchDeflect"),
      dash: on("dash", "touchDash"),
      hold: on("jump", "touchJump"),
      power: on("power", "touchPower"),
    };
    this.fresh.clear();
    return wanted;
  }

  /** Left half moves, right half looks, buttons do the rest. */
  addTouch(stick: HTMLElement, buttons: Record<"touchDeflect" | "touchDash" | "touchPower" | "touchJump", HTMLElement>) {
    const knob = stick.firstElementChild as HTMLElement;
    const fingers = new Map<number, { move: boolean; x: number; y: number }>();
    const steer = (x: number, y: number) => {
      const far = Math.max(1, Math.hypot(x, y) / 46);
      this.stick = { x: x / far / 46, y: y / far / 46 };
      knob.style.translate = `${x / far}px ${y / far}px`;
    };
    this.canvas.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse") return;
      const move = e.clientX < innerWidth * 0.45;
      if (move && [...fingers.values()].some((f) => f.move)) return; // one thumb moves
      fingers.set(e.pointerId, { move, x: e.clientX, y: e.clientY });
    });
    addEventListener("pointermove", (e) => {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      if (f.move) return steer(e.clientX - f.x, e.clientY - f.y);
      this.look(e.clientX - f.x, e.clientY - f.y, TOUCH_TURN * this.touchSensitivity);
      this.dragged += Math.hypot(e.clientX - f.x, e.clientY - f.y);
      f.x = e.clientX;
      f.y = e.clientY;
    });
    const up = (e: PointerEvent) => {
      if (fingers.get(e.pointerId)?.move) steer(0, 0);
      fingers.delete(e.pointerId);
    };
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    const on = Object.entries(buttons).map(([name, button]) => {
      const ids = new Set<number>();
      button.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        if (name === "touchJump") this.jumps++;
        this.hold(name);
        ids.add(e.pointerId);
        button.classList.add("held");
      });
      for (const end of ["pointerup", "pointercancel", "pointerleave"] as const) button.addEventListener(end, (e) => {
        if (!ids.delete(e.pointerId) || ids.size) return;
        this.held.delete(name);
        button.classList.remove("held");
      });
      return () => {
        ids.clear();
        button.classList.remove("held");
      };
    });
    this.lift = () => {
      fingers.clear();
      steer(0, 0);
      for (const off of on) off();
    };
  }
}
