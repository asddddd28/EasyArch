import test from "node:test";
import assert from "node:assert/strict";
import {
  templates,
  definition,
  pin,
  symbolExample,
  validate,
  netlist,
} from "../web/model.mjs";
import {
  defaultSymbol,
  symbolFor,
  validSymbol,
  symbolDrawing,
  pinDrawing,
  symbolDisplayHeight,
  instanceSymbol,
  labelPosition,
} from "../web/symbols.mjs";

test("mirrored instances retain pin IDs and reflect custom labels without changing a shared definition", () => {
  const d = definition("custom", [pin("bus", "in", 8, "p")]);
  d.symbol = defaultSymbol(d);
  const anchor = d.symbol.pins[0];
  Object.assign(anchor, { x: 32, y: 0, tx: 32, ty: 16, side: "top", labelDx: 4 });
  const before = structuredClone(d);
  const [lx, ly] = labelPosition(anchor);
  for (const flipH of [false, true]) for (const flipV of [false, true]) {
    const s = instanceSymbol(d, { flipH, flipV });
    const p = s.pins[0];
    assert.equal(p.port, "p");
    assert.equal(p.side, flipV ? "bottom" : "top");
    assert.deepEqual([p.x, p.y], [flipH ? s.width - 32 : 32, flipV ? s.height : 0]);
    assert.deepEqual(labelPosition(p), [flipH ? s.width - lx : lx, flipV ? s.height - ly : ly, flipH ? "end" : "start"]);
  }
  assert.deepEqual(d, before);
});

test("IN and OUT captions stay upright at every placement rotation and mirror combination", () => {
  for (const kind of ["input", "output"]) {
    const def = definition(kind, [pin("bus", kind === "input" ? "in" : "out", 8)], kind);
    def.symbol = defaultSymbol(def);
    const before = structuredClone(def);
    for (const rotation of [0, 90, 180, 270])
      for (const flipH of [false, true]) for (const flipV of [false, true]) {
        const s = instanceSymbol(def, { rotation, flipH, flipV });
        const caption = s.parts.find((part) => part.text === (kind === "input" ? "IN" : "OUT"));
        assert.equal((rotation + (caption.angle ?? 0)) % 360, 0);
      }
    assert.deepEqual(def, before);
  }
});

test("symbol pins use the sheet caption, full tooltip and saved label offsets", () => {
  const a = { side: "top", x: 48, y: 0, tx: 48, ty: 12, labelDx: 2, labelDy: 15 };
  const s = { showNames: true, pins: [a] };
  const bus = pin("dsu_wr_out", "out", 2304);
  assert.match(pinDrawing(a, bus, s), /x="55" y="19"[^>]*>dsu_wr_out\[2304\]<\/text>/);
  const hidden = { ...bus, showName: false };
  assert.doesNotMatch(pinDrawing(a, hidden, s), /<text/);
  assert.match(pinDrawing(a, hidden, s, true), /dsu_wr_out\[2304\]<\/text>/);
  const long = pin("abcdefghijklmnopqr", "in", 8);
  assert.match(pinDrawing(a, long, s), /<title>abcdefghijklmnopqr\[8\]<\/title>/);
  assert.match(pinDrawing(a, long, s), /abcdefghijklmnop…<\/text>/);
  assert.equal(symbolDisplayHeight({ pins: Array(7).fill({ side: "left" }) }), 168);
  assert.equal(symbolDisplayHeight({ ...s, height: 224 }), 224);
});

test("every standard symbol has editable geometry and an anchor for each terminal", () => {
  for (const [kind, name, , pins] of templates) {
    const d = definition(
      name,
      pins.map((s) => pin(...s)),
      kind,
    );
    const s = symbolFor(d);
    assert.ok(validSymbol(s), kind);
    assert.deepEqual(
      s.pins.map((a) => a.port).sort(),
      d.pins.map((a) => a.id).sort(),
    );
  }
  const p = symbolExample(true);
  const alu = p.defs.find((d) => d.kind === "alu");
  const pins = defaultSymbol(alu).pins;
  assert.equal(pins.find((a) => a.port === "op").side, "top");
  assert.equal(pins.find((a) => a.port === "flags").side, "bottom");
  assert.equal(netlist(p).top.unresolved.length, 0);
});
test("editing shared artwork and pin placement preserves connectivity through save and reload", () => {
  const p = symbolExample(),
    d = p.defs.find((d) => d.kind === "xor");
  const before = netlist(p);
  d.symbol = defaultSymbol(d);
  d.symbol.parts[0].commands[0][1] += 8;
  const a = d.symbol.pins.find((a) => a.port === "A");
  Object.assign(a, { x: 72, y: 0, side: "top" });
  d.symbol.parts.push({ text: "<&", x: 70, y: 45 });
  const loaded = validate(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(netlist(loaded), before);
  const xor = loaded.defs.find((x) => x.id === d.id);
  assert.ok(symbolDrawing(symbolFor(xor)).includes("&lt;&amp;"));
  xor.pins.reverse();
  xor.pins.find((s) => s.id === "A").name = "operand";
  assert.deepEqual(
    symbolFor(xor).pins.find((s) => s.port === "A"),
    a,
  );
  xor.pins.push(pin("enable", "in", 1));
  assert.equal(symbolFor(xor).pins.length, 4);
});
test("invalid symbol geometry or unknown instructions are rejected on load", () => {
  const p = symbolExample();
  const d = p.defs[0];
  d.symbol = defaultSymbol(d);
  d.symbol.parts = [
    {
      commands: [
        ["M", 0, 0],
        ["script", 1, 2],
      ],
    },
  ];
  assert.throws(() => validate(p), /符号/);
});

test("dense block ports stay horizontal, evenly spaced, and aligned on current and legacy grids", () => {
  for (const step of [undefined, 2, 4, 8, 16, 32]) {
    for (const count of [8, 32, 128]) {
      const d = definition(
        "Collector",
        Array.from({ length: count }, (_, i) => pin("in" + i, "in", 4)).concat(
          pin("out", "out", 32),
        ),
      );
      d.presetGrid = step;
      const spec = symbolFor(d),
        left = spec.pins.filter((a) => a.side === "left");
      assert.ok(validSymbol(spec));
      for (const [i, a] of left.entries()) {
        assert.equal(a.y, a.ty);
        assert.equal(a.y % (step ?? 8), 0);
        if (i) assert.ok(a.y - left[i - 1].y >= 16);
      }
    }
  }
});

test("adding ports to a saved custom symbol allocates free rows and preserves user artwork", () => {
  const d = definition("Custom", [pin("A", "in"), pin("B", "in")]);
  d.symbol = defaultSymbol(d);
  d.symbol.parts.push({ text: "custom", x: 70, y: 50 });
  d.pins.push(...Array.from({ length: 12 }, (_, i) => pin("bus" + i, "in")));
  const spec = symbolFor(d);
  assert.ok(validSymbol(spec));
  assert.ok(spec.parts.some((p) => p.text === "custom"));
  const rows = spec.pins.map((a) => a.y).sort((a, b) => a - b);
  assert.ok(rows.slice(1).every((y, i) => y - rows[i] >= 16));
});

test("hiding pin and instance names survives save and leaves exported interfaces unchanged", () => {
  const p = symbolExample(),
    n = p.root.nodes[0],
    d = p.defs.find((d) => d.id === n.def);
  const expected = netlist(p);
  d.pins[0].showName = false;
  n.showName = false;
  const saved = validate(JSON.parse(JSON.stringify(p)));
  assert.equal(saved.root.nodes[0].showName, false);
  assert.equal(saved.defs.find((x) => x.id === d.id).pins[0].showName, false);
  assert.deepEqual(netlist(saved), expected);
});

test("IN drives from the arrow tip and OUT receives on its flat edge", () => {
  for (const step of [undefined, 2, 4, 8, 16, 32]) {
    for (const [kind, dir, side] of [
      ["input", "in", "right"],
      ["output", "out", "left"],
    ]) {
      const d = definition(kind, [pin("bus", dir, 32)], kind);
      d.presetGrid = step;
      const spec = defaultSymbol(d),
        w = spec.width ?? 160,
        h = spec.height ?? 100;
      const outline = spec.parts[0].commands.filter((c) => c.length === 3);
      const max = Math.max(...outline.map((c) => c[1]));
      assert.deepEqual(
        outline.filter((c) => c[1] === max).map((c) => c[2]),
        [h / 2],
      );
      const a = spec.pins[0];
      assert.equal(a.side, side);
      assert.equal(
        a.tx,
        kind === "input" ? max : Math.min(...outline.map((c) => c[1])),
      );
      assert.equal(a.x, kind === "input" ? w : 0);
      assert.equal(a.y, a.ty);
    }
  }
});
test("saved stock IN artwork upgrades once without moving pins or replacing hand-drawn outlines", () => {
  const p = symbolExample(),
    d = p.defs.find((d) => d.kind === "input");
  delete d.portOutlineVersion;
  d.symbol = defaultSymbol(d);
  const expected = structuredClone(d.symbol);
  const w = d.symbol.width / 160,
    h = d.symbol.height / 100;
  const legacy = [
    ["M", 26 * w, 50 * h],
    ["L", 50 * w, 28 * h],
    ["L", 132 * w, 28 * h],
    ["L", 132 * w, 72 * h],
    ["L", 50 * w, 72 * h],
    ["Z"],
  ];
  d.symbol.parts[0].commands = structuredClone(legacy);
  const manual = structuredClone(d);
  manual.id = "manual";
  manual.symbol.parts[0].commands[0][1] += 5;
  p.defs.push(manual);
  const oldWires = structuredClone(p.root.links);
  validate(p);
  assert.deepEqual(d.symbol, expected);
  assert.equal(d.pins[0].dir, "in");
  assert.equal(manual.symbol.parts[0].commands[0][1], legacy[0][1] + 5);
  d.symbol.parts[0].commands = legacy;
  validate(p);
  assert.deepEqual(d.symbol.parts[0].commands, legacy);
  assert.deepEqual(p.root.links, oldWires);
});
