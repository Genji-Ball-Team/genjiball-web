// People's names above them, when you play with friends.
import { Vector3, type PerspectiveCamera } from "three";
import { make } from "./parts.ts";

/** Metres above the feet, and where a name gets too small to matter. */
const UP = 2.05, FAR = 60;
const at = new Vector3();

export class Names {
  private root = document.getElementById("names")!;
  private tags = new Map<number, HTMLElement>();

  /** By seat. */
  set(names: Map<number, string>) {
    this.tags = new Map([...names].map(([seat, textContent]) => [seat, make("span", { textContent })]));
    this.root.replaceChildren(...this.tags.values());
  }
  /** `where` is someone's place on screen, or null when they can't be seen. */
  update(where: (seat: number) => Vector3 | null, camera: PerspectiveCamera) {
    for (const [seat, tag] of this.tags) {
      const p = where(seat), far = p ? p.distanceTo(camera.position) : FAR;
      const seen = p && far < FAR && at.copy(p).setY(p.y + UP).project(camera).z < 1;
      const hidden = !seen || Math.abs(at.x) > 1.1 || Math.abs(at.y) > 1.1;
      if (tag.hidden !== hidden) tag.hidden = hidden;
      if (!hidden) tag.style.transform = `translate(${(((at.x + 1) / 2) * innerWidth).toFixed(1)}px, ${(((1 - at.y) / 2) * innerHeight).toFixed(1)}px) translate(-50%, -100%)`;
    }
  }
}
