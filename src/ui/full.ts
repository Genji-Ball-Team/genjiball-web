// Full screen: the whole page, so that the HUD comes along. The choice is remembered, but browsers only allow it after a
// click or a key, so it comes back with Play and Resume.
import { keep, type Picks } from "./menu.ts";

interface Keyboard { lock?(codes: string[]): Promise<void> }

export class Full {
  readonly possible = document.fullscreenEnabled === true;
  private toggle = document.getElementById("full") as HTMLInputElement;
  /** We asked for it to end. */
  private ours = false;

  /** `left` is called when it ended some other way, and says if a game was interrupted: then it comes back with Resume. */
  constructor(private picks: Picks, left: () => boolean) {
    for (const e of document.querySelectorAll<HTMLElement>(".full")) e.hidden = !this.possible;
    this.toggle.checked = picks.full;
    this.toggle.addEventListener("change", () => this.want(this.toggle.checked));
    document.addEventListener("fullscreenchange", () => {
      if (!this.on && !this.ours && !left()) this.remember(false);
      this.ours = false;
    });
  }
  get on() { return !!document.fullscreenElement; }
  private remember(full: boolean) {
    this.picks.full = this.toggle.checked = full;
    keep();
  }
  want(full: boolean) {
    this.remember(full);
    if (full) void this.enter();
    else if (this.on) {
      this.ours = true;
      void document.exitFullscreen();
    }
  }
  /** With Play and Resume. */
  async enter() {
    if (!this.possible || !this.picks.full || this.on) return;
    try {
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
      // where it can, the browser leaves these to the game: Esc then only pauses, and Ctrl + W doesn't close the tab
      const ours = Object.values(this.picks.keys).flat().filter((code) => !/^(mouse|wheel)/.test(code));
      await (navigator as { keyboard?: Keyboard }).keyboard?.lock?.(["Escape", ...ours]);
    } catch { /* not allowed now: the game works without it */ }
  }
}
