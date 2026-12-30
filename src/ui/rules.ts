// The rules panel, made from the list in sim/rules.ts. A change counts from the next game.
import { DEFAULTS, PRESETS, SETTINGS, presetOf, presetRules, radiusOf, type Choice, type Preset, type RuleName, type Rules, type Slider } from "../sim/rules.ts";
import { copy, hashOf } from "./link.ts";
import { flip, keep, type Picks } from "./menu.ts";
import { Panel } from "./panel.ts";
import { choice, make, onOff, slider } from "./parts.ts";

const CUSTOM = "Custom";

export class RulesPanel {
  readonly panel: Panel;
  private preset = document.getElementById("preset") as HTMLSelectElement;
  private custom = make("option", { value: CUSTOM, textContent: CUSTOM });
  private rows: { name: RuleName; row: HTMLElement; show: () => void; when?: (typeof SETTINGS)[number]["when"] }[] = [];

  constructor(private picks: Picks, private turned: () => void) {
    this.preset.append(...Object.keys(PRESETS).map((name) => make("option", { value: name, textContent: name })));
    this.preset.addEventListener("change", () => {
      if (this.preset.value !== CUSTOM) this.picks.rules = presetRules(this.preset.value as Preset);
      this.changed();
    });
    const link = document.getElementById("copy-link")!, name = link.textContent;
    let back = 0;
    link.addEventListener("click", async () => {
      const { bots, speed, rules, bubble } = picks;
      const to = location.href.split("#")[0] + hashOf({ bots, speed, rules: { ...rules, bubble: bubble ? rules.bubble : 0 } });
      if (!(await copy(to))) return void prompt("Copy this link", to);
      link.textContent = "Copied";
      clearTimeout(back);
      back = window.setTimeout(() => (link.textContent = name), 1600);
    });
    this.show();
    this.panel = new Panel("rules", () => {
      if (!this.rows.length) this.build();
      turned();
    });
  }
  private build() {
    for (const setting of SETTINGS) {
      const { name, when } = setting;
      const [row, show] = "choices" in setting ? this.choice(setting) : "low" in setting ? this.slider(setting) : this.onOff(name, setting.label);
      document.querySelector(`#rules [data-tab="${setting.group}"]`)!.append(row);
      this.rows.push({ name, row, show, when });
    }
    this.show();
  }

  /** All of them at once, from a link. */
  use(rules: Rules) {
    this.picks.rules = rules;
    if (rules.bubble && !this.picks.bubble) flip("bubble");
    this.changed();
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
    const [row, show] = slider(`rule-${name}`, { label, low, high, step }, (value) => this.set(name, value));
    return [row, () => {
      const value = this.picks.rules[name] as number, shown = name === "radius" ? radiusOf(this.picks.rules) : +value.toFixed(2);
      const usual = name === "radius" && !value; // the island's own
      show(value, usual ? "Default" : !unit ? String(shown) : unit === "x" ? `×${shown}` : unit === "%" ? `${shown}%` : `${shown} ${unit}`);
    }];
  }
  private choice({ name, label, choices }: Choice): [HTMLElement, () => void] {
    const [row, show] = choice(label, choices, (value) => this.set(name, value));
    return [row, () => show(this.picks.rules[name] as string)];
  }
  private onOff(name: RuleName, label: string): [HTMLElement, () => void] {
    const [row, show] = onOff(label, (on) => this.set(name, on));
    return [row, () => show(this.picks.rules[name] as boolean)];
  }
}
