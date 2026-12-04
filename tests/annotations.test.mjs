import test from "node:test";
import assert from "node:assert/strict";
import {
  layoutText,
  annotationEnd,
  annotationTypes,
  annotationMarkup,
  validAnnotation,
  webAddress,
  linkAddress,
  selectsAnnotation,
} from "../web/annotations.mjs";
import { blank, definition, graph, netlist, validate } from "../web/model.mjs";
import { selectionBox } from "../web/marquee.mjs";

test("embedded images and web links round-trip without adding nets or external drawing resources", () => {
  const p = blank();
  const text = { id: "l", kind: "text", text: "手册", size: 12, font: "Arial", color: "#1566aa",
    a: [20, 10], b: [45, 26], url: "https://example.org/?a=1&b=2" };
  const image = { id: "pic", kind: "image", name: "diagram.png", a: [0, 0], b: [60, 30],
    src: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aFoAAAAASUVORK5CYII=" };
  p.root.annotations = [text,image];
  assert.deepEqual(validate(JSON.parse(JSON.stringify(p))),p);
  assert.equal(netlist(p).top.nets.length, 0);
  assert.match(annotationMarkup(text,false,false,true), /<a href="https:\/\/example.org\/\?a=1&amp;b=2"/);
  assert.doesNotMatch(annotationMarkup(text), /<a href=/);
  assert.match(annotationMarkup({...image,angle:90}), /width="30" height="60"/);
  assert.equal(validAnnotation({...image,src:"https://example.org/a.png"}),false);
  for (const url of ["javascript:alert(1)", "https://user:pass@example.org", "//example.org"]) {
    assert.equal(webAddress(url),null);
    assert.equal(validAnnotation({...text,url}),false);
  }
});

test("local file links preserve literal path characters across save, reopen and SVG export", () => {
  const p = blank();
  for (const [path, url] of [
    [String.raw`D:\架构 文档\接口#1%.pdf`, "file:///D:/%E6%9E%B6%E6%9E%84%20%E6%96%87%E6%A1%A3/%E6%8E%A5%E5%8F%A3%231%25.pdf"],
    ["/home/me/plan #1%20.pdf", "file:///home/me/plan%20%231%2520.pdf"],
  ]) {
    assert.equal(linkAddress(path), url);
    assert.equal(linkAddress(url), url);
    const mark = { id: "doc", kind: "text", text: "接口说明", size: 12, font: "Arial", color: "#1566aa", a: [0,0], b: [60,20], url };
    p.root.annotations = [mark];
    assert.deepEqual(validate(JSON.parse(JSON.stringify(p))), p);
    assert.ok(annotationMarkup(mark,false,false,true).includes('href="' + url + '"'));
  }
  for (const value of ["file://server/share/test", "data:text/plain,foo", "file:////server/share", "file:///tmp/a%00b", "file:///tmp/%xx"]) {
    assert.equal(linkAddress(value), null);
  }
});

test("marks round-trip on top and nested sheets without changing exported connectivity", () => {
  const p = blank();
  const d = definition("Inner");
  d.body = graph();
  p.defs.push(d);
  const original = netlist(p);
  for (const g of [p.root, d.body])
    g.annotations = [...annotationTypes.keys()].map((kind) => ({
      id: kind,
      kind,
      style: { color: "#551122", width: 5 },
      a: [16, 16],
      b: annotationEnd(kind, [16, 16], [-16, -8], false),
    }));
  const loaded = validate(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(loaded, p);
  assert.deepEqual(netlist(loaded), original);
  p.root.annotations[0].b = [null, 8];
  assert.throws(() => validate(p), /图形标记/);
});

test("crossing selects outlines and ignores empty shape interiors", () => {
  const box = (a, b) =>
    selectionBox({ x: a[0], y: a[1] }, { x: b[0], y: b[1] });
  for (const kind of ["rect", "circle", "ellipse"]) {
    const m = { id: "m", kind, a: [0, 0], b: [20, 20] };
    assert.equal(selectsAnnotation(box([11, 11], [9, 9]), m), false);
    assert.equal(selectsAnnotation(box([22, 11], [19, 9]), m), true);
    assert.equal(selectsAnnotation(box([-1, -1], [21, 21]), m), true);
  }
});

test("multi-line annotation editing keeps its rotated origin and is excluded from the netlist", () => {
  const p = blank(),
    before = netlist(p);
  const m = layoutText(
    {
      id: "note",
      kind: "text",
      text: "clock\n域",
      font: "Consolas",
      size: 10,
      color: "#556677",
      angle: 90,
      a: [40, 16],
      b: [40, 16],
    },
    (line) => line.length * 6,
  );
  assert.deepEqual(m.a, [40, 16]);
  assert.deepEqual(m.b, [15, 46]);
  p.root.annotations = [m];
  validate(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(netlist(p), before);
  assert.deepEqual(layoutText({ ...m, text: "A" }, () => 8).a, m.a);
});
