// Rows for the panels that are made in code. Each comes with a function that shows a value in it.
import type { GbSegmented } from "@genji-ball-team/ui/segmented.js";
import "@genji-ball-team/ui/field.js";
import "@genji-ball-team/ui/segmented.js";

export const make = <K extends keyof HTMLElementTagNameMap>(tag: K, props: object = {}): HTMLElementTagNameMap[K] => Object.assign(document.createElement(tag), props);

export function slider(id: string, { label, low, high, step }: { label: string; low: number; high: number; step: number }, picked: (value: number) => void): [HTMLElement, (value: number, text: string) => void] {
  const row = make("div", { className: "pick small" }), output = make("output", { id: `${id}-now` }), input = make("input", { type: "range", id });
  Object.assign(input, { min: String(low), max: String(high), step: String(step) });
  input.addEventListener("input", () => picked(input.valueAsNumber));
  row.append(make("label", { htmlFor: id, textContent: label }), output, input);
  return [row, (value, text) => {
    input.valueAsNumber = value;
    input.style.setProperty("--at", `${((value - low) / (high - low)) * 100}%`);
    output.textContent = text;
  }];
}
export function choice<T extends string>(label: string, choices: Readonly<Record<T, string>>, picked: (value: T) => void): [HTMLElement, (value: T) => void] {
  const row = make("div", { className: "choice" }), pick = document.createElement("gb-segmented") as GbSegmented;
  pick.setAttribute("label", label);
  pick.append(...Object.entries(choices).map(([value, text]) => make("button", { value, textContent: text })));
  pick.addEventListener("change", () => picked(pick.value as T));
  row.append(make("span", { textContent: label }), pick);
  return [row, (value) => (pick.value = value)];
}
export function onOff(label: string, picked: (on: boolean) => void): [HTMLElement, (on: boolean) => void] {
  const row = document.createElement("gb-field"), input = make("input", { type: "checkbox" });
  row.setAttribute("label", label);
  input.setAttribute("role", "switch");
  input.addEventListener("change", () => picked(input.checked));
  row.append(input);
  return [row, (on) => (input.checked = on)];
}
