// The place: Workshop Island, a tall block on rocks with the sea far below, and the logo as the moon. There are three
// waters, as in v1: players float on an unseen surface at the island's edge (sim/body.ts), the ball skims on another at
// -15 (sim/ball.ts), and only the sea at the bottom is drawn.
import {
  BoxGeometry, DirectionalLight, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, PMREMGenerator, PlaneGeometry,
  Scene, ShaderMaterial, SphereGeometry, Vector3, BackSide, DoubleSide, Color, IcosahedronGeometry, BufferAttribute, BufferGeometry, DataTexture, Fog, LinearFilter, LinearMipmapLinearFilter, Points, PointsMaterial, RepeatWrapping, type WebGLRenderer,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { BALL_WATER, ISLAND } from "../sim/ball.ts";
import { BUBBLE, CENTRE } from "../sim/body.ts";
import { Random } from "../sim/math.ts";
import { C, LOGO_GLSL, colour, glsl } from "./theme.ts";

/** Worked out from a screenshot of the map, to within a few metres. */
export const SEA = -26;
const WALL = ISLAND - 0.2, SHORE = 24.5;
const MOON = new Vector3(0, 0.2, -1).normalize();
const MOON_SIZE = 0.2;
/** The air at the horizon: what everything far away fades to. */
const HAZE = `vec3(.0125, .0245, .0265)`;
const SEA_DEEP = `vec3(.0016, .0058, .0072)`, SEA_CREST = `vec3(.0085, .031, .0335)`;
const LAMP_AT = new Vector3(9, 26, 14);
const LAMP = `vec3(${LAMP_AT.clone().normalize().toArray().map((n) => n.toFixed(4)).join()})`;

const SKY = /* glsl */ `
${LOGO_GLSL}
const vec3 MOON = vec3(${MOON.x.toFixed(5)}, ${MOON.y.toFixed(5)}, ${MOON.z.toFixed(5)});
vec3 sky(vec3 d, float soft) {
  float haze = .72 * exp(-max(d.y, 0.) * 11.) + .28 * exp(-max(d.y, 0.) * 2.2);
  float side = .5 + .5 * dot(normalize(d.xz + 1e-5), MOON.xz);
  vec3 c = mix(${glsl("bg", 0.8)}, mix(${HAZE}, ${glsl("green", 0.11)}, side * side * side * .7), haze);
  float front = dot(d, MOON);
  if (front > 0.) {
    vec3 across = normalize(cross(MOON, vec3(0., 1., 0.)));
    vec2 q = vec2(dot(d, across), dot(d, cross(across, MOON))) / front / ${MOON_SIZE.toFixed(3)};
    c = mix(c, ${glsl("green", 0.78)} * (.82 + .18 * q.y), logo(q, soft));
  }
  return c;
}`;

const skyMaterial = () => new ShaderMaterial({
  side: BackSide,
  depthWrite: false,
  vertexShader: `varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position.z = gl_Position.w; }`,
  fragmentShader: `varying vec3 d; ${SKY}
    float grain(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      gl_FragColor = vec4(sky(normalize(d), .006) + (grain(gl_FragCoord.xy) - .5) * .0015, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

/** Waves as a picture that repeats: slope in red and green, height in blue. Read a few times at different sizes it never
    looks the same twice, and it costs far less than working the waves out per pixel. */
function waves() {
  const size = 256, random = new Random(11), sum = new Float32Array(size * size * 3), most = [0, 0, 0];
  for (let n = 0; n < 48; n++) {
    // mostly along one wind direction, whole waves per tile so the edges meet
    const long = 1 + Math.floor(18 * random.next() ** 1.7), turn = 0.6 + (random.next() - 0.5) * 2.4;
    const kx = Math.round(Math.cos(turn) * long), ky = Math.round(Math.sin(turn) * long), k = Math.hypot(kx, ky);
    if (!k) continue;
    const high = k ** -1.15, start = random.next() * 7;
    for (let y = 0, at = 0; y < size; y++) for (let x = 0; x < size; x++, at += 3) {
      const a = ((kx * x + ky * y) / size) * Math.PI * 2 + start, slope = Math.cos(a) * high;
      sum[at] += slope * kx;
      sum[at + 1] += slope * ky;
      sum[at + 2] += Math.sin(a) * high;
    }
  }
  sum.forEach((v, n) => (most[n % 3] = Math.max(most[n % 3], Math.abs(v))));
  const data = new Uint8Array(size * size * 4);
  for (let n = 0; n < size * size; n++) for (const c of [0, 1, 2]) data[n * 4 + c] = 127.5 + (sum[n * 3 + c] / most[c]) * 127;
  const texture = new DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

const waterMaterial = () => new ShaderMaterial({
  uniforms: { time: { value: 0 }, ball: { value: new Vector3(0, -99, 0) }, ballColour: { value: colour("fg") }, waves: { value: waves() } },
  vertexShader: `varying vec3 p; void main() { vec4 w = modelMatrix * vec4(position, 1.); p = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `varying vec3 p; uniform float time; uniform vec3 ball, ballColour; uniform sampler2D waves; ${SKY}
    vec3 wave(vec2 at) { return texture2D(waves, at).xyz * 2. - 1.; }
    void main() {
      vec3 look = p - cameraPosition;
      float far = length(look);
      look /= far;
      vec2 q = p.xz;
      vec3 big = wave(q / 170. + time * vec2(.006, .004));
      vec3 mid = wave(vec2(q.y, -q.x) / 61. + time * vec2(-.013, .009));
      vec3 small = wave(q / 19. + big.xy * .08 + time * vec2(.03, .038));
      vec3 fine = wave(vec2(-q.y, q.x) / 7.3 + time * vec2(.05, -.04));
      vec2 slope = big.xy * .10 + vec2(-mid.y, mid.x) * .13 + small.xy * .12 + vec2(fine.y, -fine.x) * .07;
      float height = big.z * .3 + mid.z * .42 + small.z * .28;
      vec3 normal = normalize(vec3(slope.x, 1., slope.y));
      vec3 back = reflect(look, normal);
      back.y = abs(back.y);
      float fresnel = .03 + .97 * pow(1. - max(dot(-look, normal), 0.), 5.);
      // the sky, or the island where it stands in the way
      vec3 one = (vec3(-${WALL}, ${SEA.toFixed(1)}, -${WALL}) - p) / back, two = (vec3(${WALL}, 0., ${WALL}) - p) / back;
      vec3 near = min(one, two), rest = max(one, two);
      float enter = max(near.x, max(near.y, near.z)), leave = min(rest.x, min(rest.y, rest.z));
      bool blocked = enter > 0. && enter < leave;
      vec3 seen = blocked ? mix(${glsl("raised", 0.8)}, ${glsl("green")}, smoothstep(-.5, -.1, p.y + back.y * enter)) : sky(back, .05);
      // deep in the troughs, clearer where a crest lets light through
      vec3 c = mix(${SEA_DEEP}, ${SEA_CREST}, smoothstep(-.35, .7, height));
      // the side of a wave that faces you is lighter than its back
      float facing = dot(slope, -normalize(look.xz)) * 7.;
      c *= clamp(1. + facing, .25, 2.6);
      c = mix(c, seen, fresnel);
      if (!blocked) {
        c += ${glsl("green")} * pow(max(dot(back, MOON), 0.), 40.) * .22;
        c += ${glsl("soft")} * pow(max(dot(back, ${LAMP}), 0.), 220.) * .55;
      }
      // the ball, mirrored
      vec3 toBall = ball - p;
      c += ballColour * pow(max(dot(back, normalize(toBall)), 0.), 160.) * step(-50., ball.y) * .8;
      // foam: a torn web round the rocks, and here and there on a high crest
      float shore = length(max(abs(q) - ${SHORE.toFixed(1)}, 0.));
      vec3 lace = wave(q / 23. + slope * .5 + time * .004);
      float web = 1. - abs(lace.z + small.z * .4 + fine.z * .2) * 3.4;
      float wash = exp(-max(shore - 1. - .5 * sin(time * .8 + big.z * 9.), 0.) * .55);
      float foam = smoothstep(1. - wash * .8, 1.3 - wash * .55, web) * step(.01, wash);
      foam += smoothstep(.62, .85, height) * smoothstep(.45, .95, web) * .3 * exp(-far * .006);
      c = mix(c, ${glsl("soft", 0.7)}, min(foam, 1.) * .8);
      c = mix(c, sky(normalize(vec3(look.x, .004, look.z)), .02), smoothstep(90., 850., far));
      gl_FragColor = vec4(c, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

/** The floor's lines are worked out per pixel, so they stay thin and sharp at any distance. */
function floorMaterial() {
  const material = new MeshStandardMaterial({ color: colour("raised", 1.5), roughness: 0.78, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 at;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nat = (modelMatrix * vec4(position, 1.)).xyz;");
    const ring = Math.sqrt(BUBBLE ** 2 - CENTRE[1] ** 2);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 at; ${LOGO_GLSL}
      float lines(vec2 p, float every, float wide) {
        vec2 q = abs(fract(p / every - .5) - .5) * every, w = fwidth(p);
        vec2 l = (1. - smoothstep(vec2(wide), vec2(wide) + w * 1.2, q)) * min(vec2(1.), vec2(wide * 2.) / w);
        return max(l.x, l.y);
      }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
      float top = step(-.001, at.y);
      diffuseColor.rgb = mix(diffuseColor.rgb, ${glsl("edge", 0.55)}, top * max(lines(at.xz, 2., .008) * .55, lines(at.xz, 10., .016)));
      vec2 mid = vec2(at.x, -at.z) / ${ring.toFixed(3)};
      float away = length(mid), soft = fwidth(away) + 1e-4;
      float mark = logo(mid / .86, soft);
      float circle = 1. - smoothstep(.006, .006 + soft * 1.5, abs(away - 1.));
      diffuseColor.rgb = mix(diffuseColor.rgb, ${glsl("panel")}, top * (1. - smoothstep(1. - soft, 1., away)));
      diffuseColor.rgb = mix(diffuseColor.rgb, ${glsl("green", 0.55)}, top * mark * .4);
      diffuseColor.rgb = mix(diffuseColor.rgb, ${glsl("green")}, top * circle);`)
      // the green line along the edge again: from afar the one below is thinner than a pixel, and without anti-aliasing it breaks up
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      float rim = ${ISLAND.toFixed(1)} - max(abs(at.x), abs(at.z)), fine = fwidth(rim);
      totalEmissiveRadiance += ${glsl("green", 1.15)} * top * (1. - smoothstep(fine * .5, fine * 1.3, rim)) * smoothstep(.02, .06, fine);`);
  };
  return material;
}

/** The block under the floor: plain panels with thin seams. */
function wallMaterial() {
  const material = new MeshStandardMaterial({ color: colour("edge", 0.62), roughness: 0.85, metalness: 0 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 at;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nat = (modelMatrix * vec4(position, 1.)).xyz;");
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 at;")
      .replace("#include <color_fragment>", `#include <color_fragment>
      float along = abs(at.x) > abs(at.z) ? at.z : at.x, wide = min(fwidth(along), 1.);
      float seam = 1. - smoothstep(.03, .03 + wide * 1.2, abs(fract(along / 5. - .5) - .5) * 5.);
      float panel = fract(sin(floor(along / 5.) * 12.9 + (abs(at.x) > abs(at.z) ? sign(at.x) : 3. * sign(at.z)) * 4.1) * 437.5);
      diffuseColor.rgb *= (.85 + .3 * panel) * (1. - .6 * seam) * mix(.55, 1., smoothstep(${(SEA + 2).toFixed(1)}, -4., at.y));`);
  };
  return material;
}

/** Rocks round the foot of the block. They stay below the ball's water, so the ball never flies through one. */
function rocks() {
  const random = new Random(7), between = (a: number, b: number) => a + (b - a) * random.next(), all: BufferGeometry[] = [];
  const rock = (x: number, y: number, z: number, wide: number, high: number) => {
    const g = new IcosahedronGeometry(1, 1), p = g.attributes.position, moved = new Map<string, Vector3>(), turn = between(0, 6.3);
    for (let i = 0; i < p.count; i++) {
      const v = new Vector3().fromBufferAttribute(p, i), key = v.toArray().map((n) => n.toFixed(3)).join();
      if (!moved.has(key)) moved.set(key, v.clone().multiplyScalar(between(0.78, 1.16)).multiply(new Vector3(wide, high, wide * 0.8)).applyAxisAngle(new Vector3(0, 1, 0), turn).add(new Vector3(x, y, z)));
      const to = moved.get(key)!;
      p.setXYZ(i, to.x, Math.min(to.y, BALL_WATER - 0.6), to.z);
    }
    all.push(g);
  };
  for (const side of [-1, 1]) for (const across of [0, 1]) {
    const put = (along: number, out: number, y: number, wide: number, high: number) => rock(across ? side * out : along, y, across ? along : side * out, wide, high);
    for (let along = -21; along <= 21; along += between(3, 4.6)) put(along, between(20.8, 22), between(-25, -22), between(2.2, 3.6), between(3.5, 7));
    for (let i = 0; i < 9; i++) put(between(-25, 25), between(24.5, 28.5), SEA + between(-0.2, 0.2), between(0.35, 1.1), between(0.4, 0.9));
  }
  return mergeGeometries(all);
}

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
      gl_FragColor = vec4(mix(${glsl("bg", 0.5)}, ${glsl("soft", 0.42)}, line), a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  }));
  mesh.position.set(...CENTRE);
  mesh.renderOrder = -1; // the ball's glow and the countdown go on top
  return mesh;
}

/** Something to see yourself turn by when you look up. A few are bigger. */
function stars() {
  const random = new Random(3), at: number[] = [], tint: number[] = [], sizes = [[620, 1.6], [70, 3]] as const, all = new Group();
  for (const [count, size] of sizes) {
    at.length = tint.length = 0;
    while (at.length < count * 3) {
      const y = 0.06 + 0.94 * random.next(), turn = random.next() * Math.PI * 2, out = Math.sqrt(1 - y * y);
      const v = new Vector3(Math.sin(turn) * out, y, Math.cos(turn) * out);
      if (v.angleTo(MOON) < MOON_SIZE * 1.15) continue;
      const c = colour("soft", (0.22 + 0.8 * random.next() ** 2) * Math.min(1, y * 4));
      at.push(...v.multiplyScalar(900).toArray());
      tint.push(c.r, c.g, c.b);
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(at), 3));
    g.setAttribute("color", new BufferAttribute(new Float32Array(tint), 3));
    const points = new Points(g, new PointsMaterial({ size, sizeAttenuation: false, fog: false, vertexColors: true, transparent: true, depthWrite: false }));
    points.renderOrder = -9;
    all.add(points);
  }
  return all;
}

export function createWorld(renderer: WebGLRenderer, scene: Scene, shadows: number) {
  const sky = new Mesh(new SphereGeometry(1000, 48, 24), skyMaterial());
  sky.frustumCulled = false;
  sky.renderOrder = 10; // after everything solid, behind it all: only the sky you see is worked out
  const water = new Mesh(new PlaneGeometry(2400, 2400), waterMaterial());
  water.rotation.x = -Math.PI / 2;
  water.position.y = SEA;
  const island = new Group();
  const slab = new Mesh(new BoxGeometry(ISLAND * 2, 0.7, ISLAND * 2), floorMaterial());
  slab.position.y = -0.35;
  slab.receiveShadow = true;
  const part = (half: number, top: number, bottom: number, material: MeshStandardMaterial) => {
    const mesh = new Mesh(new BoxGeometry(half * 2, top - bottom, half * 2), material);
    mesh.position.y = (top + bottom) / 2;
    return mesh;
  };
  island.add(
    slab,
    part(ISLAND - 0.7, -0.7, -2, new MeshStandardMaterial({ color: colour("panel", 0.6), roughness: 1 })),
    part(WALL, -2, SEA - 1, wallMaterial()),
    new Mesh(rocks(), new MeshStandardMaterial({ color: colour("edge", 0.5), roughness: 0.95, flatShading: true })),
  );
  // the green line along the edge, as on top of every page of the site
  const lit = new MeshBasicMaterial({ color: colour("green", 1.15) });
  for (const side of [-1, 1]) for (const across of [0, 1]) {
    const line = new Mesh(new BoxGeometry(ISLAND * 2 + 0.06, 0.05, 0.05), lit);
    line.position.set(across ? side * ISLAND : 0, -0.015, across ? 0 : side * ISLAND);
    line.rotation.y = across * Math.PI / 2;
    island.add(line);
  }
  const middle = bubble();
  scene.add(sky, stars(), water, island, middle);

  // light: soft from above, the moon from behind
  const key = new DirectionalLight(C.fg, 2.3);
  key.position.copy(LAMP_AT);
  key.castShadow = shadows > 0;
  key.shadow.mapSize.set(shadows, shadows);
  Object.assign(key.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 70 });
  key.shadow.radius = 3;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  const moon = new DirectionalLight(C.green, 0.35);
  moon.position.copy(MOON).multiplyScalar(50);
  scene.add(key, moon, new HemisphereLight(C.soft, C.raised, 0.9));
  scene.fog = new Fog(new Color(0.0125, 0.0245, 0.0265), 14, 110);
  scene.environment = surroundings(renderer);
  scene.environmentIntensity = 0.55;

  const { uniforms } = water.material;
  return {
    bubble: middle,
    update(time: number, ball: Vector3 | null, ballColour: typeof uniforms.ballColour.value) {
      uniforms.time.value = time;
      if (ball) uniforms.ball.value.copy(ball);
      else uniforms.ball.value.set(0, -99, 0);
      uniforms.ballColour.value.copy(ballColour);
    },
  };
}

/** What shiny things mirror: a dark room with a wide light above and the moon's green at the back. */
function surroundings(renderer: WebGLRenderer) {
  const room = new Scene();
  room.background = colour("panel");
  const panel = (name: keyof typeof C, power: number, w: number, h: number, at: Vector3) => {
    const mesh = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: colour(name, power), side: 2 }));
    mesh.position.copy(at);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  panel("fg", 5, 9, 5, new Vector3(3, 9, 4));
  panel("green", 0.9, 6, 5, new Vector3(0, 2.5, -10));
  panel("soft", 1.6, 2, 9, new Vector3(-10, 3, 2));
  const maker = new PMREMGenerator(renderer);
  const { texture } = maker.fromScene(room, 0.03);
  maker.dispose();
  return texture;
}
