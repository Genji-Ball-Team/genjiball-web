// The graphics panel, behind a button on the menu and on the pause screen. On "Auto" it shows what that is using now.
import type { GbSegmented } from "@genji-ball-team/ui/segmented.js";
import "@genji-ball-team/ui/segmented.js";
import "@genji-ball-team/ui/field.js";
import { PRESETS, lookFor, resolutionOf, screen, type Auto, type Look } from "../view/quality.ts";
import { keep, type Picks, type Quality } from "./menu.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const SWITCHES = ["smooth", "shadows", "glow"] as const;

export class Graphics {
  private quality = $<GbSegmented>("quality");
  private resolution = $<HTMLInputElement>("resolution");
  private custom = Object.assign(document.createElement("button"), { value: "custom", textContent: "Custom" });
  private opener: HTMLElement | null = null;

  constructor(private picks: Picks, private auto: Auto, private use: (look: Look) => void) {
    if (picks.quality !== "auto" && picks.quality !== "custom" && !(picks.quality in PRESETS)) picks.quality = "auto";
    this.quality.addEventListener("change", () => this.pick(this.quality.value as Quality));
    this.resolution.addEventListener("input", () => this.change({ resolution: this.resolution.valueAsNumber }));
    for (const name of SWITCHES) $<HTMLInputElement>(name).addEventListener("change", (e) => this.change({ [name]: (e.target as HTMLInputElement).checked }));
    const rate = $<HTMLInputElement>("rate");
    rate.checked = picks.rate;
    rate.addEventListener("change", () => {
      picks.rate = rate.checked;
      keep();
    });
    for (const button of document.querySelectorAll<HTMLElement>(".open-graphics")) button.addEventListener("click", () => this.open(button));
    $("graphics-back").addEventListener("click", () => this.close());
    addEventListener("keydown", (e) => e.key === "Escape" && this.close());
    this.apply();
  }

  get look(): Look {
    const { quality } = this.picks;
    return quality === "auto" ? this.auto.look : lookFor(quality === "custom" ? this.picks : PRESETS[quality], screen());
  }
  /** Draws like this from now on. */
  apply() {
    this.auto.on = this.picks.quality === "auto";
    this.use(this.look);
    this.show();
  }
  private pick(quality: Quality) {
    this.picks.quality = quality;
    keep();
    this.apply();
  }
  /** Changing one thing starts from what is drawn now. */
  private change(what: Partial<Picks>) {
    const { ratio: _, ...rest } = this.look;
    Object.assign(this.picks, rest, { resolution: resolutionOf(this.look, screen()) }, what);
    this.pick("custom");
  }

  private open(button: HTMLElement) {
    this.opener = button;
    document.body.dataset.graphics = "";
    this.show();
    this.quality.querySelector<HTMLElement>("[aria-checked=true]")?.focus();
  }
  close() {
    if (!this.opener) return;
    delete document.body.dataset.graphics;
    this.opener.focus();
    this.opener = null;
  }
  show() {
    if (!this.opener) return;
    const { look, resolution: slider } = this, now = resolutionOf(look, screen()), { quality } = this.picks;
    if (quality === "custom") this.quality.append(this.custom);
    else this.custom.remove();
    this.quality.value = quality;
    slider.valueAsNumber = now;
    slider.style.setProperty("--at", `${((slider.valueAsNumber - +slider.min) / (+slider.max - +slider.min)) * 100}%`);
    $("resolution-now").textContent = `${now}%`;
    for (const name of SWITCHES) $<HTMLInputElement>(name).checked = look[name];
  }
}
