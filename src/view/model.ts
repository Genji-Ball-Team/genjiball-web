// The fighter's model: one skinned mesh from tools/fighter-model.py, painted by what each part is made of. It can come apart
// along the logo's cut: the same mesh is then drawn twice, each time leaving out the other half.
import {
  Bone, BufferAttribute, BufferGeometry, Color, DoubleSide, Group, Matrix4, MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking, Skeleton, SkinnedMesh, Sphere,
  Vector3, Vector4, type Material,
} from "three";
import { colour, type C } from "./theme.ts";

type Side = "L" | "R";
export type BoneName = "pelvis" | "chest" | "head" | "sword" | "clothA" | "clothB" | "sheath" | `${"shoulder" | "arm" | "fore" | "hand" | "thigh" | "shin" | "foot"}${Side}`;

// fighter-model.py exports just one indexed mesh, packed attributes and a flat row of bones.
// Read those views directly instead of shipping a whole scene loader.
interface FighterFile {
  meshes: { primitives: { attributes: Record<string, number>; indices: number }[] }[];
  skins: { joints: number[] }[];
  nodes: { name: BoneName; translation: number[] }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string }[];
  bufferViews: { byteOffset?: number; byteStride?: number }[];
}
async function loadFighter() {
  const response = await fetch(`${import.meta.env.BASE_URL}fighter.glb`);
  if (!response.ok) throw new Error(response.statusText);
  const bytes = await response.arrayBuffer(), header = new DataView(bytes);
  const length = header.getUint32(12, true), binary = 20 + length + 8;
  const file: FighterFile = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, length)));
  const { attributes, indices } = file.meshes[0].primitives[0];
  function attribute(index: number, type: string, size: number) {
    const a = file.accessors[index], view = file.bufferViews[a.bufferView];
    const ArrayType = a.componentType === 5126 ? Float32Array : a.componentType === 5123 ? Uint16Array : a.componentType === 5121 ? Uint8Array : null;
    if (!ArrayType || type !== a.type || view.byteStride && view.byteStride !== size * ArrayType.BYTES_PER_ELEMENT) throw new Error("Unexpected fighter layout");
    return new BufferAttribute(new ArrayType(bytes, binary + (view.byteOffset ?? 0) + (a.byteOffset ?? 0), size * a.count), size);
  }
  const whole = new BufferGeometry();
  whole.setIndex(attribute(indices, "SCALAR", 1));
  whole.setAttribute("position", attribute(attributes.POSITION, "VEC3", 3));
  whole.setAttribute("normal", attribute(attributes.NORMAL, "VEC3", 3));
  whole.setAttribute("skinIndex", attribute(attributes.JOINTS_0, "VEC4", 4));
  whole.setAttribute("skinWeight", attribute(attributes.WEIGHTS_0, "VEC4", 4));
  whole.setAttribute("_kind", attribute(attributes._KIND, "SCALAR", 1));
  new SkinnedMesh(whole).normalizeSkinWeights();
  return { whole, bones: file.skins[0].joints.map((i) => file.nodes[i]) };
}
const { whole, bones } = await loadFighter();
const names = bones.map((b) => b.name);
/** Where every bone is in the model, standing straight with its arms down. */
export const REST = Object.fromEntries(bones.map((b) => [b.name, new Vector3().fromArray(b.translation)])) as Record<BoneName, Vector3>;
const inverses = names.map((name) => new Matrix4().makeTranslation(REST[name].clone().negate()));
/** Only the sword, the hands and the forearms: what you see of yourself in first person. */
const arms = (() => {
  const g = new BufferGeometry(), index = whole.index!, bones = whole.attributes.skinIndex, kept: number[] = [];
  const near = new Set<BoneName>(["sword", "handL", "handR", "foreL", "foreR"]);
  for (let i = 0; i < index.count; i += 3) {
    const corners = [0, 1, 2].map((k) => index.getX(i + k));
    if (corners.every((c) => near.has(names[bones.getX(c)]))) kept.push(...corners);
  }
  for (const [name, a] of Object.entries(whole.attributes)) g.setAttribute(name, a);
  g.setIndex(kept);
  return g;
})();
for (const g of [whole, arms]) g.boundingSphere = new Sphere(new Vector3(0, 0.8, 0), 1.7);

// In the order of the kinds in the script: suit, plate, main, cloth, light, steel, edge, wrap. A vertex has its kind as a whole
// number, plus 10 on the sword, and how open it is to the light as the fraction.
const tint = (name: keyof typeof C, times = 1) => `vec3(${colour(name, times).toArray().join()})`;
const paint = (you: boolean) => [
  tint("edge", 0.58), tint("edge", 0.95), you ? tint("green") : tint("soft", 1.12), tint(you ? "green" : "muted", you ? 0.17 : 0.3), tint("bg"),
  tint("fg", 0.72), tint("fg", 0.9), tint("edge", 0.22),
].join();

interface Half { side: { value: number }; piece: { value: Matrix4 } }
/** Leaves out what's on the other side of the cut, moves the half as a whole, and paints the inside as the glowing cut. */
function patch(material: Material, own: object, depth = false) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, own);
    shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>
      attribute float _kind; uniform bool player; uniform vec4 cut; uniform mat4 piece;
      const vec3 botPaint[8] = vec3[8](${paint(false)});
      const vec3 playerPaint[8] = vec3[8](${paint(true)});
      // Roughness and metalness.
      const vec2 surface[8] = vec2[8](vec2(.78,0.), vec2(.4,.4), vec2(.42,.05), vec2(.85,0.), vec2(.6,0.), vec2(.3,.6), vec2(.4,.25), vec2(.7,0.));
      varying vec3 vPaint; varying vec2 vSurface; varying float vLit; varying float vOff; varying float vShade; varying float vKeen;`)
      .replace("#include <defaultnormal_vertex>", "objectNormal = mat3(piece) * objectNormal;\n#include <defaultnormal_vertex>")
      .replace("#include <skinning_vertex>", `#include <skinning_vertex>
      int kind = int(mod(_kind, 10.));
      vShade = fract(_kind) / .98;
      vPaint = player ? playerPaint[kind] : botPaint[kind]; vSurface = surface[kind]; vLit = kind == 4 ? 1. : 0.; vKeen = kind == 6 ? .22 : 0.;
      vOff = _kind > 9. ? 99. : dot(transformed, cut.xyz) - cut.w; // the sword stays whole
      transformed = (piece * vec4(transformed, 1.)).xyz;`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <common>", `#include <common>
      uniform float side; uniform float burnt; uniform vec3 glow; uniform vec3 inside; uniform vec3 rim;
      varying vec3 vPaint; varying vec2 vSurface; varying float vLit; varying float vOff; varying float vShade; varying float vKeen;`)
      .replace("#include <clipping_planes_fragment>", "#include <clipping_planes_fragment>\nif (side != 0. && vOff * side < burnt) discard;");
    if (depth) return;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <color_fragment>", "diffuseColor.rgb = vPaint;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vSurface.x;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = vSurface.y;")
      .replace("#include <emissivemap_fragment>", `totalEmissiveRadiance = vLit * glow + vPaint * vKeen + rim * vShade * pow(1. - abs(dot(normal, normalize(vViewPosition))), 4.);
      if (side != 0.) totalEmissiveRadiance += inside * smoothstep(.045, 0., vOff * side - burnt);`)
      .replace("#include <aomap_fragment>", `reflectedLight.indirectDiffuse *= vShade;
      reflectedLight.indirectSpecular *= vShade;
      reflectedLight.directDiffuse *= .4 + .6 * vShade;
      reflectedLight.directSpecular *= vShade;`)
      .replace("#include <opaque_fragment>", "if (side != 0. && !gl_FrontFacing) outgoingLight = inside;\n#include <opaque_fragment>");
  };
}

export class Model {
  readonly group = new Group();
  readonly bones = {} as Record<BoneName, Bone>;
  /** The light in the cut. */
  readonly glow = { value: new Color() };
  /** The two halves after a hit; before that, the first one is the whole fighter. */
  readonly halves: (Half & { mesh: SkinnedMesh })[];
  private skeleton: Skeleton;
  /** The plane of the cut (normal, distance), how far it has burnt away from there, and the colour of the inside. */
  readonly cut = { value: new Vector4() };
  readonly burnt = { value: 0 };
  readonly inside = { value: new Color() };

  constructor(you: boolean) {
    const bones = names.map((name) => {
      const bone = (this.bones[name] = new Bone());
      bone.position.copy(REST[name]);
      return bone;
    });
    this.group.add(...bones);
    const skeleton = (this.skeleton = new Skeleton(bones, inverses));
    const shared = {
      player: { value: you }, rim: { value: colour(you ? "green" : "soft", 0.22) },
      glow: this.glow, cut: this.cut, burnt: this.burnt, inside: this.inside,
    };
    this.halves = [0, 1].map(() => {
      const half = { side: { value: 0 }, piece: { value: new Matrix4() } }, own = { ...shared, ...half };
      const material = new MeshStandardMaterial({ side: DoubleSide }), depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
      patch(material, own);
      patch(depth, own, true);
      const mesh = new SkinnedMesh(whole, material);
      mesh.customDepthMaterial = depth;
      mesh.castShadow = true;
      mesh.bind(skeleton, new Matrix4());
      this.group.add(mesh);
      return { ...half, mesh };
    });
    this.join();
  }

  /** The shape is everyone's and stays. */
  dispose() {
    this.skeleton.dispose();
    for (const { mesh } of this.halves) {
      (mesh.material as MeshStandardMaterial).dispose();
      mesh.customDepthMaterial!.dispose();
    }
  }
  set armsOnly(on: boolean) {
    this.halves[0].mesh.geometry = on ? arms : whole;
  }
  /** Two halves from now on, cut through `point`. */
  split(normal: Vector3, point: Vector3) {
    this.cut.value.set(...normal.toArray(), normal.dot(point));
    this.halves.forEach(({ mesh, side }, i) => {
      side.value = i ? -1 : 1;
      mesh.visible = true;
      mesh.frustumCulled = false;
    });
  }
  join() {
    this.burnt.value = 0;
    this.halves.forEach(({ mesh, side, piece }, i) => {
      side.value = 0;
      piece.value.identity();
      mesh.visible = !i;
      mesh.frustumCulled = true;
    });
  }
}
