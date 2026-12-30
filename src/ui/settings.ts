// The settings panel, behind a button on the menu and on the pause screen: tabs, and the keys. What the sliders and
// switches do is in main.ts, the graphics tab in graphics.ts.
import type { GbSegmented } from "@genji-ball-team/ui/segmented.js";
import { ACTIONS, SLOTS, bind, defaults, nameOf, wheel, type Action } from "../keys.ts";
import { keep, type Picks } from "./menu.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const kbd = (code: string) => Object.assign(document.createElement("kbd"), { textContent: nameOf(code) });

export class Settings {
  private opener: HTMLElement | null = null;
  private tabs = $<GbSegmented>("tabs");
  private stop: (() => void) | null = null; // waiting for a key

  /** `turned`: it was opened or closed. */
  constructor(private picks: Picks, private turned: () => void) {
    for (const button of document.querySelectorAll<HTMLElement>(".open-settings")) button.addEventListener("click", () => this.open(button));
    $("settings-back").addEventListener("click", () => this.close());
    addEventListener("keydown", (e) => e.key === "Escape" && this.close());
    this.tabs.addEventListener("change", () => this.tab());
    $("reset-keys").addEventListener("click", () => {
      picks.keys = defaults();
      this.changed();
    });
    this.tab();
    this.show();
  }
  private tab() {
    this.stop?.();
    for (const part of document.querySelectorAll<HTMLElement>("#settings [data-tab]")) part.hidden = part.dataset.tab !== (this.tabs.value || "game");
  }
  private open(button: HTMLElement) {
    this.opener = button;
    document.body.dataset.settings = "";
    this.turned();
    this.tabs.querySelector<HTMLElement>("[aria-checked=true]")?.focus();
  }
  close() {
    if (!this.opener) return;
    this.stop?.();
    delete document.body.dataset.settings;
    this.opener.focus();
    this.opener = null;
    this.turned();
  }

  // --- keys ---

  private changed() {
    keep();
    this.show();
  }
  /** The keys in the panel, and everywhere else they are named. */
  private show() {
    const { keys } = this.picks;
    $("bindings").replaceChildren(...(Object.keys(ACTIONS) as Action[]).map((action) => {
      const row = document.createElement("div"), name = Object.assign(document.createElement("span"), { textContent: ACTIONS[action] });
      if (action === "full") {
        row.className = "full";
        row.hidden = !document.fullscreenEnabled;
      }
      row.append(name, ...Array.from({ length: SLOTS }, (_, slot) => {
        const code = keys[action][slot], button = Object.assign(document.createElement("button"), { type: "button", className: "bind", textContent: code ? nameOf(code) : "–" });
        button.setAttribute("aria-label", `${ACTIONS[action]}: ${code ? nameOf(code) : "nothing"}`);
        button.addEventListener("click", () => this.wait(button, action, slot));
        return button;
      }));
      return row;
    }));
    // data-keys="deflect" names all its keys, more than one action the first of each
    for (const e of document.querySelectorAll<HTMLElement>("[data-keys]")) {
      const actions = e.dataset.keys!.split(" ") as Action[];
      e.replaceChildren(...(actions.length > 1 ? actions.flatMap((a) => keys[a].slice(0, 1)) : keys[actions[0]]).map(kbd));
    }
    for (const e of document.querySelectorAll<HTMLElement>("[data-key]")) {
      const code = keys[e.dataset.key as Action][0];
      e.textContent = code ? nameOf(code) : "";
      e.style.display = code ? "" : "none";
    }
  }
  /** The next key or mouse button goes into this slot. Esc leaves it as it was, Backspace empties it. */
  private wait(button: HTMLElement, action: Action, slot: number) {
    this.stop?.();
    button.textContent = "Press a key";
    button.classList.add("on");
    const end = new AbortController(), how = { capture: true, passive: false, signal: end.signal };
    const done = () => {
      this.stop = null;
      end.abort();
      this.show();
      $("bindings").querySelectorAll<HTMLElement>(`div:nth-child(${Object.keys(ACTIONS).indexOf(action) + 1}) > .bind`)[slot].focus();
    };
    const got = (e: Event, code: string) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (code === "Backspace") this.picks.keys[action].splice(slot, 1);
      else if (code && code !== "Escape") bind(this.picks.keys, action, slot, code);
      keep();
      done();
    };
    this.stop = done;
    addEventListener("keydown", (e) => got(e, e.code), how);
    addEventListener("wheel", (e) => got(e, wheel(e)), how);
    addEventListener("mousedown", (e) => {
      // what the button does next must not happen: press something, open a menu, or go back a page
      const over = new AbortController(), eat = (c: Event) => (c.preventDefault(), c.stopImmediatePropagation());
      for (const next of ["mouseup", "click", "contextmenu"]) addEventListener(next, eat, { capture: true, signal: over.signal });
      addEventListener("pointerup", () => setTimeout(() => over.abort(), 60), { once: true });
      addEventListener("pointerdown", () => over.abort(), { capture: true, once: true });
      got(e, `mouse${e.button}`);
    }, how);
  }
}
