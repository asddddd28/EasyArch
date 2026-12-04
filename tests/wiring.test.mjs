import test from "node:test";
import assert from "node:assert/strict";
import {
  wireTarget,
  attachTarget,
  connectOverlaps,
  mergeWireJunctions,
} from "../web/wiring.mjs";
import {
  blank,
  definition,
  pin,
  node,
  wire,
  endpoint,
  netlist,
  templates,
  validate,
  junctionNode,
} from "../web/model.mjs";
import { symbolFor } from "../web/symbols.mjs";
test("tapping a styled wire copies its stroke and leaves arrowheads at the original ends", () => {
  const stroke = { width: 6, color: "#551122", pattern: "dashDot" };
  const w = wire(endpoint("A", "p"), endpoint("B", "p"));
  w.style = { ...stroke, startArrow: "triangle", endArrow: "circle" };
  w.route = [[0, 0], [40, 0]];
  const sheet = { links: [w] };
  attachTarget(sheet, { pt: [20, 0] }, (line) => line.route, () => 1);
  assert.deepEqual(sheet.links.map((line) => line.style), [
    { ...stroke, startArrow: "triangle" }, { ...stroke, endArrow: "circle" },
  ]);
});
test("all newly placed preset terminals lie on the placement grid and remain distinct", () => {
  for (const step of [2, 4, 8, 16, 32])
    for (const [kind, name, , pins] of templates) {
      const d = definition(
        name,
        pins.map((p) => pin(...p)),
        kind,
      );
      d.presetGrid = step;
      const s = symbolFor(d);
      assert.ok(
        s.pins.every((a) => a.x % step === 0 && a.y % step === 0),
        kind,
      );
      assert.equal(
        new Set(s.pins.map((a) => [a.x, a.y].join())).size,
        s.pins.length,
        kind,
      );
    }
});
test("an intentional cross junction joins four sliced bit buses; a pass-through stays separate", () => {
  const p = blank(),
    g = p.root,
    d = definition("port", [pin("X", "io", 8, "X")]);
  p.defs.push(d);
  const points = Array.from({ length: 5 }, (_, i) => {
    const n = node(d, "U" + i, 0, 0);
    g.nodes.push(n);
    return endpoint(n.id, "X", i === 1 ? [7, 4] : [3, 0]);
  });
  const first = wire(points[0], points[1]),
    second = wire(points[2], points[3]);
  first.route = [
    [0, 24],
    [80, 24],
  ];
  second.route = [
    [40, 0],
    [40, 80],
  ];
  g.links.push(first, second);
  assert.equal(netlist(p).top.nets.length, 8);
  const target = wireTarget(
    [41, 25],
    4,
    [],
    g.links.map((w) => [w.id, w.route]),
  );
  assert.deepEqual(target.pt, [40, 24]);
  const j = attachTarget(
    g,
    target,
    (w) => w.route,
    () => 4,
  );
  g.links.push(wire(points[4], j));
  validate(p);
  assert.equal(g.links.length, 5);
  assert.equal(g.junctions.length, 1);
  assert.equal(j.node, junctionNode);
  const nets = netlist(JSON.parse(JSON.stringify(p))).top.nets;
  assert.equal(nets.length, 4);
  for (const n of nets) {
    assert.equal(n.endpoints.length, 5);
    const a = n.endpoints.find((e) => e.node === points[0].node),
      b = n.endpoints.find((e) => e.node === points[1].node);
    assert.equal(b.bit, a.bit + 4);
  }
});
test("loose junction chain inherits a width when terminated at real pins", () => {
  const p = blank(),
    g = p.root,
    d = definition("io", [pin("P", "io", 16, "P")]);
  p.defs.push(d);
  g.junctions = [
    { id: "j", x: 8, y: 8, width: null },
    { id: "k", x: 32, y: 8, width: null },
  ];
  const j = endpoint(junctionNode, "j"),
    k = endpoint(junctionNode, "k");
  const a = node(d, "a", 0, 0),
    b = node(d, "b", 100, 0);
  g.nodes.push(a, b);
  g.links.push(
    wire(j, k),
    wire(endpoint(a.id, "P"), j),
    wire(k, endpoint(b.id, "P")),
  );
  const top = netlist(p).top;
  assert.equal(top.unresolved.length, 0);
  assert.equal(top.nets.length, 16);
  assert.ok(top.nets.every((n) => n.endpoints.length === 2));
});

test("a dropped pin joins a sliced wire at a permanent junction without breaking its through-net", () => {
  const p = blank(),
    g = p.root,
    d = definition("IO", [pin("P", "io", 8, "P")]);
  p.defs.push(d);
  const terminals = [
    [0, 0],
    [100, 0],
    [48, 0],
    [48, 0],
    [60, 0.1],
  ].map(([x, y], i) => {
    const n = node(d, "N" + i, x, y);
    g.nodes.push(n);
    return { pt: [x, y], end: endpoint(n.id, "P") };
  });
  const [a, b, c, e, near] = terminals;
  const w = wire({ ...a.end, range: [7, 0] }, { ...b.end, range: [7, 0] });
  w.route = [a.pt, b.pt];
  g.links.push(w);
  const update = () =>
    connectOverlaps(
      g,
      terminals,
      new Set([c.end.node, e.end.node, near.end.node]),
      [],
      (w) => w.route,
      (end) => (end.range ? end.range[0] - end.range[1] + 1 : 8),
    );
  update();
  update();
  assert.equal(g.junctions.length, 1);
  assert.equal(g.links.length, 4);
  let nets = netlist(p).top.nets;
  assert.equal(nets.length, 8);
  assert.ok(
    nets.every(
      (n) =>
        n.endpoints.length === 4 &&
        !n.endpoints.some((end) => end.node === near.end.node),
    ),
  );
  g.links = g.links.filter(
    (w) =>
      ![c.end.node, e.end.node].includes(w.a.node) &&
      ![c.end.node, e.end.node].includes(w.b.node),
  );
  assert.ok(netlist(p).top.nets.every((n) => n.endpoints.length === 2));
});
test("coincident unconnected pins link once; only wires touched by the edit split at stationary pins", () => {
  const g = { links: [] };
  const targets = ["A", "B", "C", "D"].map((id, i) => ({
    end: endpoint(id, "P"),
    pt: [
      [10, 0],
      [10, 0],
      [20, 0],
      [20, 10],
    ][i],
  }));
  connectOverlaps(
    g,
    targets,
    new Set(["A"]),
    [],
    (w) => w.route,
    () => 1,
  );
  connectOverlaps(
    g,
    targets,
    new Set(["A"]),
    [],
    (w) => w.route,
    () => 1,
  );
  assert.equal(g.links.length, 1);
  assert.deepEqual(g.links[0].route, [
    [10, 0],
    [10, 0],
  ]);
  const lines = [0, 10].map((y, i) => {
    const w = wire(endpoint("Left" + i, "P"), endpoint("Right" + i, "P"));
    w.route = [
      [0, y],
      [100, y],
    ];
    return w;
  });
  g.links.push(...lines);
  connectOverlaps(
    g,
    targets,
    new Set(),
    [lines[0].id],
    (w) => w.route,
    () => 1,
  );
  assert.deepEqual(
    g.junctions.map((j) => j.x).sort((a, b) => a - b),
    [10, 20],
  );
  assert.equal(lines[1].b.node, "Right1");
});

test("two-arm chains retain the routed corners, outer slices and selectable wire ID for every orientation", () => {
  for (let mask = 0; mask < 8; mask++) {
    const p = blank(),
      g = p.root,
      d = definition("bus", [pin("P", "io", 16, "P")]);
    p.defs.push(d);
    const a = node(d, "a", 0, 0),
      b = node(d, "b", 96, 48);
    g.nodes.push(a, b);
    g.junctions = [
      { id: "one", x: 32, y: 16, width: 4 },
      { id: "two", x: 64, y: 48, width: 4 },
    ];
    const ends = [
      endpoint(a.id, "P", [7, 4]),
      endpoint(junctionNode, "one"),
      endpoint(junctionNode, "two"),
      endpoint(b.id, "P", [11, 8]),
    ];
    const routes = [
      [
        [0, 0],
        [32, 0],
        [32, 16],
      ],
      [
        [32, 16],
        [32, 48],
        [64, 48],
      ],
      [
        [64, 48],
        [96, 48],
      ],
    ];
    const parts = routes.map((r, i) => {
      const reverse = mask & (1 << i);
      const w = wire(ends[reverse ? i + 1 : i], ends[reverse ? i : i + 1]);
      w.style = { color: "#226688", width: 4, pattern: "dash" };
      if (i === 0) w.style[reverse ? "endArrow" : "startArrow"] = "open";
      if (i === 2) w.style[reverse ? "startArrow" : "endArrow"] = "diamond";
      w.route = reverse ? [...r].reverse() : r;
      return w;
    });
    g.links.push(parts[1], parts[2], parts[0]);
    const before = netlist(p)
      .top.nets.map((n) =>
        n.endpoints
          .map((e) => [e.node, e.bit].join())
          .sort()
          .join(),
      )
      .sort();
    const replacement = mergeWireJunctions(
      g,
      (w) => w.route,
      () => 16,
    );
    assert.equal(replacement.get(parts[2].id), parts[1].id);
    assert.equal(g.junctions.length, 0);
    assert.equal(g.links.length, 1);
    const [w] = g.links;
    assert.deepEqual(w.style, {
      color: "#226688", width: 4, pattern: "dash",
      startArrow: w.a.node === a.id ? "open" : "diamond",
      endArrow: w.a.node === a.id ? "diamond" : "open",
    });
    const expected = [
      [0, 0],
      [32, 0],
      [32, 48],
      [96, 48],
    ];
    assert.deepEqual(
      w.route,
      w.a.node === a.id ? expected : expected.reverse(),
    );
    assert.deepEqual(
      netlist(p)
        .top.nets.map((n) =>
          n.endpoints
            .map((e) => [e.node, e.bit].join())
            .sort()
            .join(),
        )
        .sort(),
      before,
    );
    assert.equal(
      mergeWireJunctions(
        g,
        (w) => w.route,
        () => 16,
      ).size,
      0,
    );
  }
});
test("bus slice boundaries and unresolved width constraints never short unrelated pins", () => {
  const g = { junctions: [{ id: "j", x: 0, y: 0, width: 8 }], links: [] };
  const ja = endpoint(junctionNode, "j", [7, 4]),
    jb = endpoint(junctionNode, "j", [3, 0]);
  g.links.push(wire(endpoint("A", "P"), ja), wire(jb, endpoint("B", "P")));
  const noRoute = () => assert.fail("incompatible connection was merged");
  assert.equal(mergeWireJunctions(g, noRoute, () => 4).size, 0);
  ja.range = jb.range = null;
  assert.equal(mergeWireJunctions(g, noRoute, () => 4).size, 0);
  assert.equal(g.junctions.length, 1);
});
test("a closed wire loop retains its shape and can be normalized again", () => {
  const g = {
    junctions: [
      { id: "j", x: 0, y: 0, width: 1 },
      { id: "k", x: 32, y: 32, width: 1 },
    ],
    links: [],
  };
  const j = endpoint(junctionNode, "j"),
    k = endpoint(junctionNode, "k");
  for (const pts of [
    [
      [0, 0],
      [32, 0],
      [32, 32],
    ],
    [
      [0, 0],
      [0, 32],
      [32, 32],
    ],
  ]) {
    const w = wire(j, k);
    w.route = pts;
    g.links.push(w);
  }
  assert.equal(
    mergeWireJunctions(
      g,
      (w) => w.route,
      () => 1,
    ).size,
    1,
  );
  assert.equal(g.links.length, 1);
  assert.equal(g.junctions.length, 1);
  assert.deepEqual(g.links[0].route, [
    [0, 0],
    [32, 0],
    [32, 32],
    [0, 32],
    [0, 0],
  ]);
  assert.deepEqual(g.links[0].a, g.links[0].b);
  assert.equal(
    mergeWireJunctions(
      g,
      (w) => w.route,
      () => 1,
    ).size,
    0,
  );
});
