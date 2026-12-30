// The canvas: renderer, camera, and how much is drawn (quality.ts). The scene is drawn off screen first at every level, so
// that its shaders are always the same ones; glow.ts puts it on the screen.
import {
  HalfFloatType, NeutralToneMapping, PCFShadowMap, PerspectiveCamera, Points, PointsMaterial, RGBAFormat, RGBFormat, Scene,
  UnsignedInt101111Type, Vector2, WebGLRenderTarget, WebGLRenderer, type Object3D,
} from "three";
import { Glow } from "./glow.ts";
import type { Look } from "./quality.ts";

const size = new Vector2();

export class Stage {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(70, 1, 0.05, 2500);
  readonly renderer: WebGLRenderer;
  /** What the graphics chip calls itself, if the browser says. */
  readonly chip: string;
  private target: WebGLRenderTarget;
  private glow: Glow;
  private page = "";
  private lens = { width: 0, height: 0, fov: 0, shift: 0, rise: 0 };
  /** The browser took the graphics chip away. Nothing can be drawn until it gives it back. */
  lost = false;
  private look: Look = { ratio: 1, smooth: true, shadows: true, glow: true };
  /** Horizontal field of view in degrees. */
  fov = 103;
  /** Moves the picture right by this share of the width, to make room for the menu. */
  shift = 0;
  /** And up, on phones. */
  rise = 0;

  /** `lost` is called right then, `back` before anything is drawn again, to make what was only on the chip. */
  constructor(canvas: HTMLCanvasElement, lost: () => void, back: () => Promise<void>) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, depth: false, powerPreference: "high-performance" });
    const { renderer } = this, gl = renderer.getContext(), names = gl.getExtension("WEBGL_debug_renderer_info");
    this.chip = String(gl.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    renderer.toneMapping = NeutralToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    // brighter than white in half the memory, where the chip can
    const kind = renderer.extensions.has("EXT_color_buffer_float") ? { type: UnsignedInt101111Type, format: RGBFormat } : { type: HalfFloatType, format: RGBAFormat };
    this.target = new WebGLRenderTarget(1, 1, { ...kind, samples: 4, resolveDepthBuffer: false });
    this.glow = new Glow(renderer, kind);
    canvas.addEventListener("webglcontextlost", () => {
      this.lost = true;
      lost();
    });
    canvas.addEventListener("webglcontextrestored", async () => {
      await back();
      this.lost = false;
    });
  }
  /** `quick` only changes the resolution, and leaves the canvas as it is: that can't be seen happening. */
  set(look: Look, quick = false) {
    this.look = quick ? { ...this.look, ratio: look.ratio } : look;
    const { renderer, scene, target } = this, { ratio } = this.look, page = `${innerWidth} ${innerHeight}`;
    if (!quick || page !== this.page) {
      this.page = page;
      const { x, y } = renderer.getDrawingBufferSize(size);
      if (x !== Math.floor(innerWidth * ratio) || y !== Math.floor(innerHeight * ratio)) renderer.setDrawingBufferSize(innerWidth, innerHeight, ratio);
      renderer.shadowMap.autoUpdate = look.shadows;
      this.smooth(look.smooth);
    }
    const width = Math.floor(innerWidth * ratio), height = Math.floor(innerHeight * ratio);
    target.setSize(width, height);
    this.glow.setSize(width, height);
    scene.traverse((o) => {
      if (o.userData.catches ??= o.receiveShadow) o.receiveShadow = this.look.shadows;
      if (!(o instanceof Points && o.material instanceof PointsMaterial)) return;
      // Three.js sizes the stars for the canvas, which a quick change leaves as it was
      o.userData.size ??= o.material.size;
      o.material.size = (o.userData.size * ratio) / renderer.getPixelRatio();
    });
  }
  private smooth(on: boolean) {
    if (this.target.samples === (on ? 4 : 0)) return;
    this.target.samples = on ? 4 : 0;
    this.target.dispose();
  }

  /** Draws everything there can be once, unseen, so that no shader is made in the middle of a round. */
  async warm(extra: Object3D[]) {
    const { renderer, scene, camera, target } = this, hidden: Object3D[] = [], culled: Object3D[] = [];
    scene.add(...extra);
    renderer.setRenderTarget(target);
    await renderer.compileAsync(scene, camera);
    scene.traverse((o) => {
      if (!o.visible) hidden.push(o);
      if (o.frustumCulled) culled.push(o);
      o.visible = true;
      o.frustumCulled = false;
    });
    const { look } = this;
    this.look = { ...look, glow: true };
    for (const on of [!look.smooth, look.smooth]) {
      this.smooth(on);
      renderer.shadowMap.needsUpdate = true;
      this.render();
    }
    this.look = look;
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
    scene.remove(...extra);
  }

  render() {
    const w = innerWidth, h = innerHeight, { camera, renderer, target } = this;
    const { lens, fov, shift, rise } = this;
    if (w !== lens.width || h !== lens.height || fov !== lens.fov || shift !== lens.shift || rise !== lens.rise) {
      this.lens = { width: w, height: h, fov, shift, rise };
      camera.aspect = w / h;
      // on narrow screens keep some height in view
      camera.fov = Math.min(82, (Math.atan(Math.tan((fov * Math.PI) / 360) / camera.aspect) * 360) / Math.PI);
      if (shift || rise) camera.setViewOffset(w, h, -shift * w, rise * h, w, h);
      else camera.clearViewOffset();
    }
    renderer.setRenderTarget(target);
    renderer.render(this.scene, camera);
    this.glow.finish(target, this.look.glow);
  }
}
