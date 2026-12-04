import { pointsAttr } from "./geometry.mjs";
import { canvasPalette, preferences } from "./preferences.mjs";

export const linePatterns = { solid: "实线", dash: "虚线", dot: "点线", dashDot: "点划线" };
export const arrowShapes = { none: "无", open: "开放箭头", triangle: "实心三角", diamond: "菱形", circle: "圆点" };
export const markDefaults = { color: "#73849a", width: 1.8 };
export const wireDefaults = () => ({
  color: canvasPalette(preferences.theme, preferences.palettes).wire,
  width: preferences.wireWidth,
});

export function validLineStyle(style, wire = false) {
  if (style === undefined) return true;
  if (!style || typeof style !== "object" || Array.isArray(style)) return false;
  const { color, width, pattern, startArrow, endArrow } = style;
  if (color !== undefined && !(typeof color === "string" && /^#[a-f0-9]{6}$/i.test(color))) return false;
  if (width !== undefined && !(Number.isFinite(width) && width >= 0.5 && width <= 12)) return false;
  const allowed = (v, choices) => v === undefined || (typeof v === "string" && Object.hasOwn(choices, v));
  return !wire || (allowed(pattern, linePatterns) && allowed(startArrow, arrowShapes) && allowed(endArrow, arrowShapes));
}

function arrowMarkup(shape, tip, neighbor, color, width) {
  if (!shape || shape === "none" || !neighbor) return "";
  const angle = Math.atan2(tip[1] - neighbor[1], tip[0] - neighbor[0]) * 180 / Math.PI;
  const length = Math.min(7 + 1.5 * width, Math.hypot(tip[0] - neighbor[0], tip[1] - neighbor[1]));
  const half = length * 0.42;
  const transform = `translate(${tip.join(" ")}) rotate(${angle})`;
  if (shape === "circle")
    return `<circle transform="${transform}" cx="${-half}" cy="0" r="${half}" fill="${color}"/>`;
  const d = shape === "diamond"
    ? `M0 0 L${-length / 2} ${half} L${-length} 0 L${-length / 2} ${-half} Z`
    : `M${-length} ${half} L0 0 L${-length} ${-half}${shape === "open" ? "" : " Z"}`;
  return `<path transform="${transform}" d="${d}" fill="${shape === "open" ? "none" : color}" stroke="${color}" stroke-width="${Math.min(width, 2)}" stroke-linejoin="round"/>`;
}

export function wireInk(points, style = {}, selected = false) {
  if (!points.length) return "";
  const { color = "var(--canvas-wire)", width = preferences.wireWidth, pattern, startArrow, endArrow } = style;
  const strokeWidth = style.width ?? "var(--canvas-wire-width)";
  const dash = { dash: [4, 2], dot: [0.1, 2], dashDot: [4, 2, 0.1, 2] }[pattern];
  const line = `<polyline points="${pointsAttr(points)}" fill="none"`;
  const start = points[0], end = points.at(-1);
  const differs = (tip) => (p) => p[0] !== tip[0] || p[1] !== tip[1];
  return '<g pointer-events="none">' +
    (selected ? `${line} stroke="var(--canvas-selectedWire)" stroke-width="${width + 3}"/>` : "") +
    `${line} stroke="${color}" stroke-width="${strokeWidth}" stroke-linecap="round"` +
    (dash ? ` stroke-dasharray="${dash.map((n) => n * width).join(" ")}"` : "") + "/>" +
    (startArrow ? arrowMarkup(startArrow, start, points.find(differs(start)), color, width) : "") +
    (endArrow ? arrowMarkup(endArrow, end, [...points].reverse().find(differs(end)), color, width) : "") + "</g>";
}
