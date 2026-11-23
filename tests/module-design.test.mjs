import test from "node:test";
import assert from "node:assert/strict";
import { adderExample, validate, netlist, pin } from "../web/model.mjs";
import { verilogInterface } from "../web/module-design.mjs";

test("legacy sheets acquire one movable port per interface without new instances or electrical endpoints", () => {
  const p = adderExample(),
    d = p.defs[0],
    g = d.body;
  const links = structuredClone(g.links),
    nodes = structuredClone(g.nodes);
  validate(p);
  assert.equal(
    new Set(g.interfacePorts.map((v) => v.port)).size,
    d.pins.length,
  );
  assert.deepEqual(g.links, links);
  assert.deepEqual(g.nodes, nodes);
  const moved = g.interfacePorts[0];
  Object.assign(moved, { x: 80, y: 144, rotation: 90, labelPosition: [5, -8] });
  d.pins[0].name = "data";
  d.pins.push(pin("enable", "in", 1, "extra"));
  validate(p);
  assert.deepEqual(g.interfacePorts[0], moved);
  assert.ok(g.interfacePorts.some((v) => v.port === "extra"));
  d.pins.pop();
  const copy = validate(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(copy.defs[0].body.interfacePorts[0], moved);
  assert.ok(!copy.defs[0].body.interfacePorts.some((v) => v.port === "extra"));
  assert.deepEqual(copy.defs[0].body.links, links);
});

test("only the active implementation is exported and switching back preserves both drafts", () => {
  const p = adderExample(),
    d = p.defs[0];
  const diagram = netlist(p).definitions[0].implementation;
  d.designMode = "hdl";
  d.hdlBody = "  assign Y = A + B + Cin;";
  const restored = validate(JSON.parse(JSON.stringify(p)));
  const hdl = netlist(restored).definitions[0];
  assert.equal(hdl.designMode, "hdl");
  assert.equal(hdl.implementation.language, "verilog");
  assert.match(hdl.implementation.source, /input \[31:0\] A;/);
  assert.match(
    hdl.implementation.source,
    /assign Y = A \+ B \+ Cin;\nendmodule/,
  );
  assert.ok(!("nets" in hdl.implementation));
  restored.defs[0].designMode = "diagram";
  assert.deepEqual(netlist(restored).definitions[0].implementation, diagram);
  assert.equal(restored.defs[0].hdlBody, d.hdlBody);
});

test("Verilog declarations cover inout, unknown widths, keywords and project-specific names", () => {
  const d = {
    name: "4 bit",
    pins: [
      pin("input", "in", 1),
      pin("data-b", "out", null),
      pin("引", "io", 8),
      pin("_u5f15_", "in", 1),
    ],
  };
  const { header, ports } = verilogInterface(d);
  assert.match(header, /input \\input ;/);
  assert.match(header, /output \\data-b ; \/\/ 位宽待定/);
  assert.match(header, /inout \[7:0\] _u5f15_;/);
  assert.equal(new Set(ports.map((p) => p.identifier)).size, 4);
});
