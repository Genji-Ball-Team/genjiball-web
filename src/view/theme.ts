// The site's colour tokens (@genji-ball-team/ui) as numbers for materials, and the logo's shape.
import { Color } from "three";

export const C = {
  bg: "#080c0d", panel: "#0d1213", raised: "#141b1c", border: "#222b2c", edge: "#616b6d",
  muted: "#818b8d", soft: "#b8bfc0", fg: "#eef3f4", green: "#67d49a", down: "#f68443",
} as const;
export const colour = (name: keyof typeof C, times = 1) => new Color(C[name]).multiplyScalar(times);

/** The logo is a disc with one straight cut: its slope in degrees, and half its width as a share of the radius. */
export const CUT_DEGREES = 35;
export const CUT = 0.134;

export const glsl = (name: keyof typeof C, times = 1) => {
  const { r, g, b } = colour(name, times);
  return `vec3(${r.toFixed(5)}, ${g.toFixed(5)}, ${b.toFixed(5)})`;
};
/** 1 inside the logo, 0 outside; `q` is measured in radii and `soft` is how wide the edge is. */
export const LOGO_GLSL = /* glsl */ `
float logo(vec2 q, float soft) {
  float off = abs(dot(q, vec2(${(-Math.sin((CUT_DEGREES * Math.PI) / 180)).toFixed(4)}, ${Math.cos((CUT_DEGREES * Math.PI) / 180).toFixed(4)})));
  return (1. - smoothstep(1. - soft, 1. + soft, length(q))) * smoothstep(${CUT} - soft, ${CUT} + soft, off);
}`;
