// What the rules change about the arena: the bubble's size, the bounce pads and the edge of a smaller arena.
import { DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry, RingGeometry, ShaderMaterial, SphereGeometry, type Scene } from "three";
import { ISLAND } from "../sim/ball.ts";
import { CENTRE } from "../sim/body.ts";
import { DEFAULTS, padsOf, radiusOf, type Rules } from "../sim/rules.ts";
import { colour, glsl } from "./theme.ts";

const BUBBLE = DEFAULTS.bubble, PAD_HIGH = 0.025;
const VERTEX = `varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;
const OUT = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;
/** How wide a ball round the middle of the arena is where it meets the floor, or 0. */
const onFloor = (radius: number) => Math.sqrt(Math.max(0, radius ** 2 - CENTRE[1] ** 2));
/** The circle on the floor: where the bubble meets it, or the usual one when the bubble is too small to. */
export const circleOf = ({ bubble }: Rules) => onFloor(bubble) || onFloor(BUBBLE);

/** The black bubble players are pushed out of. Its rim catches the light, so it reads as a ball and not as a stain. */
function bubble() {
  const mesh = new Mesh(new SphereGeometry(BUBBLE, 64, 40), new ShaderMaterial({
    transparent: true, depthWrite: false, side: DoubleSide,
    vertexShader: `varying vec3 n, eye; void main() {
      vec4 seen = modelViewMatrix * vec4(position, 1.);
      n = normalMatrix * normal;
      eye = -seen.xyz;
      gl_Position = projectionMatrix * seen;
    }`,
    fragmentShader: `varying vec3 n, eye; void main() {
      float rim = 1. - abs(dot(normalize(n), normalize(eye))), line = pow(rim, 5.);
      // the camera goes through it: no hard edge right in front of you
      float a = (.2 + .3 * rim * rim + .4 * line) * smoothstep(.2, 1.6, length(eye));
      gl_FragColor = vec4(mix(${glsl("bg", 0.5)}, ${glsl("soft", 0.42)}, line), a);${OUT}
    }`,
  }));
  mesh.position.set(...CENTRE);
  mesh.renderOrder = -1; // the ball's glow and the countdown go on top
  return mesh;
}

/** Green with rings running outwards when it works for you; grey, filling up round its edge, while you wait. */
const padMaterial = () => new ShaderMaterial({
  transparent: true, depthWrite: false,
  uniforms: { time: { value: 0 }, ready: { value: 1 } },
  vertexShader: VERTEX,
  fragmentShader: `varying vec2 p; uniform float time, ready; void main() {
    float r = length(p), soft = fwidth(r) + 1e-4, on = step(1., ready);
    float turn = fract(atan(p.x, p.y) / 6.28319 + 1.);
    float edge = 1. - smoothstep(.035, .035 + soft, abs(r - .95));
    float wave = fract(r * 2.4 - time * .9), rings = smoothstep(.55, 1., wave) * smoothstep(.95, .8, r) * smoothstep(.05, .3, r);
    float a = edge * mix(mix(.25, .9, step(turn, ready)), 1., on) + on * rings * .5 + (1. - smoothstep(.95, .95 + soft, r)) * .14;
    gl_FragColor = vec4(mix(${glsl("soft", 0.7)}, ${glsl("green", 1.1)}, on), min(a, 1.));${OUT}
  }`,
});

export class Arena {
  readonly bubble = bubble();
  private pads = new Group();
  private pad = padMaterial();
  private edge = new Mesh(new RingGeometry(0.99, 1, 8), new MeshBasicMaterial({ color: colour("soft"), transparent: true, opacity: 0.7, depthWrite: false }));

  constructor(scene: Scene) {
    for (let i = 0; i < 4; i++) {
      const mesh = new Mesh(new PlaneGeometry(2.1, 2.1), this.pad);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      this.pads.add(mesh);
    }
    this.edge.rotation.x = -Math.PI / 2;
    this.edge.position.y = 0.02;
    this.edge.visible = false;
    scene.add(this.bubble, this.pads, this.edge);
  }

  /** `playing`: the menu only shows the bubble. */
  set(rules: Rules, playing: boolean) {
    this.bubble.scale.setScalar(Math.max(0.001, rules.bubble / BUBBLE));
    const spots = playing ? padsOf(rules) : [];
    this.pads.children.forEach((mesh, i) => {
      mesh.visible = i < spots.length;
      if (!mesh.visible) return;
      // as wide as it works for someone standing there; one that only works in the air hangs there
      const [x, z] = spots[i], wide = onFloor(rules.padRange), ashore = Math.max(Math.abs(x), Math.abs(z)) - wide < ISLAND;
      mesh.position.set(x, !wide ? CENTRE[1] : ashore ? PAD_HIGH : -0.1, z);
      mesh.scale.setScalar(wide || rules.padRange);
    });
    this.edge.visible = playing && rules.radius > 0;
    if (!this.edge.visible) return;
    this.edge.geometry.dispose();
    const radius = radiusOf(rules);
    this.edge.geometry = new RingGeometry(radius - 0.06, radius + 0.06, 160);
  }
  /** `ready` is 0 to 1: how far your wait for the pads is. */
  update(time: number, ready: number) {
    this.pad.uniforms.time.value = time;
    this.pad.uniforms.ready.value = ready;
  }
}
