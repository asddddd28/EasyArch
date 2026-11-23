import test from "node:test";
import assert from "node:assert/strict";
import {
  blank,
  definition,
  pin,
  node,
  wire,
  endpoint,
  graph,
  validate,
} from "../web/model.mjs";
import {
  librarySnapshot,
  importDefinition,
  reconcile,
} from "../web/user-library.mjs";
import { selectionBox, selectsBounds, selectsRoute } from "../web/marquee.mjs";

test("window selection contains whole objects and crossing selection tests real wire segments", () => {
  const a = { x: 0, y: 0 },
    b = { x: 10, y: 10 };
  const window = selectionBox(a, b),
    crossing = selectionBox(b, a);
  assert.ok(selectsBounds(window, 0, 1, 10, 9));
  assert.equal(selectsBounds(window, 5, 5, 12, 3), false);
  assert.ok(selectsBounds(crossing, 5, 5, 12, 3));
  assert.ok(
    selectsRoute(crossing, [
      [-2, -2],
      [12, 12],
    ]),
  );
  assert.equal(
    selectsRoute(window, [
      [-2, -2],
      [12, 12],
    ]),
    false,
  );
  assert.equal(
    selectsRoute(crossing, [
      [-2, 4],
      [-2, 12],
      [5, 12],
    ]),
    false,
  );
  assert.ok(
    selectsRoute(window, [
      [0, 5],
      [5, 5],
      [5, 10],
    ]),
  );
});

test("library imports nested definitions once and reconciles every reference by stable ID", () => {
  const leaf = definition("Leaf", [pin("A", "in")]);
  const parent = definition("Parent");
  parent.body = graph();
  parent.body.nodes.push(node(leaf, "inside", 0, 0));
  const lib = librarySnapshot(
    [parent.id],
    [leaf, parent, definition("Unused")],
  );
  const project = blank();
  importDefinition(project, lib, parent.id);
  importDefinition(project, lib, parent.id);
  project.root.nodes.push(node(leaf, "top", 0, 0));
  assert.equal(project.defs.length, 2);
  const master = lib.defs.find((d) => d.id === leaf.id);
  master.pins[0].name = "Data";
  assert.equal(project.defs.find((d) => d.id === leaf.id).pins[0].name, "A");
  assert.ok(reconcile(project, lib));
  assert.equal(project.defs.find((d) => d.id === leaf.id).pins[0].name, "Data");
  validate(project);
});

test("a saved drawing keeps wired ports when a separately edited library deletes one", () => {
  const leaf = definition("Block", [pin("A", "io", 1)]);
  const project = blank();
  project.defs = [leaf];
  const a = node(leaf, "a", 0, 0),
    b = node(leaf, "b", 200, 0);
  project.root.nodes.push(a, b);
  project.root.links.push(
    wire(endpoint(a.id, leaf.pins[0].id), endpoint(b.id, leaf.pins[0].id)),
  );
  const lib = librarySnapshot([leaf.id], [leaf]);
  lib.defs[0].pins = [];
  assert.equal(reconcile(project, lib), false);
  assert.notEqual(a.def, lib.roots[0]);
  assert.equal(a.def, b.def);
  assert.equal(project.root.links.length, 1);
  validate(project);
});
