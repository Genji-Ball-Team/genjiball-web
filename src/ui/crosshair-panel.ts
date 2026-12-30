// The crosshair's part of the HUD tab.
import { COLOURS, RANGES, SHAPES, UNUSED, drawing, type Crosshair, type Range } from "./crosshair.ts";
import { choice, make, onOff, slider } from "./parts.ts";

export class CrosshairPanel {
  private rows: { name: keyof Crosshair; row: HTMLElement; show: () => void }[] = [];
  private seen = [document.getElementById("aim")!, ...document.querySelectorAll<HTMLElement>("#aim-preview > *")];

  constructor(root: HTMLElement, private now: () => Crosshair, private changed: () => void) {
    const add = (name: keyof Crosshair, [row, show]: [HTMLElement, (value: never) => void]) => {
      this.rows.push({ name, row, show: () => show(this.now()[name] as never) });
      return row;
    };
    const range = (name: Range) => {
      const [row, show] = slider(`crosshair-${name}`, RANGES[name], (value) => this.set(name, value));
      return add(name, [row, (value: number) => show(value, name === "opacity" ? `${value}%` : String(value))]);
    };
    root.append(
      add("shape", choice("Crosshair", SHAPES, (value) => this.set("shape", value))),
      add("colour", this.colours()),
      range("size"), range("thickness"), range("gap"), range("opacity"),
      add("dot", onOff("Middle dot", (on) => this.set("dot", on))),
      add("outline", onOff("Outline", (on) => this.set("outline", on))),
    );
    this.show();
  }
  private set<K extends keyof Crosshair>(name: K, value: Crosshair[K]) {
    this.now()[name] = value;
    this.show();
    this.changed();
  }
  show() {
    const now = this.now();
    for (const { name, row, show } of this.rows) {
      row.hidden = UNUSED[now.shape].includes(name);
      show();
    }
    for (const e of this.seen) e.innerHTML = drawing(now);
  }
  private colours(): [HTMLElement, (value: string) => void] {
    const row = make("div", { className: "choice" }), list = make("div", { className: "colours" });
    list.setAttribute("role", "group");
    list.setAttribute("aria-label", "Colour");
    const buttons = Object.entries(COLOURS).map(([name, value]) => {
      const button = make("button", { type: "button", title: name, value });
      button.setAttribute("aria-label", name);
      button.style.setProperty("--colour", value);
      button.addEventListener("click", () => this.set("colour", value));
      return button;
    });
    const other = make("input", { type: "color", title: "Any colour" });
    other.setAttribute("aria-label", "Any colour");
    other.addEventListener("input", () => this.set("colour", other.value));
    list.append(...buttons, other);
    row.append(make("span", { textContent: "Colour" }), list);
    return [row, (value) => {
      for (const button of buttons) button.setAttribute("aria-pressed", String(button.value === value));
      other.classList.toggle("on", !buttons.some((b) => b.value === value));
      other.value = value;
    }];
  }
}
