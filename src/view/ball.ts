// The ball: the logo as a solid, with a glow and a long tail. White, or orange with a ring round it when it's after you:
// in v1.3.3 too, only the one it's after sees that ring.
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, MathUtils, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PlaneGeometry, PointLight, Quaternion, ShaderMaterial, Vector3, type Camera, type Scene,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { ISLAND } from "../sim/ball.ts";
import { ball, core, half } from "./solids.ts";
import { CUT_DEGREES, colour } from "./theme.ts";

const RADIUS = 0.42, GAP = RADIUS * 0.13;
/** Far away the ball is drawn a bit larger, so it stays easy to see. It still shrinks with distance: that is how you judge it. */
const enlarged = (metres: number) => Math.max(1, (metres / 12) ** 0.42);
/** Up to this height the ball shows where it is on the floor below. */
const MARKED = 14;
/** The ring's radius, as in v1.3.3. */
const RING = 1;
const HALO = 1.7;
const POINTS = 128;
const [side, before, into, out, look, end] = Array.from({ length: 6 }, () => new Vector3());
const tailLength = (speed: number) => 28 + speed * 0.1;

const OUT = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;
const glow = { transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending } as const;

export class BallView {
  readonly colour = new Color();
  private group = new Group();
  private shell = new MeshStandardMaterial({ roughness: 0.35 });
  private inside = new MeshBasicMaterial({ color: colour("bg") });
  /** Behind the island it still shows, faintly. */
  private sunk = new MeshBasicMaterial({ depthTest: false, transparent: true, opacity: 0.35 });
  private light = new PointLight(0xffffff, 0, 24, 1.25);
  private sunken: Mesh;
  private halo: Mesh<PlaneGeometry, ShaderMaterial>;
  /** Straight below the ball, where shadows from a slanted light would mislead. */
  readonly mark: Mesh<PlaneGeometry, ShaderMaterial>;
  private tail: Mesh<BufferGeometry, ShaderMaterial>;
  /** Where the ball was, newest first. The first one is where it is now. */
  private path: Vector3[] = [];
  private seen = 0;
  private ring = 0;

  constructor(scene: Scene) {
    const solid = ball(RADIUS);
    const shell = new Mesh(mergeGeometries([half(solid, GAP, 1), half(solid, GAP, -1)]), this.shell);
    shell.castShadow = true;
    this.group.add(shell, new Mesh(core(solid, GAP, 0.86), this.inside));
    this.sunken = new Mesh(half(solid, 0, 1), this.sunk);

    const tint = { value: this.colour }, strength = { value: 1 };
    this.halo = new Mesh(new PlaneGeometry(HALO * 2, HALO * 2), new ShaderMaterial({
      ...glow,
      uniforms: { tint, strength, ring: { value: 0 }, turn: { value: 0 } },
      // its depth is taken a bit closer to the camera, so the floor doesn't cut the ring off
      vertexShader: `varying vec2 p; void main() {
        p = position.xy;
        vec4 seen = modelViewMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * seen;
        vec4 closer = projectionMatrix * (seen + vec4(0., 0., min(1.2, -seen.z * .5), 0.));
        gl_Position.z = closer.z / closer.w * gl_Position.w;
      }`,
      // short strokes, leaning like the logo's cut
      fragmentShader: `varying vec2 p; uniform vec3 tint; uniform float strength, ring, turn;
        void main() {
          float r = length(p), glow = .42 * exp(-r * r * 3.2) * smoothstep(.16, .38, r), edge = 1. - smoothstep(1.1, ${HALO.toFixed(1)}, r);
          r /= 1.6 - .6 * ring; // closes in on the ball as it lights up
          float a = atan(p.y, p.x) + turn + (r - ${RING.toFixed(1)}) * ${Math.tan((CUT_DEGREES * Math.PI) / 180).toFixed(2)};
          float stroke = abs(fract(a * 12. / 6.28319) - .5) * 2.;
          float at = abs(r - ${RING.toFixed(1)});
          float mark = (1. - smoothstep(.08, .17, at)) * (1. - smoothstep(.2, .45, stroke));
          vec3 light = tint * (glow + ring * .3 * exp(-at * at * 26.)) + mix(tint, vec3(1.), .45) * ring * mark * 1.3;
          gl_FragColor = vec4(light * edge * strength, 1.);${OUT}
        }`,
    }));

    this.mark = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      ...glow,
      uniforms: { tint, near: { value: 0 } },
      vertexShader: `varying vec2 p; void main() { p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: `varying vec2 p; uniform vec3 tint; uniform float near; void main() {
        float r = length(p), soft = fwidth(r) + .02;
        gl_FragColor = vec4(tint * near * (.55 * (1. - smoothstep(0., soft, abs(r - .9) - .035)) + .3 * exp(-r * r * 5.)), 1.);${OUT}
      }`,
    }));
    this.mark.rotation.x = -Math.PI / 2;

    const g = new BufferGeometry(), index: number[] = [];
    g.setAttribute("position", new BufferAttribute(new Float32Array(POINTS * 6), 3));
    // how far along the tail, and which side of it
    g.setAttribute("place", new BufferAttribute(new Float32Array(POINTS * 4), 2));
    for (let i = 1; i < POINTS; i++) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
    g.setIndex(index);
    this.tail = new Mesh(g, new ShaderMaterial({
      ...glow,
      uniforms: { tint, strength },
      vertexShader: `attribute vec2 place; varying vec2 q; void main() { q = place; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }`,
      fragmentShader: `uniform vec3 tint; uniform float strength; varying vec2 q; void main() {
        float left = 1. - q.x, side = 1. - abs(q.y);
        vec3 c = tint * smoothstep(0., .7, side) * left * .8 + vec3(1.) * smoothstep(.55, 1., side) * left * left * left * .9;
        gl_FragColor = vec4(c * strength, 1.);${OUT}
      }`,
    }));
    this.tail.frustumCulled = false;
    scene.add(this.group, this.sunken, this.mark, this.halo, this.tail, this.light);
  }

  /** It marks the floor below it. */
  marks = true;

  /** The tail so far, to go on with it after something else was shown. */
  get trail() { return { path: this.path, seen: this.seen, ring: this.ring }; }
  set trail(trail) { Object.assign(this, trail); }

  get at() { return this.group.visible ? this.group.position : null; }

  update(at: Vector3 | null, velocity: Vector3, onYou: boolean, camera: Camera, time: number, dt: number) {
    this.group.visible = this.tail.visible = this.halo.visible = this.mark.visible = !!at;
    this.sunken.visible = !!at && at.y < -0.1;
    this.light.intensity += ((at ? 6.5 : 0) - this.light.intensity) * (1 - Math.exp(-12 * dt));
    if (!at) {
      this.path = [];
      this.seen = this.ring = 0;
      return;
    }
    this.seen += dt;
    this.colour.lerp(colour(onYou ? "down" : "fg"), this.seen < 0.05 ? 1 : 1 - Math.exp(-70 * dt));
    this.shell.color.copy(this.colour);
    this.shell.emissive.copy(this.colour);
    this.shell.emissiveIntensity = onYou ? 1.05 : 0.7;
    this.sunk.color.copy(this.colour);
    this.light.color.copy(this.colour);

    const away = camera.position.distanceTo(at), larger = enlarged(away);
    this.group.position.copy(at);
    this.group.scale.setScalar(Math.min(1, this.seen * 14) * larger);
    this.sunken.position.copy(at);
    this.sunken.scale.setScalar(larger);
    this.light.position.copy(at);
    if (at.y > -0.7) this.light.position.y = Math.max(0.7, at.y);
    const speed = velocity.length();
    if (speed > 1) {
      const axis = new Vector3(velocity.z, 0, -velocity.x);
      if (axis.lengthSq() > 1e-4) this.group.quaternion.premultiply(new Quaternion().setFromAxisAngle(axis.normalize(), Math.min(speed * 0.25, 22) * dt));
    }

    const over = Math.max(Math.abs(at.x), Math.abs(at.z)) < ISLAND && at.y > 0;
    this.mark.visible = this.marks && over && at.y < MARKED;
    this.mark.position.set(at.x, 0.015, at.z);
    this.mark.scale.setScalar(0.45 + at.y * 0.09);
    this.mark.material.uniforms.near.value = (1 - at.y / MARKED) ** 1.5;

    this.ring += (Number(onYou) - this.ring) * (1 - Math.exp(-18 * dt));
    const { uniforms } = this.halo.material;
    uniforms.ring.value = this.ring;
    uniforms.turn.value = time * 2.4;
    // it passes right by the camera: don't fill the screen with light
    uniforms.strength.value = MathUtils.smoothstep(away, 0.8, 4);
    this.halo.position.copy(at);
    this.halo.quaternion.copy(camera.quaternion);
    this.halo.scale.setScalar(larger);
    this.drawTail(at, camera, tailLength(speed));
  }

  private drawTail(at: Vector3, camera: Camera, length: number) {
    const { path } = this, step = length / (POINTS - 2);
    if (!path.length) path.push(at.clone());
    path[0].copy(at);
    if (path.length < 2 || path[0].distanceTo(path[1]) > step) path.unshift(at.clone());
    const { position, place } = this.tail.geometry.attributes;
    before.set(0, 0, 0);
    // just after a spawn there is less of it
    let whole = 0;
    for (let i = 1; i < path.length && whole < length; i++) whole += path[i - 1].distanceTo(path[i]);
    length = Math.max(0.01, Math.min(length, whole));
    let gone = 0, last = 0, n = 0;
    for (; n < POINTS && n < path.length; n++) {
      const p = end.copy(path[n]);
      if (n) {
        const piece = path[n - 1].distanceTo(p);
        // the last piece is cut off where the tail ends
        if (gone + piece > length) {
          p.lerpVectors(path[n - 1], path[n], (length - gone) / piece);
          path.length = n + 1;
        }
        gone = Math.min(length, gone + piece);
        last = gone / length;
      }
      const newer = path[Math.max(0, n - 1)], older = path[Math.min(n + 1, path.length - 1)];
      // pointed where the ball turned back on itself
      const straight = n && n < path.length - 1 ? into.copy(newer).sub(path[n]).normalize().dot(out.copy(path[n]).sub(older).normalize()) : 1;
      side.copy(newer).sub(older).cross(look.copy(camera.position).sub(p));
      if (side.lengthSq() < 1e-8) side.copy(before);
      else if (side.dot(before) < 0) side.negate();
      before.copy(side);
      const wide = RADIUS * enlarged(look.length()) * 0.85 * (1 - last) ** 0.8 * Math.max(0.05, straight * 0.5 + 0.5);
      if (side.lengthSq() > 0) side.setLength(wide);
      position.setXYZ(n * 2, p.x + side.x, p.y + side.y, p.z + side.z);
      position.setXYZ(n * 2 + 1, p.x - side.x, p.y - side.y, p.z - side.z);
      place.setXY(n * 2, last, 1);
      place.setXY(n * 2 + 1, last, -1);
    }
    this.tail.geometry.setDrawRange(0, (n - 1) * 6);
    position.needsUpdate = place.needsUpdate = true;
  }
}
