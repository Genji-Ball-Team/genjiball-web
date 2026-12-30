// The rules panel, made from the list in sim/rules.ts. A change counts from the next game.
import type { GbSegmented } from "@genji-ball-team/ui/segmented.js";
import "@genji-ball-team/ui/field.js";
import { DEFAULTS, PRESETS, SETTINGS, presetOf, presetRules, radiusOf, type Choice, type Preset, type RuleName, type Slider } from "../sim/rules.ts";
import { flip, keep, type Picks } from "./menu.ts";
import { Panel } from "./panel.ts";

const CUSTOM = "Custom";
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: object = {}): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), props);

export class RulesPanel {
  readonly panel: Panel;
  private preset = document.getElementById("preset") as HTMLSelectElement;
  private custom = make("option", { value: CUSTOM, textContent: CUSTOM });
  private rows: { name: RuleName; row: HTMLElement; show: () => void; when?: (typeof SETTINGS)[number]["when"] }[] = [];

  constructor(private picks: Picks, private turned: () => void) {
    for (const setting of SETTINGS) {
      const { name, when } = setting;
      const [row, show] = "choices" in setting ? this.choice(setting) : "low" in setting ? this.slider(setting) : this.onOff(name, setting.label);
      document.querySelector(`#rules [data-tab="${setting.group}"]`)!.append(row);
      this.rows.push({ name, row, show, when });
    }
    this.preset.append(...Object.keys(PRESETS).map((name) => make("option", { value: name, textContent: name })));
    this.preset.addEventListener("change", () => {
      if (this.preset.value !== CUSTOM) this.picks.rules = presetRules(this.preset.value as Preset);
      this.changed();
    });
    this.show();
    this.panel = new Panel("rules", turned);
  }

  private set(name: RuleName, value: unknown) {
    Object.assign(this.picks.rules, { [name]: value });
    if (name === "bubble" && value && !this.picks.bubble) flip("bubble"); // it was switched off in the settings
    this.changed();
  }
  private changed() {
    keep();
    this.show();
    this.turned();
  }
  private show() {
    const { rules } = this.picks, preset = presetOf(rules);
    if (preset) this.custom.remove();
    else this.preset.append(this.custom);
    this.preset.value = preset ?? CUSTOM;
    for (const { name, row, show, when } of this.rows) {
      row.hidden = !!when && !when(rules);
      row.classList.toggle("changed", rules[name] !== DEFAULTS[name]);
      show();
    }
    document.getElementById("ability-key")!.hidden = rules.ability === "none";
    document.getElementById("rules-now")!.textContent = preset === "Default" ? "Rules" : `Rules: ${preset ?? CUSTOM}`;
  }

  private slider({ name, label, low, high, step, unit }: Slider): [HTMLElement, () => void] {
    const row = make("div", { className: "pick small" }), id = `rule-${name}`;
    const output = make("output", { id: `${id}-now` }), input = make("input", { type: "range", id });
    Object.assign(input, { min: String(low), max: String(high), step: String(step) });
    input.addEventListener("input", () => this.set(name, input.valueAsNumber));
    row.append(make("label", { htmlFor: id, textContent: label }), output, input);
    return [row, () => {
      const value = this.picks.rules[name] as number, shown = name === "radius" ? radiusOf(this.picks.rules) : +value.toFixed(2);
      const usual = name === "radius" && !value; // the island's own
      input.valueAsNumber = value;
      input.style.setProperty("--at", `${((value - low) / (high - low)) * 100}%`);
      output.textContent = usual ? "Default" : !unit ? String(shown) : unit === "x" ? `×${shown}` : unit === "%" ? `${shown}%` : `${shown} ${unit}`;
    }];
  }
  private choice({ name, label, choices }: Choice): [HTMLElement, () => void] {
    const row = make("div", { className: "choice" }), pick = document.createElement("gb-segmented") as GbSegmented;
    pick.setAttribute("label", label);
    pick.append(...Object.entries(choices).map(([value, text]) => make("button", { value, textContent: text })));
    pick.addEventListener("change", () => this.set(name, pick.value));
    row.append(make("span", { textContent: label }), pick);
    return [row, () => (pick.value = this.picks.rules[name] as string)];
  }
  private onOff(name: RuleName, label: string): [HTMLElement, () => void] {
    const row = document.createElement("gb-field"), input = make("input", { type: "checkbox" });
    row.setAttribute("label", label);
    input.setAttribute("role", "switch");
    input.addEventListener("change", () => this.set(name, input.checked));
    row.append(input);
    return [row, () => (input.checked = this.picks.rules[name] as boolean)];
  }
}
