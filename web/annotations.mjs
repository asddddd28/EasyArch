import { esc } from "./icons.mjs";
import { markDefaults, validLineStyle } from "./line-style.mjs";
import { selectsBounds, selectsRoute } from "./marquee.mjs";

export const fonts = [
  "Segoe UI",
  "Microsoft YaHei",
  "SimSun",
  "Arial",
  "Consolas",
  "Times New Roman",
];
export const annotationTypes = new Map([
  ["line", "直线"],
  ["rect", "矩形"],
  ["circle", "圆"],
  ["ellipse", "椭圆"],
  ["arrow", "箭头"],
]);

export function webAddress(value) {
  if (typeof value !== "string" || value.length > 4096 || !/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    return url.hostname && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export function linkAddress(value) {
  const web = webAddress(value);
  if (web) return web;
  if (typeof value !== "string" || value.length > 4096 || /[\x00-\x1f\x7f]/.test(value)) return null;
  try {
    let url;
    if (/^file:\/\/\//i.test(value)) {
      url = new URL(value);
      if (url.search || url.hash || /%(?:00|2f|5c)/i.test(url.pathname)) return null;
      decodeURIComponent(url.pathname);
    } else {
      const drive = /^[a-z]:[\\/]/i.test(value);
      if (!drive && !/^\/(?!\/)/.test(value)) return null;
      const path = drive ? "/" + value.replaceAll("\\", "/") : value;
      url = new URL("file:///");
      url.pathname = path.split("/").map((part, i) => drive && i === 1 ? part : encodeURIComponent(part)).join("/");
    }
    return url.protocol === "file:" && !url.host && !url.pathname.startsWith("//") &&
      !/%(?:00|2f|5c)/i.test(url.pathname) && url.pathname !== "/" && url.href.length <= 4096 ? url.href : null;
  } catch {
    return null;
  }
}

export function validAnnotation(m) {
  const point = (v) =>
    Array.isArray(v) && v.length === 2 && v.every(Number.isFinite);
  if (!point(m.a) || !point(m.b)) return false;
  if (m.kind === "image") {
    return m.a[0] !== m.b[0] && m.a[1] !== m.b[1] &&
      typeof m.src === "string" && m.src.length <= 12 * 1024 * 1024 &&
      /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(m.src) &&
      typeof m.name === "string" && [0, 90, 180, 270].includes(m.angle ?? 0) &&
      [m.flipH, m.flipV].every(v => v === undefined || typeof v === "boolean");
  }
  if (m.kind === "text")
    return (
      typeof m.text === "string" &&
      m.text.trim().length > 0 &&
      m.text.length <= 4096 &&
      (m.url === undefined || !!linkAddress(m.url)) &&
      Number.isFinite(m.size) &&
      m.size >= 4 &&
      m.size <= 160 &&
      typeof m.font === "string" &&
      m.font.trim().length > 0 &&
      /^#[a-f0-9]{6}$/i.test(m.color) &&
      [0, 90, 180, 270].includes(m.angle ?? 0)
    );
  if (!annotationTypes.has(m.kind) || !validLineStyle(m.style)) return false;
  const dx = Math.abs(m.a[0] - m.b[0]),
    dy = Math.abs(m.a[1] - m.b[1]);
  if (m.kind === "line" || m.kind === "arrow") return dx + dy > 0;
  return dx > 0 && dy > 0 && (m.kind !== "circle" || Math.abs(dx - dy) < 1e-7);
}

export function annotationEnd(kind, a, b, constrain) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  if (kind === "circle" || (constrain && ["rect", "ellipse"].includes(kind))) {
    const size = Math.max(Math.abs(dx), Math.abs(dy));
    return [
      a[0] + (Math.sign(dx) || 1) * size,
      a[1] + (Math.sign(dy) || 1) * size,
    ];
  }
  if (constrain && ["line", "arrow"].includes(kind))
    return Math.abs(dx) >= Math.abs(dy) ? [b[0], a[1]] : [a[0], b[1]];
  return b;
}
function outline(m) {
  const [x, y] = m.a,
    [u, v] = m.b;
  if (m.kind === "rect") return [m.a, [u, y], m.b, [x, v], m.a];
  if (m.kind !== "arrow") return [m.a, m.b];
  const dx = u - x,
    dy = v - y,
    len = Math.hypot(dx, dy) || 1,
    scale = Math.min(12, len * 0.4) / len;
  return [
    m.a,
    m.b,
    [u - scale * (dx + 0.45 * dy), v - scale * (dy - 0.45 * dx)],
    m.b,
    [u - scale * (dx - 0.45 * dy), v - scale * (dy + 0.45 * dx)],
  ];
}
export function annotationBounds(m) {
  const points = outline(m);
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    w: Math.max(...xs) - Math.min(...xs),
    h: Math.max(...ys) - Math.min(...ys),
  };
}
export function selectsAnnotation(box, m) {
  const { x, y, w, h } = annotationBounds(m);
  if (m.kind === "text" || m.kind === "image" || !box.crossing || !selectsBounds(box, x, y, w, h))
    return selectsBounds(box, x, y, w, h);
  if (m.kind !== "circle" && m.kind !== "ellipse")
    return selectsRoute(box, outline(m));
  const cx = x + w / 2,
    cy = y + h / 2;
  const distance = (dx, dy) => ((2 * dx) / w) ** 2 + ((2 * dy) / h) ** 2;
  return (
    distance(
      Math.max(0, box.left - cx, cx - box.right),
      Math.max(0, box.top - cy, cy - box.bottom),
    ) <= 1 &&
    distance(
      Math.max(Math.abs(box.left - cx), Math.abs(box.right - cx)),
      Math.max(Math.abs(box.top - cy), Math.abs(box.bottom - cy)),
    ) >= 1
  );
}
function textOrigin(m) {
  const { x, y, w, h } = annotationBounds(m);
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ][(m.angle ?? 0) / 90];
}
export function layoutText(m, measure) {
  const lines = m.text.split("\n"),
    [x, y] = textOrigin(m);
  const w = Math.max(1, ...lines.map(measure)),
    h = lines.length * m.size * 1.25;
  const offset = [
    [w, h],
    [-h, w],
    [-w, -h],
    [h, -w],
  ][(m.angle ?? 0) / 90];
  return { ...m, a: [x, y], b: [x + offset[0], y + offset[1]] };
}
export function annotationMarkup(m, selected = false, preview = false, forExport = false) {
  const { x, y, w, h } = annotationBounds(m);
  if (m.kind === "image") {
    const angle = m.angle ?? 0, iw = angle % 180 ? h : w, ih = angle % 180 ? w : h;
    const transform = `translate(${x+w/2} ${y+h/2}) rotate(${angle}) scale(${m.flipH ? -1 : 1} ${m.flipV ? -1 : 1})`;
    return `<g data-mark="${esc(m.id)}"><title>${esc(m.name)}</title><image href="${m.src}" x="${-iw/2}" y="${-ih/2}" width="${iw}" height="${ih}" transform="${transform}"/>` +
      (selected ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="none" stroke="#bd8437" stroke-dasharray="3 3"/>` : "") + "</g>";
  }
  if (m.kind === "text") {
    const [ox, oy] = textOrigin(m);
    const spans = m.text
      .split("\n")
      .map(
        (line, i) =>
          '<tspan x="0" y="' +
          m.size * (1 + i * 1.25) +
          '">' +
          esc(line) +
          "</tspan>",
      )
      .join("");
    const url = linkAddress(m.url);
    const text = (
      '<g data-mark="' +
      esc(m.id) +
      '" class="text-mark">' + (url ? '<title>' + esc(url) + '</title>' : '') + '<rect x="' +
      x +
      '" y="' +
      y +
      '" width="' +
      w +
      '" height="' +
      h +
      '" fill="transparent" stroke="' +
      (selected ? "#bd8437" : "none") +
      '" stroke-dasharray="3 3"/><text transform="translate(' +
      ox +
      " " +
      oy +
      ") rotate(" +
      (m.angle ?? 0) +
      ')" fill="' +
      esc(m.color) +
      '" font-family="' +
      esc(m.font) +
      '" font-size="' +
      m.size +
      '"' + (url ? ' text-decoration="underline"' : '') + ' xml:space="preserve">' +
      spans +
      "</text></g>"
    );
    return url && forExport ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${text}</a>` : text;
  }
  const shape = ["ellipse", "circle"].includes(m.kind)
    ? '<ellipse cx="' +
      (x + w / 2) +
      '" cy="' +
      (y + h / 2) +
      '" rx="' +
      w / 2 +
      '" ry="' +
      h / 2 +
      '"'
    : '<polyline points="' +
      outline(m)
        .map((pt) => pt.join(","))
        .join(" ") +
      '"';
  const { color = markDefaults.color, width = markDefaults.width } = m.style ?? {};
  return (
    '<g class="annotation' +
    (selected ? " selected" : "") +
    '" ' +
    (preview ? 'pointer-events="none"' : 'data-mark="' + esc(m.id) + '"') +
    "><title>" +
    annotationTypes.get(m.kind) +
    "标记</title>" +
    (selected ? shape + ` stroke="var(--canvas-selectedWire)" stroke-width="${width + 3}"/>` : "") +
    shape +
    ` class="mark-ink" stroke="${color}" stroke-width="${width}"/>` +
    (preview ? "" : shape + ` class="mark-hit" stroke-width="${Math.max(10, width + 2)}"/>`) +
    "</g>"
  );
}
