import {
  preferences as grid,
  gridSteps,
  savePreferences,
} from "./preferences.mjs";
export { grid };
export const snap = (value) =>
  grid.enabled ? Math.round(value / grid.size) * grid.size : value;
export const snapPoint = ([x, y]) => [snap(x), snap(y)];
export function gridControl(host, onChange) {
  host.innerHTML =
    '<label><input type="checkbox">吸附格点</label><select aria-label="网格大小">' +
    gridSteps
      .map((n) => '<option value="' + n + '">' + n + " 单位</option>")
      .join("") +
    '</select><label><input class="orthogonal" type="checkbox">正交</label>';
  const check = host.querySelector("input"),
    size = host.querySelector("select");
  function sync() {
    check.checked = grid.enabled;
    size.value = grid.size;
    host.querySelector(".orthogonal").checked = grid.orthogonal;
    onChange();
  }
  host.onchange = (event) => {
    event.target.blur();
    try {
      savePreferences({
        orthogonal: host.querySelector(".orthogonal").checked,
        enabled: check.checked,
        size: Number(size.value),
      });
    } catch {
      sync();
      window.dispatchEvent(new Event("easyarch-preference-error"));
    }
  };
  window.addEventListener("easyarch-grid", sync);
  sync();
  return () => window.removeEventListener("easyarch-grid", sync);
}
export const same = (a, b) => a[0] === b[0] && a[1] === b[1];
export function compact(points) {
  const out = [];
  for (const pt of points) {
    if (out.length && same(pt, out.at(-1))) continue;
    const a = out.at(-2),
      b = out.at(-1);
    if (
      a &&
      (b[0] - a[0]) * (pt[1] - b[1]) === (b[1] - a[1]) * (pt[0] - b[0]) &&
      (b[0] - a[0]) * (pt[0] - b[0]) + (b[1] - a[1]) * (pt[1] - b[1]) >= 0
    )
      out.pop();
    out.push(pt);
  }
  return out;
}
export function orthoPoint(start, pt) {
  return Math.abs(pt[0] - start[0]) >= Math.abs(pt[1] - start[1])
    ? [pt[0], start[1]]
    : [start[0], pt[1]];
}
export function endpointRoute(route, start, end) {
  const pts = route.map((p) => [...p]);
  function attach(at, next, p) {
    const old = pts[at],
      near = pts[next];
    if (same(old, p)) return [p];
    if (old[1] === near[1]) return [p, [p[0], near[1]]];
    if (old[0] === near[0]) return [p, [near[0], p[1]]];
    return [p];
  }
  return compact([
    ...attach(0, 1, start),
    ...pts.slice(1, -1),
    ...attach(pts.length - 1, pts.length - 2, end).reverse(),
  ]);
}
export function slideSegment(route, i, delta) {
  const a = route[i],
    b = route[i + 1],
    vx = b[0] - a[0],
    vy = b[1] - a[1],
    len = Math.hypot(vx, vy);
  if (!len) return route;
  const nx = -vy / len,
    ny = vx / len;
  let offset = nx * delta[0] + ny * delta[1];
  if (vy === 0) offset = (snap(a[1] + delta[1]) - a[1]) / ny;
  else if (vx === 0) offset = (snap(a[0] + delta[0]) - a[0]) / nx;
  else offset = snap(offset);
  const shift = (p) => [p[0] + nx * offset, p[1] + ny * offset];
  return compact([
    ...route.slice(0, i),
    ...(i === 0 ? [a] : []),
    shift(a),
    shift(b),
    ...(i === route.length - 2 ? [b] : []),
    ...route.slice(i + 2),
  ]);
}
export function turnPoint(x, y, w, h, angle) {
  switch (angle) {
    case 90:
      return [h - y, x];
    case 180:
      return [w - x, h - y];
    case 270:
      return [y, w - x];
    default:
      return [x, y];
  }
}
export function turnTransform(w, h, angle) {
  const [x, y] = turnPoint(0, 0, w, h, angle);
  return "translate(" + x + " " + y + ") rotate(" + angle + ")";
}
export const pointsAttr = (pts) => pts.map((p) => p.join(",")).join(" ");
