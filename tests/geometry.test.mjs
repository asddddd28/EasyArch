import test from "node:test";
import assert from "node:assert/strict";
import {
  grid,
  snap,
  orthoPoint,
  slideSegment,
  endpointRoute,
  turnPoint,
} from "../web/geometry.mjs";
import { preset, netlist, validate } from "../web/model.mjs";

test("sliding a single segment preserves both pinned ends", () => {
  const route = [
    [0, 0],
    [64, 0],
  ];
  assert.deepEqual(slideSegment(route, 0, [4, 19]), [
    [0, 0],
    [0, 16],
    [64, 16],
    [64, 0],
  ]);
  assert.deepEqual(route, [
    [0, 0],
    [64, 0],
  ]);
});
test("moving an interior segment translates both corners and adjusts its neighbours", () => {
  const route = [
    [0, 0],
    [32, 0],
    [32, 48],
    [96, 48],
  ];
  assert.deepEqual(slideSegment(route, 1, [18, 6]), [
    [0, 0],
    [48, 0],
    [48, 48],
    [96, 48],
  ]);
  assert.deepEqual(endpointRoute(route, [0, 16], [96, 48]), [
    [0, 16],
    [0, 0],
    [32, 0],
    [32, 48],
    [96, 48],
  ]);
});
test("grid snapping can be disabled independently of orthogonal constraint", () => {
  grid.enabled = false;
  try {
    assert.equal(snap(3.7), 3.7);
    assert.deepEqual(orthoPoint([2, 3], [4.2, 33]), [2, 33]);
  } finally {
    grid.enabled = true;
  }
});
test("quarter turns rotate the displayed pin around the symbol bounds", () => {
  assert.deepEqual(turnPoint(0, 24, 160, 100, 90), [76, 0]);
  assert.deepEqual(turnPoint(160, 50, 160, 100, 270), [50, 0]);
});
test("saved bends and instance orientation survive JSON round-trip without changing the netlist", () => {
  const p = preset();
  p.defs[0].pins[0].width = null;
  const before = netlist(p);
  p.root.nodes[0].rotation = 90;
  p.root.links[0].route = [
    [32, 40],
    [96, 40],
    [96, 112],
  ];
  assert.deepEqual(netlist(validate(JSON.parse(JSON.stringify(p)))), before);
  p.root.links[0].route = [
    [32, 40],
    ["x", 0],
  ];
  assert.throws(() => validate(p), /折点/);
});
