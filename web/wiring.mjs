import { compact } from "./geometry.mjs";
import { endpoint, wire, junctionNode, wireSpans, uid } from "./model.mjs";

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function project(p, a, b) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    length = dx * dx + dy * dy;
  const t = length
    ? Math.max(
        0,
        Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length),
      )
    : 0;
  return [a[0] + dx * t, a[1] + dy * t];
}
function intersect(a, b, c, d) {
  const vx = b[0] - a[0],
    vy = b[1] - a[1],
    wx = d[0] - c[0],
    wy = d[1] - c[1],
    det = vx * wy - vy * wx;
  if (Math.abs(det) < 1e-9) return null;
  const x = c[0] - a[0],
    y = c[1] - a[1],
    t = (x * wy - y * wx) / det,
    u = (x * vy - y * vx) / det;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1
    ? [a[0] + vx * t, a[1] + vy * t]
    : null;
}
// Prefer an actual terminal, then an explicit intersection, then a projection onto one wire.
export function wireTarget(p, tolerance, terminals, routes) {
  let best = null,
    distance = Infinity;
  for (const target of terminals) {
    const d = dist(target.pt, p);
    if (d <= tolerance && d < distance) {
      best = target;
      distance = d;
    }
  }
  if (best) return best;
  const near = [];
  for (const [id, pts] of routes)
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1],
        b = pts[i];
      if (
        p[0] < Math.min(a[0], b[0]) - tolerance ||
        p[0] > Math.max(a[0], b[0]) + tolerance ||
        p[1] < Math.min(a[1], b[1]) - tolerance ||
        p[1] > Math.max(a[1], b[1]) + tolerance
      )
        continue;
      const pt = project(p, a, b),
        d = dist(pt, p);
      if (d <= tolerance) near.push({ id, a, b, pt, d });
    }
  for (let i = 0; i < near.length; i++)
    for (let j = 0; j < i; j++) {
      if (near[i].id === near[j].id) continue;
      const pt = intersect(near[i].a, near[i].b, near[j].a, near[j].b);
      if (pt && dist(p, pt) <= tolerance && dist(p, pt) < distance) {
        best = { pt };
        distance = dist(p, pt);
      }
    }
  if (best) return best;
  near.sort((a, b) => a.d - b.d);
  return near.length ? { pt: near[0].pt } : null;
}

const samePort = (a, b) => a.node === b.node && a.port === b.port;
const touches = (p, q) => dist(p, q) < 1e-6;
function segmentAt(pt, pts) {
  return pts.findIndex(
    (b, i) => i > 0 && touches(project(pt, pts[i - 1], b), pt),
  );
}
function splitWire(g, w, pts, i, pt, end) {
  const next = wire({ ...end }, w.b);
  if (w.style) {
    next.style = { ...w.style };
    delete next.style.startArrow;
    delete w.style.endArrow;
  }
  next.route = compact([pt, ...pts.slice(i)]);
  w.route = compact([...pts.slice(0, i), pt]);
  w.b = { ...end };
  g.links.push(next);
  return next;
}
// Split every wire touched at this exact point. Its two halves retain their original terminal slices.
export function attachTarget(g, target, routeOf, widthOf) {
  const pt = target.pt;
  let end = target.end ? { ...target.end } : null;
  const hits = [],
    ends = new Map();
  for (const w of g.links) {
    const pts = routeOf(w);
    if (!pts.length) continue;
    let atEnd = false;
    for (const [p, e] of [
      [pts[0], w.a],
      [pts.at(-1), w.b],
    ])
      if (dist(p, pt) < 1e-6) {
        ends.set(JSON.stringify([e.node, e.port, e.range]), e);
        end ??= { ...e };
        atEnd = true;
      }
    if (atEnd) continue;
    const i = segmentAt(pt, pts);
    if (i > 0) hits.push({ w, pts, i });
  }
  if (!end) {
    const id = uid();
    const width =
      hits
        .map(({ w }) => widthOf(w.a) ?? widthOf(w.b))
        .find((v) => v != null) ?? null;
    (g.junctions ??= []).push({ id, x: pt[0], y: pt[1], width });
    end = endpoint(junctionNode, id);
  }
  for (const other of ends.values()) {
    if (other.node === end.node && other.port === end.port) continue;
    const equal = (a, b) =>
      a.node === b.node &&
      a.port === b.port &&
      String(a.range) === String(b.range);
    if (
      g.links.some(
        (w) =>
          (equal(w.a, end) && equal(w.b, other)) ||
          (equal(w.b, end) && equal(w.a, other)),
      )
    )
      continue;
    const contact = wire({ ...end }, { ...other });
    contact.route = [pt, pt];
    g.links.push(contact);
  }
  for (const { w, pts, i } of hits) splitWire(g, w, pts, i, pt, end);
  return end;
}
// Commit geometric contacts only for this edit. A tap on a wire owns a stationary
// junction, so deleting the component later leaves the original wire continuous.
export function connectOverlaps(
  g,
  terminals,
  movedNodes,
  movedLinks,
  routeOf,
  widthOf,
  nodeKey = (e) => e.node,
) {
  const groups = new Map(),
    changed = new Set(movedLinks);
  for (const { pt, end } of terminals) {
    const key = pt.map((v) => Math.round(v * 1e6)).join(",");
    if (!groups.has(key)) groups.set(key, { pt, pins: [] });
    groups.get(key).pins.push(end);
  }
  const routes = new Map(g.links.map((w) => [w, routeOf(w)]));
  for (const { pt, pins } of groups.values()) {
    const moving = pins.some((e) => movedNodes.has(nodeKey(e)));
    let affected = moving;
    const hits = [];
    for (const [w, pts] of routes) {
      if (!pts.length || (!moving && !changed.has(w.id))) continue;
      if (touches(pt, pts[0]) || touches(pt, pts.at(-1))) {
        affected = true;
        continue;
      }
      const i = segmentAt(pt, pts);
      if (i > 0) {
        hits.push({ w, pts, i });
        affected = true;
      }
    }
    if (!affected) continue;
    const joints = (g.junctions ?? [])
      .filter((j) => touches(pt, [j.x, j.y]))
      .map((j) => endpoint(junctionNode, j.id));
    if (hits.length) {
      if (!joints.length) {
        const id = uid();
        const width =
          hits
            .map(({ w }) => widthOf(w.a) ?? widthOf(w.b))
            .find((v) => v != null) ?? null;
        (g.junctions ??= []).push({ id, x: pt[0], y: pt[1], width });
        joints.push(endpoint(junctionNode, id));
      }
      for (const { w, pts, i } of hits) {
        const next = splitWire(g, w, pts, i, pt, joints[0]);
        routes.set(w, w.route);
        routes.set(next, next.route);
        if (changed.has(w.id)) changed.add(next.id);
      }
    }
    if (!joints.length && !pins.some((e) => nodeKey(e) !== nodeKey(pins[0])))
      continue;
    const contacts = [...joints, ...pins];
    // Connect disconnected groups once, respecting any existing sliced contacts.
    const components = contacts.map((e) => [e]);
    function component(end) {
      return components.find((group) => group.some((e) => samePort(e, end)));
    }
    function merge(left, right) {
      left.push(...right);
      components.splice(components.indexOf(right), 1);
    }
    for (const w of g.links) {
      const l = component(w.a),
        r = component(w.b);
      if (l && r && l !== r) merge(l, r);
    }
    const base = contacts[0],
      linked = component(base);
    for (const group of components) {
      if (group === linked) continue;
      const w = wire({ ...base }, { ...group[0] });
      w.route = [pt, pt];
      g.links.push(w);
    }
  }
}
// Splice complete chains in one pass. A former junction can still be a bend.
export function mergeWireJunctions(g, routeOf, pinWidth) {
  const removed = new Map();
  if (!g.junctions?.length) return removed;
  const ends = new Map();
  for (const wire of g.links) {
    for (const side of ["a", "b"]) {
      const end = wire[side];
      if (end.node !== junctionNode) continue;
      if (!ends.has(end.port)) ends.set(end.port, []);
      ends.get(end.port).push({ wire, side });
    }
  }
  const pairs = new Map(
    [...ends].filter(
      ([, pair]) => pair.length === 2 && pair[0].wire !== pair[1].wire,
    ),
  );
  if (!pairs.size) return removed;
  const { widths, span } = wireSpans(g, pinWidth);
  const other = (side) => (side === "a" ? "b" : "a");
  for (const [id, pair] of pairs) {
    const [a, b] = pair.map(({ wire, side }) => span(wire[side]));
    // Distinct slices of a bus junction need not share any signal bits.
    // A width mismatch is also a real constraint; bypassing it can short nets.
    if (
      a?.[0] !== b?.[0] ||
      a?.[1] !== b?.[1] ||
      pair.some(({ wire, side }) => {
        const outer = span(wire[other(side)]);
        return a && outer && a[0] - a[1] !== outer[0] - outer[1];
      })
    )
      pairs.delete(id);
  }
  const consumed = new Set(),
    spliced = new Set();
  function extend(wire, side) {
    const chain = [];
    let end = wire[side];
    while (end.node === junctionNode && pairs.has(end.port)) {
      const pair = pairs.get(end.port);
      const next = pair[0].wire === wire ? pair[1] : pair[0];
      if (consumed.has(next.wire)) break; // A closed loop retains one anchor.
      consumed.add(next.wire);
      spliced.add(end.port);
      chain.push(next);
      wire = next.wire;
      end = wire[other(next.side)];
    }
    return chain;
  }
  for (const wire of g.links) {
    if (consumed.has(wire)) continue;
    consumed.add(wire);
    const right = extend(wire, "b"),
      left = extend(wire, "a");
    if (!left.length && !right.length) continue;
    const chain = [
      ...left.reverse().map(({ wire, side }) => ({ wire, side: other(side) })),
      { wire, side: "a" },
      ...right,
    ];
    const points = compact(
      chain.flatMap(({ wire: segment, side }) => {
        if (segment !== wire) removed.set(segment.id, wire.id);
        const route = routeOf(segment);
        return side === "a" ? route : [...route].reverse();
      }),
    );
    const first = chain[0],
      last = chain.at(-1);
    if (chain.some((part) => part.wire.style)) {
      const arrowAt = ({ wire, side }) => wire.style?.[side === "a" ? "startArrow" : "endArrow"];
      const startArrow = arrowAt(first);
      const endArrow = arrowAt({ wire: last.wire, side: other(last.side) });
      const style = { ...(wire.style ?? chain.find((part) => part.wire.style).wire.style) };
      delete style.startArrow;
      delete style.endArrow;
      if (startArrow) style.startArrow = startArrow;
      if (endArrow) style.endArrow = endArrow;
      if (Object.keys(style).length) wire.style = style;
      else delete wire.style;
    }
    wire.a = first.wire[first.side];
    wire.b = last.wire[other(last.side)];
    wire.route = points.length === 1 ? [points[0], points[0]] : points;
  }
  if (removed.size) {
    g.links = g.links.filter((w) => !removed.has(w.id));
    g.junctions = g.junctions.filter((j) => !spliced.has(j.id));
    // Preserve a loose end's width if its only width source was removed.
    const after = wireSpans(g, pinWidth);
    for (const j of g.junctions) {
      const width = widths.get(j.id);
      if (width != null && after.widths.get(j.id) !== width) j.width = width;
    }
  }
  return removed;
}
export function componentsThroughJunctions(g, nodeKey = (e) => e.node) {
  const at = new Map();
  for (const w of g.links)
    for (const e of [w.a, w.b])
      if (e.node === junctionNode) {
        if (!at.has(e.port)) at.set(e.port, []);
        at.get(e.port).push(w);
      }
  const seen = new Set(),
    groups = [];
  for (const w of g.links) {
    if (seen.has(w.id)) continue;
    const group = { links: [], junctions: new Set(), nodes: new Set() },
      stack = [w];
    while (stack.length) {
      const link = stack.pop();
      if (seen.has(link.id)) continue;
      seen.add(link.id);
      group.links.push(link);
      for (const e of [link.a, link.b]) {
        if (e.node !== junctionNode) group.nodes.add(nodeKey(e));
        else if (!group.junctions.has(e.port)) {
          group.junctions.add(e.port);
          stack.push(...at.get(e.port));
        }
      }
    }
    groups.push(group);
  }
  return groups;
}
