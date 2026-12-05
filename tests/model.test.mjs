import test from "node:test";
import assert from "node:assert/strict";
import {
  blank,
  preset,
  adderExample,
  validate,
  netlist,
  endpoint,
  wire,
  boundary,
  node,
  preparePastedInstances,
  graph,
  parsePins,
} from "../web/model.mjs";

test("pasted names continue numbered suffixes and reserve free names across sheets", () => {
  const d = { id: "port" };
  function labels(existing, incoming) {
    const copied = { defs: [d], nodes: incoming.map(label => ({ label, def: d.id })) };
    preparePastedInstances({ defs: [] }, { nodes: existing.map(label => ({ label })) }, copied);
    return copied.nodes.map(n => n.label);
  }
  assert.deepEqual(labels(["IN_1"], ["IN_1"]), ["IN_2"]);
  assert.deepEqual(labels(["IN_1", "IN_2", "IN_4"], ["IN_1", "IN_2"]), ["IN_3", "IN_5"]);
  assert.deepEqual(labels(["IN_1"], ["IN_1", "IN_2"]), ["IN_3", "IN_2"]);
  assert.deepEqual(labels(["DATA_IN_009", "CPU32"], ["DATA_IN_009", "CPU32", "OUT_7"]),
    ["DATA_IN_010", "CPU32_2", "OUT_7"]);
});

test("each pasted instance owns its interfaces, symbol, HDL and nested definitions", () => {
  const p = adderExample();
  const source = p.root.nodes.find(n => p.defs.find(d => d.id === n.def)?.body?.nodes.length);
  const copied = structuredClone({ defs: p.defs, nodes: [source, source] });
  // Matching a multi-selection of two distinct instances of the same definition.
  copied.nodes[1] = structuredClone(source);
  preparePastedInstances(p, p.root, copied);
  const [original, first, second] = [source, ...copied.nodes].map(n => p.defs.find(d => d.id === n.def));
  assert.equal(new Set([original.id, first.id, second.id]).size, 3);
  const children = [original, first, second].map(d => p.defs.find(c => c.id === d.body.nodes[0].def));
  assert.equal(new Set(children.map(d => d.id)).size, 3);
  assert.equal(first.body.nodes[0].def, first.body.nodes[1].def);
  assert.deepEqual(first.body.links, original.body.links);
  children[1].pins[0].name = "private_pin";
  first.hdlBody = "/* private */";
  first.symbol = { width: 100 };
  for (const other of [children[0], children[2]]) assert.notEqual(other.pins[0].name, "private_pin");
  for (const other of [original, second]) {
    assert.notEqual(other.hdlBody, first.hdlBody);
    assert.notDeepEqual(other.symbol, first.symbol);
  }
});

test("eight shared instances preserve all bus slices and each carry connection", () => {
  const project = JSON.parse(JSON.stringify(adderExample()));
  const [wide, small] = project.defs;
  const { instances, nets, unresolved } =
    netlist(project).definitions[0].implementation;
  assert.equal(instances.length, 8);
  assert.equal(nets.length, 105);
  assert.equal(unresolved.length, 0);
  function connected(a, b) {
    return nets.some((net) =>
      [a, b].every(([n, s, i]) =>
        net.endpoints.some((e) => e.node === n && e.port === s && e.bit === i),
      ),
    );
  }
  for (let i = 0; i < 8; i++) {
    const u = instances[i];
    assert.equal(u.definition, small.id);
    for (const port of ["A", "B", "Y"])
      for (let b = 0; b < 4; b++)
        assert.ok(connected([boundary, port, i * 4 + b], [u.id, port, b]));
    assert.ok(
      connected(i ? [instances[i - 1].id, "Cout", 0] : [boundary, "Cin", 0], [
        u.id,
        "Cin",
        0,
      ]),
    );
  }
  assert.ok(connected([instances[7].id, "Cout", 0], [boundary, "Cout", 0]));
  assert.equal(wide.body.nodes.length, 8);
});

test("fanout joins one network even after port rename and layout changes", () => {
  const p = preset();
  const g = p.root,
    [src, , buf, dsp] = g.nodes;
  g.links.push(wire(endpoint(src.id, "data"), endpoint(dsp.id, "din")));
  p.defs[0].pins[0].name = "samples";
  buf.x += 40;
  const { nets } = netlist(p).top;
  for (let bit = 0; bit < 16; bit++) {
    const match = nets.filter((n) =>
      n.endpoints.some((e) => e.node === src.id && e.bit === bit),
    );
    assert.equal(match.length, 1);
    assert.ok(
      match[0].endpoints.some(
        (e) => e.node === buf.id && e.port === "din" && e.bit === bit,
      ),
    );
    assert.ok(
      match[0].endpoints.some(
        (e) => e.node === dsp.id && e.port === "din" && e.bit === bit,
      ),
    );
  }
});

test("partial constraints are preserved explicitly in a preliminary netlist", () => {
  const p = preset();
  p.defs[0].pins[0].width = null;
  assert.equal(netlist(p).top.unresolved[0].reason, "unspecified_width");
  p.defs[0].pins[0].width = 8;
  assert.equal(netlist(p).top.unresolved[0].reason, "width_mismatch");
});

test("dangling endpoints, invalid slices, and recursive definitions are rejected", () => {
  const p = adderExample(),
    wide = p.defs[0],
    edge = wide.body.links[0];
  edge.a.range = [32, 0];
  assert.throws(() => validate(p));
  edge.a.range = [3, 0];
  edge.b.port = "missing";
  assert.throws(() => validate(p));
  edge.b.port = "A";
  p.defs[1].body = graph();
  p.defs[1].body.nodes.push(node(wide, "rec", 0, 0));
  assert.throws(() => validate(p), /循环/);
});

test("batch interfaces accept unknown and explicit single-bit widths", () => {
  assert.deepEqual(
    parsePins("in data[15:0]\nout ready[0:0]\nio pad").map((s) => s.width),
    [16, 1, null],
  );
  assert.throws(() => parsePins("in data[3:2]"));
});

test("legacy I/O directions migrate once while keeping endpoint IDs and existing wiring", () => {
  const p = preset(),
    first = p.defs.find((d) => d.kind === "input"),
    last = p.defs.find((d) => d.kind === "output");
  delete first.portPerspective;
  delete last.portPerspective;
  first.pins[0].dir = "out";
  last.pins[0].dir = "in";
  const wires = structuredClone(p.root.links);
  validate(p);
  validate(p);
  assert.equal(first.pins[0].dir, "in");
  assert.equal(last.pins[0].dir, "out");
  assert.deepEqual(p.root.links, wires);
});

test("bus pack and split map all 32 bits to the declared four-bit lanes", async () => {
  const { architectureTemplates, fromTemplate } = await import(
    "../web/model.mjs"
  );
  for (const spec of architectureTemplates.slice(0, 2)) {
    const p = blank(),
      d = fromTemplate(spec);
    p.defs.push(d);
    const nets = netlist(p).definitions[0].implementation.nets;
    const bus = d.pins.find((pin) => pin.width === 32),
      lanes = d.pins.filter((pin) => pin.width === 4);
    assert.equal(nets.length, 32);
    for (const [i, lane] of lanes.entries())
      for (let bit = 0; bit < 4; bit++) {
        assert.ok(
          nets.some(
            (net) =>
              net.endpoints.some((e) => e.port === lane.id && e.bit === bit) &&
              net.endpoints.some(
                (e) => e.port === bus.id && e.bit === 4 * i + bit,
              ),
          ),
        );
      }
  }
});
