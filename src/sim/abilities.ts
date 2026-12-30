// Deflect and dash as Overwatch runs them under v1.3.3's rules. Times are in ticks, measured from Overwatch recordings.
import { ticks } from "./math.ts";
import { DEFAULTS, type Rules } from "./rules.ts";

/** All of them in ticks. */
const timesOf = (rules: Rules) => ({
  /** Plus the tick its rule takes to notice. */
  deflect: ticks(rules.window) + 1,
  /** After a deflect, both abilities are locked. */
  lock: ticks(rules.lockout),
  /** From the end of a dash. */
  dash: ticks(rules.dashCooldown),
  down: rules.knockdown > 0 ? ticks(rules.knockdown) : 0,
  downAgain: ticks(rules.knockdownAgain),
});
/** A press this many ticks early still counts. */
const EARLY = 8;

export class Abilities {
  tick = 0;
  readonly times: ReturnType<typeof timesOf>;
  private deflectEnd = 0;
  private lockStart = 0;
  private lockEnd = 0;
  private dashReady = 0;
  private upAgain = 0;
  private noKnockUntil = 0;
  private dashAsked = -1;
  private deflectAsked = -1;
  private wasDashing = false;
  private dashFree = false; // earned back during the dash: no wait after it
  private wakes = 0;

  constructor(rules: Rules = DEFAULTS) {
    this.times = timesOf(rules);
  }

  get deflecting() { return this.tick < this.deflectEnd; }
  get down() { return this.tick < this.upAgain; }
  get asleep() { return this.tick < this.wakes; }
  get locked() { return this.tick >= this.lockStart && this.tick < this.lockEnd; }
  get canDeflect() { return !this.locked && !this.down; }
  get canDash() { return this.canDeflect && this.tick >= this.dashReady; }
  /** Ticks until each can be used again, for the HUD. */
  get deflectWait() { return Math.max(0, (this.locked ? Math.max(this.lockEnd, this.upAgain) : this.upAgain) - this.tick); }
  get dashWait() { return Math.max(this.deflectWait, this.dashReady - this.tick); }

  /** Takes this tick's presses. True when a dash starts. */
  step(dashing: boolean, dash: boolean, deflect: boolean, rooted = false) {
    this.tick++;
    if (this.wasDashing && !dashing) this.dashReady = this.tick - 1 + (this.dashFree ? 0 : this.times.dash);
    this.wasDashing = dashing;
    if (dash) this.dashAsked = this.tick + EARLY;
    if (deflect) this.deflectAsked = this.tick + EARLY;
    if (this.tick <= this.dashAsked && !dashing && !rooted && this.canDash) {
      this.dashAsked = -1;
      this.dashFree = false;
      this.deflectEnd = Math.min(this.deflectEnd, this.tick); // a dash ends the deflect, its lock still comes
      return true;
    }
    if (this.tick <= this.deflectAsked && !dashing && !this.deflecting && this.canDeflect) this.startDeflect();
    return false;
  }
  startDeflect() {
    this.deflectAsked = -1;
    this.deflectEnd = this.lockStart = this.tick + this.times.deflect;
    this.lockEnd = this.lockStart + this.times.lock;
  }
  /** Dashing into the ball knocks you down. False when it happened a moment ago. */
  knockDown() {
    if (this.tick < this.noKnockUntil) return false;
    const { down, downAgain } = this.times;
    if (down) this.drop(down);
    this.noKnockUntil = this.tick + downAgain;
    return down > 0;
  }
  sleep(seconds: number) {
    if (seconds <= 0) return;
    this.drop(ticks(seconds));
    this.wakes = this.upAgain;
  }
  /** Down for so many ticks, which ends a deflect. Its lock still comes. */
  private drop(down: number) {
    this.upAgain = Math.max(this.upAgain, this.tick + down);
    this.deflectEnd = Math.min(this.deflectEnd, this.tick);
  }
  /** Out: nothing it was doing goes on. */
  end() {
    this.upAgain = this.wakes = Math.min(this.upAgain, this.tick);
    this.deflectEnd = Math.min(this.deflectEnd, this.tick);
    this.dashAsked = this.deflectAsked = -1;
  }
  resetDash() {
    this.dashReady = this.tick;
    this.dashFree = true;
  }
}
