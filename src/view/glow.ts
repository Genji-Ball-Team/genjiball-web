// The last step of a frame: a soft glow round everything brighter than white, then the tone, on the way to the screen.
// The glow is made at a quarter of the size and smaller, each size half of the one before, so it costs next to nothing.
import { CustomBlending, NoBlending, OneFactor, ShaderMaterial, Vector2, WebGLRenderTarget, type Texture, type TextureDataType, type PixelFormat, type WebGLRenderer } from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";

const STRENGTH = 0.36;
/** How much of the next smaller, wider size is added to each. */
const WIDER = [0.5, 1, 2, 0.6, 2.3];
const vertexShader = `varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
const FOUR = (one: string) => ["-1., -1.", "1., -1.", "-1., 1.", "1., 1."].map((to) => `${one}(at + vec2(${to}) * step)`).join(" + ");
const pass = (body: string, more: object = {}) => new ShaderMaterial({
  uniforms: { from: { value: null }, step: { value: new Vector2() }, share: { value: 1 } }, depthTest: false, depthWrite: false, blending: NoBlending, vertexShader,
  fragmentShader: `varying vec2 at; uniform sampler2D from; uniform vec2 step; uniform float share;\n${body}`, ...more,
});

export class Glow {
  private sizes: WebGLRenderTarget[];
  private bright = pass(`
    vec3 over(vec2 p) { vec3 c = texture2D(from, p).rgb; return c * smoothstep(1., 1.01, dot(c, vec3(.2126, .7152, .0722))); }
    void main() { gl_FragColor = vec4((${FOUR("over")}) * .25, 1.); }`);
  private down = pass(`vec3 get(vec2 p) { return texture2D(from, p).rgb; } void main() { gl_FragColor = vec4((${FOUR("get")}) * .25, 1.); }`);
  private add = pass(
    `vec3 get(vec2 p) { return texture2D(from, p).rgb; } void main() { gl_FragColor = vec4((get(at) * .2 + (${FOUR("get")}) * .2) * share, 1.); }`,
    { blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, transparent: true },
  );
  private last = new ShaderMaterial({
    uniforms: { drawn: { value: null }, glow: { value: null }, share: { value: STRENGTH } }, depthTest: false, depthWrite: false, blending: NoBlending, vertexShader,
    fragmentShader: `varying vec2 at; uniform sampler2D drawn, glow; uniform float share; void main() {
      gl_FragColor = vec4(texture2D(drawn, at).rgb + texture2D(glow, at).rgb * share, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  });
  private quad = new FullScreenQuad();

  constructor(private renderer: WebGLRenderer, kind: { type: TextureDataType; format: PixelFormat }) {
    this.sizes = Array.from({ length: WIDER.length + 1 }, () => new WebGLRenderTarget(1, 1, { ...kind, depthBuffer: false }));
  }
  setSize(width: number, height: number) {
    this.sizes.forEach((size, i) => size.setSize(Math.max(1, Math.round(width / 4 / 2 ** i)), Math.max(1, Math.round(height / 4 / 2 ** i))));
  }

  private run(material: ShaderMaterial, from: WebGLRenderTarget, to: WebGLRenderTarget, share = 1) {
    material.uniforms.from.value = from.texture;
    material.uniforms.step.value.set(1 / from.width, 1 / from.height);
    material.uniforms.share.value = share;
    this.quad.material = material;
    this.renderer.setRenderTarget(to);
    this.quad.render(this.renderer);
  }
  /** Puts what was drawn on the screen. */
  finish(drawn: WebGLRenderTarget, glowing: boolean) {
    const { sizes, renderer, last } = this, before = renderer.autoClear;
    renderer.autoClear = false;
    if (glowing) {
      this.run(this.bright, drawn, sizes[0]);
      for (let i = 1; i < sizes.length; i++) this.run(this.down, sizes[i - 1], sizes[i]);
      for (let i = sizes.length - 1; i > 0; i--) this.run(this.add, sizes[i], sizes[i - 1], WIDER[i - 1]);
    }
    last.uniforms.drawn.value = drawn.texture;
    last.uniforms.glow.value = sizes[0].texture as Texture;
    last.uniforms.share.value = glowing ? STRENGTH : 0;
    this.quad.material = last;
    renderer.setRenderTarget(null);
    this.quad.render(renderer);
    renderer.autoClear = before;
  }
}
