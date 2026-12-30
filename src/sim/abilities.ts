// Deflect and dash as Overwatch runs them under v1.3.3's rules. Times are in ticks, measured from Overwatch recordings.
import { ticks } from "./math.ts";

/** Deflect lasts 0.3 s, plus the tick its rule takes to notice. */
export const DEFLECT_TICKS = 20;
/** After a deflect, both abilities are locked. */
export const LOCK_TICKS = ticks(0.5);
/** From the end of a dash. */
export const DASH_COOLDOWN = ticks(3.04);
const KNOCKDOWN = ticks(1);
const KNOCKDOWN_AGAIN = ticks(0.6);
/** A press this many ticks early still counts. */
const EARLY = 8;

export class Abilities {
  tick = 0;
  private deflectEnd = 0;
  private lockStart = 0;
  private lockEnd = 0;
  private dashReady = 0;
  private upAgain = 0;
  private noKnockUntil = 0;
  private dashAsked = -1;
  private deflectAsked = -1;
  private wasDashing = false;

  get deflecting() { return this.tick < this.deflectEnd; }
  get down() { return this.tick < this.upAgain; }
  get locked() { return this.tick >= this.lockStart && this.tick < this.lockEnd; }
  get canDeflect() { return !this.locked && !this.down; }
  get canDash() { return this.canDeflect && this.tick >= this.dashReady; }
  /** Ticks until each can be used again, for the HUD. */
  get deflectWait() { return Math.max(0, (this.locked ? Math.max(this.lockEnd, this.upAgain) : this.upAgain) - this.tick); }
  get dashWait() { return Math.max(this.deflectWait, this.dashReady - this.tick); }

  /** Takes this tick's presses. True when a dash starts. */
  step(dashing: boolean, dash: boolean, deflect: boolean) {
    this.tick++;
    if (this.wasDashing && !dashing) this.dashReady = this.tick - 1 + DASH_COOLDOWN;
    this.wasDashing = dashing;
    if (dash) this.dashAsked = this.tick + EARLY;
    if (deflect) this.deflectAsked = this.tick + EARLY;
    if (this.tick <= this.dashAsked && !dashing && this.canDash) {
      this.dashAsked = -1;
      this.deflectEnd = Math.min(this.deflectEnd, this.tick); // a dash ends the deflect, its lock still comes
      return true;
    }
    if (this.tick <= this.deflectAsked && !dashing && !this.deflecting && this.canDeflect) this.startDeflect();
    return false;
  }
  startDeflect() {
    this.deflectAsked = -1;
    this.deflectEnd = this.lockStart = this.tick + DEFLECT_TICKS;
    this.lockEnd = this.lockStart + LOCK_TICKS;
  }
  /** Dashing into the ball knocks you down. False when it happened a moment ago. */
  knockDown() {
    if (this.tick < this.noKnockUntil) return false;
    this.upAgain = this.tick + KNOCKDOWN;
    this.noKnockUntil = this.tick + KNOCKDOWN_AGAIN;
    return true;
  }
  resetDash() {
    this.dashReady = this.tick;
  }
}
