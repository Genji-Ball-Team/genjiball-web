// Moving the HUD's parts around: drag one, resize it by its corner or the slider, or hide it. The parts themselves stay
// where they are in the page; a box over each one takes the dragging.
import type { Hud } from "./hud.ts";
import { LARGEST, PARTS, SMALLEST, apply, needed, placeAt, type Layout, type Part, type Place, type Screen } from "./layout.ts";
import { make, onOff, slider } from "./parts.ts";

const $ = (id: string) => document.getElementById(id)!;
/** Pixels: this close to the middle or the usual margin, it jumps there. */
const NEAR = 9;

export class Editor {
  on = false;
  private boxes = new Map<Part, HTMLButtonElement>();
  private part: Part = "ball-speed";
  private bar = $("edit-bar");
  private name = $("edit-name");
  private lines = { x: $("edit-x"), y: $("edit-y") };
  private size: ReturnType<typeof slider>;
  private shown: ReturnType<typeof onOff>;

  /** `closed` is called when the editor is, with everything saved. */
  constructor(private hud: Hud, private layout: () => Layout, private touch: () => boolean, private rate: () => boolean, private save: () => void, private closed: () => void) {
    this.size = slider("edit-size", { label: "Size", low: SMALLEST * 100, high: LARGEST * 100, step: 5 }, (percent) => this.resize(this.part, percent / 100));
    this.shown = onOff("Show", (on) => this.change(this.part, { ...this.place(this.part), hidden: !on }));
    this.name.after(this.shown[0], this.size[0]);
    $("edit-open").addEventListener("click", () => this.open());
    $("edit-done").addEventListener("click", () => this.close());
    $("edit-reset").addEventListener("click", () => {
      this.layout()[this.screen] = {};
      this.arrange();
      this.save();
    });
    addEventListener("resize", () => this.arrange());
    // before the panel below hears it
    addEventListener("keydown", (e) => {
      if (!this.on || e.key !== "Escape") return;
      e.stopImmediatePropagation();
      this.close();
    }, true);
  }

  private get screen(): Screen { return !this.touch() ? "mouse" : innerWidth < innerHeight ? "tall" : "wide"; }
  private element = (part: Part) => $(part);
  private get parts() {
    return (Object.keys(PARTS) as Part[]).filter((p) => (this.touch() || !["stick", "touch-jump", "touch-pause"].includes(p)) && (this.rate() || p !== "frames"));
  }
  /** Puts everything where it belongs on this screen. */
  arrange() {
    const places = this.layout()[this.screen];
    for (const part of Object.keys(PARTS) as Part[]) apply(this.element(part), places[part]);
    if (this.on) this.outline();
  }

  open() {
    this.on = true;
    document.body.dataset.edit = "";
    this.hud.sample(this.rate());
    $("edit-boxes").replaceChildren();
    this.boxes = new Map(this.parts.map((part) => [part, this.box(part)]));
    this.arrange();
    this.select(this.boxes.has(this.part) ? this.part : "ball-speed");
    this.boxes.get(this.part)!.focus();
  }
  close() {
    this.on = false;
    delete document.body.dataset.edit;
    this.closed();
    $("edit-open").focus();
  }

  // --- one part ---

  private box(part: Part) {
    const box = make("button", { type: "button", className: "box" }), corner = make("i");
    box.setAttribute("aria-label", `${PARTS[part]}: move with the arrow keys`);
    box.append(corner);
    box.addEventListener("focus", () => this.select(part));
    box.addEventListener("keydown", (e) => {
      const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!way) return;
      e.preventDefault();
      const { x, y } = this.middle(part), far = e.shiftKey ? 1 : 8;
      this.move(part, x + way[0] * far, y + way[1] * far);
    });
    box.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      e.preventDefault();
      box.focus();
      box.setPointerCapture(e.pointerId);
      const from = this.middle(part), { size } = this.place(part), start = Math.hypot(e.clientX - from.x, e.clientY - from.y);
      const resizing = e.target === corner, end = new AbortController();
      document.body.dataset.edit = "busy";
      box.addEventListener("pointermove", (m) => {
        if (resizing) this.resize(part, size * (Math.hypot(m.clientX - from.x, m.clientY - from.y) / Math.max(8, start)), from);
        else this.move(part, from.x + m.clientX - e.clientX, from.y + m.clientY - e.clientY, true);
      }, { signal: end.signal });
      for (const over of ["pointerup", "pointercancel"] as const) box.addEventListener(over, () => {
        end.abort();
        document.body.dataset.edit = "";
        this.lines.x.hidden = this.lines.y.hidden = true;
        this.dodge();
      }, { signal: end.signal });
    });
    $("edit-boxes").append(box);
    return box;
  }
  private select(part: Part) {
    this.part = part;
    for (const [p, box] of this.boxes) box.classList.toggle("on", p === part);
    this.name.textContent = PARTS[part];
    this.shown[0].hidden = needed(part, this.screen);
    this.values();
    this.dodge();
  }
  private values() {
    const { size, hidden } = this.place(this.part);
    this.size[1](size * 100, `${Math.round(size * 100)}%`);
    this.shown[1](!hidden);
  }
  /** Out of the way of what is picked. */
  private dodge() {
    this.bar.classList.remove("up");
    const a = this.bar.getBoundingClientRect(), b = this.element(this.part).getBoundingClientRect();
    this.bar.classList.toggle("up", a.top < b.bottom && b.top < a.bottom && a.left < b.right && b.left < a.right);
  }

  /** The screen without the line at its top. */
  private get whole() { return $("hud").getBoundingClientRect(); }
  private middle(part: Part) {
    const r = this.element(part).getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }
  private place(part: Part): Place {
    const { whole } = this, old = this.layout()[this.screen][part], { x, y } = this.middle(part);
    return old ?? { ...placeAt({ x, y: y - whole.y }, this.element(part).getBoundingClientRect(), whole.width, whole.height), size: 1, hidden: false };
  }
  private change(part: Part, place: Place) {
    this.layout()[this.screen][part] = place;
    apply(this.element(part), place);
    this.outline();
    this.save();
  }
  private move(part: Part, x: number, y: number, snap = false) {
    const { whole } = this, box = this.element(part).getBoundingClientRect(), margin = this.touch() ? 16 : 28;
    y -= whole.y;
    if (snap) {
      const near = (at: number, long: number, all: number) => [all / 2, margin + long / 2, all - margin - long / 2].find((s) => Math.abs(s - at) < NEAR);
      const [sx, sy] = [near(x, box.width, whole.width), near(y, box.height, whole.height)];
      this.lines.x.hidden = sx !== whole.width / 2;
      this.lines.y.hidden = sy !== whole.height / 2;
      x = sx ?? x;
      y = sy ?? y;
    }
    const { size, hidden } = this.place(part);
    this.change(part, { ...placeAt({ x, y }, box, whole.width, whole.height), size, hidden });
  }
  /** Around its middle, as far as the screen has room. */
  private resize(part: Part, size: number, { x, y } = this.middle(part)) {
    const { whole } = this, old = this.place(part), { width, height } = this.element(part).getBoundingClientRect();
    size = Math.round(Math.min(LARGEST, Math.max(SMALLEST, size)) * 20) / 20;
    const more = size / old.size;
    this.change(part, { ...placeAt({ x, y: y - whole.y }, { width: width * more, height: height * more }, whole.width, whole.height), size, hidden: old.hidden });
  }
  /** The boxes lie over their parts. */
  private outline() {
    for (const [part, box] of this.boxes) {
      const r = this.element(part).getBoundingClientRect();
      Object.assign(box.style, { left: `${r.x - 4}px`, top: `${r.y - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
    }
    this.values();
  }
}
