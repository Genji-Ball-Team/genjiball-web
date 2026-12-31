// The settings panel, behind a button on the menu and on the pause screen, and its keys. What the sliders and switches do is
// in main.ts, the graphics tab in graphics.ts.
import { ACTIONS, SLOTS, bind, defaults, nameOf, wheel, type Action } from "../keys.ts";
import { keep, type Picks } from "./menu.ts";
import { Panel } from "./panel.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const kbd = (code: string) => Object.assign(document.createElement("kbd"), { textContent: nameOf(code) });

export class Settings {
  readonly panel: Panel;
  private stop: (() => void) | null = null; // waiting for a key
  /** What a key was just taken away from. */
  private robbed: Action[] = [];

  constructor(private picks: Picks, turned: () => void) {
    $("reset-keys").addEventListener("click", () => {
      picks.keys = defaults();
      this.robbed = [];
      this.changed();
    });
    this.show();
    this.panel = new Panel("settings", () => {
      this.stop?.();
      turned();
    });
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
      row.classList.toggle("robbed", this.robbed.includes(action));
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
    button.setAttribute("aria-label", `${ACTIONS[action]}: press a key. Escape keeps it as it is, Backspace empties it.`);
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
      else if (code && code !== "Escape") {
        const { keys } = this.picks, had = Object.keys(ACTIONS).filter((a) => a !== action && keys[a as Action].includes(code)) as Action[];
        bind(keys, action, slot, code);
        this.robbed = had;
      }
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
