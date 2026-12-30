// A panel that takes the menu's place: opened by a button, with tabs if it needs them, closed by Back or Esc.
import type { GbSegmented } from "@genji-ball-team/ui/segmented.js";
import "@genji-ball-team/ui/segmented.js";

export class Panel {
  readonly root: HTMLElement;
  private opener: HTMLElement | null = null;
  private tabs: GbSegmented | null;

  /** `turned`: it was opened or closed, or another tab was picked. */
  constructor(private name: string, private turned: () => void) {
    this.root = document.getElementById(name)!;
    this.tabs = this.root.querySelector<GbSegmented>(".tabs");
    for (const button of document.querySelectorAll<HTMLElement>(`.open-${name}`)) button.addEventListener("click", () => this.open(button));
    this.root.querySelector(".back")!.addEventListener("click", () => this.close());
    addEventListener("keydown", (e) => e.key === "Escape" && this.close());
    this.tabs?.addEventListener("change", () => {
      this.tab();
      this.turned();
    });
    this.tab();
  }
  private tab() {
    if (!this.tabs) return;
    const parts = [...this.root.querySelectorAll<HTMLElement>("[data-tab]")], now = this.tabs.value || parts[0].dataset.tab;
    for (const part of parts) part.hidden = part.dataset.tab !== now;
  }
  open(button: HTMLElement) {
    this.opener = button;
    document.body.dataset.panel = this.name;
    this.turned();
    (this.tabs ?? this.root).querySelector<HTMLElement>(this.tabs ? "[aria-checked=true]" : "[data-first]")?.focus();
  }
  close() {
    if (!this.opener) return;
    delete document.body.dataset.panel;
    this.opener.focus();
    this.opener = null;
    this.turned();
  }
}
