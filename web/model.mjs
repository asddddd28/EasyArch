import { syncPortPlacements, hdlImplementation } from "./module-design.mjs";
import { validAnnotation } from "./annotations.mjs";
import { validLineStyle } from "./line-style.mjs";
import { validSymbol, migratePortOutline } from "./symbols.mjs";
export const uid = () => crypto.randomUUID();
export const pin = (name, dir, width = null, id = uid()) => ({
  id,
  name,
  dir,
  width,
});
export const definition = (name, pins = [], kind = "module") => ({
  id: uid(),
  name,
  pins,
  kind,
  ...(["input", "output"].includes(kind)
    ? { portPerspective: "circuit", portOutlineVersion: 2 }
    : {}),
  shape: "rect",
  presetGrid: 8,
  notes: "",
  body: null,
});
export const graph = () => ({ nodes: [], links: [] });
export const node = (def, label, x, y) => ({
  id: uid(),
  def: def.id,
  label,
  x,
  y,
});
export const endpoint = (node, port, range = null) => ({ node, port, range });
export const wire = (a, b) => ({ id: uid(), a, b });
export const blank = (name = "未命名设计") => ({
  format: "easyarc",
  version: 1,
  name,
  root: graph(),
  defs: [],
});
export const defOf = (p, id) => p.defs.find((d) => d.id === id);

// Reserve names that other members of this selection can keep on the target sheet.
export function preparePastedInstances(project, sheet, copied) {
  const used = new Set(sheet.nodes.map((n) => n.label));
  const reserved = new Set([...used, ...copied.nodes.map((n) => n.label)]);
  const definitions = new Map(copied.defs.map((d) => [d.id, d]));
  function cloneDefinition(id, copies) {
    if (copies.has(id)) return copies.get(id);
    const definition = structuredClone(definitions.get(id));
    definition.id = uid();
    copies.set(id, definition.id);
    for (const child of definition.body?.nodes ?? [])
      child.def = cloneDefinition(child.def, copies);
    project.defs.push(definition);
    return definition.id;
  }
  for (const n of copied.nodes) {
    if (used.has(n.label)) {
      const suffix = /_(\d+)$/.exec(n.label);
      const base = suffix ? n.label.slice(0, suffix.index) : n.label;
      const width = suffix?.[1].length ?? 1;
      let index = suffix ? BigInt(suffix[1]) + 1n : 2n;
      do {
        n.label = base + "_" + String(index++).padStart(width, "0");
      } while (reserved.has(n.label));
    }
    used.add(n.label);
    reserved.add(n.label);
    // Sharing within a hierarchy is intentional. Each pasted root owns its copy.
    n.def = cloneDefinition(n.def, new Map());
  }
}
export const junctionNode = "$junction";
export const boundary = "$interface";
export function portOf(p, g, owner, e) {
  if (e.node === junctionNode) {
    const j = g.junctions?.find((j) => j.id === e.port);
    return j && { id: j.id, name: "接线点", width: j.width, dir: "io" };
  }
  const d =
    e.node === boundary
      ? owner
      : defOf(p, g.nodes.find((n) => n.id === e.node)?.def);
  return d?.pins.find((s) => s.id === e.port);
}
export function reaches(p, id, target, seen = new Set()) {
  if (id === target) return true;
  if (seen.has(id)) return false;
  seen.add(id);
  return !!defOf(p, id)?.body?.nodes.some((n) =>
    reaches(p, n.def, target, seen),
  );
}
function assert(ok, msg) {
  if (!ok) throw Error(msg);
}
const validText = (x) => typeof x === "string" && !!x.trim();
function unique(items) {
  assert(
    Array.isArray(items) &&
      items.every(
        (s) =>
          s && validText(s.id) && s.id !== boundary && s.id !== junctionNode,
      ) &&
      new Set(items.map((s) => s.id)).size === items.length,
    "存在无效或重复标识。",
  );
}
export function validate(p) {
  assert(
    p?.format === "easyarc" && p.version === 1 && validText(p.name),
    "请选择 EasyArch v1 工程。",
  );
  unique(p.defs);
  for (const d of p.defs) {
    unique(d.pins);
    assert(
      (d.designMode === undefined ||
        ["diagram", "hdl"].includes(d.designMode)) &&
        (d.hdlBody === undefined || typeof d.hdlBody === "string") &&
        (d.designMode !== "hdl" || d.body),
      "模块设计约束无效。",
    );
    if (
      (d.kind === "input" || d.kind === "output") &&
      d.portPerspective === undefined
    ) {
      // Earlier files used the direction of the component terminal facing the sheet.
      d.pins.forEach((p) => {
        p.dir = p.dir === "in" ? "out" : p.dir === "out" ? "in" : p.dir;
      });
      const oldName = d.kind === "input" ? "out" : "in";
      if (
        d.pins.length === 1 &&
        d.pins[0].name === oldName &&
        d.name === (d.kind === "input" ? "输入端口" : "输出端口")
      )
        d.pins[0].name = d.kind === "input" ? "IN" : "OUT";
      d.portPerspective = "circuit";
    }
    assert(
      d.presetGrid === undefined || [2, 4, 8, 16, 32].includes(d.presetGrid),
      "预设网格无效。",
    );
    assert(
      d.symbol === undefined || validSymbol(d.symbol),
      "符号图形或引脚位置无效。",
    );
    if (
      (d.kind === "input" || d.kind === "output") &&
      d.portOutlineVersion === undefined
    ) {
      if (d.symbol) migratePortOutline(d);
      d.portOutlineVersion = 2;
    }
    assert(
      validText(d.name) &&
        typeof d.notes === "string" &&
        ["rect", "round", "slant"].includes(d.shape) &&
        validText(d.kind),
      "模块定义无效。",
    );
    assert(
      d.pins.every(
        (s) =>
          validText(s.name) &&
          (s.showName === undefined || typeof s.showName === "boolean") &&
          ["in", "out", "io"].includes(s.dir) &&
          (s.width === null ||
            (Number.isInteger(s.width) && s.width > 0 && s.width <= 4096)),
      ),
      "引脚位宽应为 1 至 4096，或留空。",
    );
  }
  for (const [g, owner] of [
    [p.root, null],
    ...p.defs.filter((d) => d.body !== null).map((d) => [d.body, d]),
  ]) {
    unique(g.annotations ?? []);
    assert((g.annotations ?? []).every(validAnnotation), "图形标记数据无效。");
    unique(g.nodes);
    unique(g.links);
    if (owner) syncPortPlacements(owner);
    unique(g.junctions ?? []);
    assert(
      (g.junctions ?? []).every(
        (j) =>
          Number.isFinite(j.x) &&
          Number.isFinite(j.y) &&
          (j.width === null ||
            (Number.isInteger(j.width) && j.width > 0 && j.width <= 4096)),
      ),
      "导线接点无效。",
    );
    assert(
      g.nodes.every(
        (n) =>
          defOf(p, n.def) &&
          validText(n.label) &&
          (n.labelPosition === undefined ||
            (Array.isArray(n.labelPosition) &&
              n.labelPosition.length === 2 &&
              n.labelPosition.every(Number.isFinite))) &&
          (n.showName === undefined || typeof n.showName === "boolean") &&
          [n.flipH, n.flipV].every((v) => v === undefined || typeof v === "boolean") &&
          Number.isFinite(n.x) &&
          Number.isFinite(n.y) &&
          [0, 90, 180, 270].includes(n.rotation ?? 0),
      ),
      "模块实例无效。",
    );
    for (const w of g.links) {
      assert(validLineStyle(w.style, true), "导线样式无效。");
      assert(
        w.route === undefined ||
          (Array.isArray(w.route) &&
            w.route.length >= 2 &&
            w.route.every(
              (pt) =>
                Array.isArray(pt) &&
                pt.length === 2 &&
                pt.every(Number.isFinite),
            )),
        "连线折点无效。",
      );
    }
    for (const w of g.links)
      for (const e of [w.a, w.b]) {
        const s = portOf(p, g, owner, e);
        assert(s, "连线引用了不存在的端口。");
        assert(
          e.range === null ||
            (Array.isArray(e.range) &&
              e.range.length === 2 &&
              e.range.every(
                (i) => Number.isInteger(i) && i >= 0 && i < (s.width ?? 4096),
              ) &&
              e.range[0] >= e.range[1]),
          "总线切片超出引脚范围。",
        );
      }
  }
  assert(
    p.defs.every((d) => !d.body?.nodes.some((n) => reaches(p, n.def, d.id))),
    "层级定义形成了循环。",
  );
  return p;
}
export function parsePins(text) {
  return text
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((line) => {
      const m = /^(in|out|io)\s+([^\s\[\]]+)(?:\[(\d+):0\])?$/.exec(line);
      assert(m, "格式示例：in data[15:0] 或 out valid");
      return pin(m[2], m[1], m[3] === undefined ? null : Number(m[3]) + 1);
    });
}
export function wireSpans(g, pinWidth) {
  const widths = new Map((g.junctions ?? []).map((j) => [j.id, j.width]));
  const span = (e) => {
    const width = e.node === junctionNode ? widths.get(e.port) : pinWidth(e);
    return e.range ?? (width ? [width - 1, 0] : null);
  };
  // A loose wire acquires its bus width when it is attached to a typed pin.
  let changed = true;
  while (changed) {
    changed = false;
    for (const w of g.links)
      for (const [e, other] of [
        [w.a, w.b],
        [w.b, w.a],
      ]) {
        if (e.node !== junctionNode || e.range || widths.get(e.port)) continue;
        const r = span(other);
        if (r) {
          widths.set(e.port, r[0] - r[1] + 1);
          changed = true;
        }
      }
  }
  return { widths, span };
}
export function netlist(p) {
  validate(p);
  function extract(g, owner) {
    const parent = new Map(),
      members = new Map(),
      unresolved = [];
    function root(k) {
      let r = k;
      while (parent.get(r) !== r) r = parent.get(r);
      while (k !== r) {
        const next = parent.get(k);
        parent.set(k, r);
        k = next;
      }
      return r;
    }
    function bit(e, i) {
      const k = JSON.stringify([e.node, e.port, i]);
      if (!parent.has(k)) {
        parent.set(k, k);
        members.set(k, { node: e.node, port: e.port, bit: i });
      }
      return k;
    }
    const { widths, span } = wireSpans(g, (e) => portOf(p, g, owner, e).width);
    for (const w of g.links) {
      const a = span(w.a),
        b = span(w.b);
      if (!a || !b || a[0] - a[1] !== b[0] - b[1]) {
        unresolved.push({
          id: w.id,
          a: w.a,
          b: w.b,
          reason: !a || !b ? "unspecified_width" : "width_mismatch",
        });
        continue;
      }
      for (let i = 0; i <= a[0] - a[1]; i++)
        parent.set(root(bit(w.b, b[1] + i)), root(bit(w.a, a[1] + i)));
    }
    const groups = new Map();
    for (const [k, v] of members) {
      const r = root(k);
      if (!groups.has(r)) groups.set(r, []);
      if (v.node !== junctionNode) groups.get(r).push(v);
    }
    return {
      instances: g.nodes.map((n) => ({
        id: n.id,
        name: n.label,
        definition: n.def,
      })),
      ...(widths.size
        ? { junctions: [...widths].map(([id, width]) => ({ id, width })) }
        : {}),
      nets: [...groups.values()]
        .filter((ends) => ends.length)
        .map((endpoints, i) => ({
          id: "N" + (i + 1),
          endpoints,
        })),
      unresolved,
    };
  }
  return {
    format: "easyarc-netlist",
    version: 1,
    name: p.name,
    boundaryNode: boundary,
    top: extract(p.root, null),
    definitions: p.defs.map((d) => ({
      id: d.id,
      name: d.name,
      kind: d.kind,
      ports: d.pins.map(({ showName, ...port }) => port),
      notes: d.notes,
      ...(d.body ? { designMode: d.designMode ?? "diagram" } : {}),
      implementation:
        d.designMode === "hdl"
          ? hdlImplementation(d)
          : d.body
            ? extract(d.body, d)
            : null,
    })),
  };
}
export const templates = [
  ["module", "通用模块", "MODULE", []],
  ["input", "输入端口", "IN", [["IN", "in", 1]]],
  ["output", "输出端口", "OUT", [["OUT", "out", 1]]],
  ["clock", "时钟源", "CLK", [["clk", "out", 1]]],
  ["constant", "常量", "CONST", [["value", "out", 1]]],
  [
    "reg",
    "寄存器",
    "REG",
    [
      ["D", "in", 8],
      ["clk", "in", 1],
      ["Q", "out", 8],
    ],
  ],
  [
    "mux",
    "多路选择器",
    "MUX",
    [
      ["A", "in", 8],
      ["B", "in", 8],
      ["sel", "in", 1],
      ["Y", "out", 8],
    ],
  ],
  [
    "and",
    "与门",
    "AND",
    [
      ["A", "in", 1],
      ["B", "in", 1],
      ["Y", "out", 1],
    ],
  ],
  [
    "xor",
    "异或门",
    "XOR",
    [
      ["A", "in", 1],
      ["B", "in", 1],
      ["Y", "out", 1],
    ],
  ],
];
const binaryGatePins = [
  ["A", "in", 1],
  ["B", "in", 1],
  ["Y", "out", 1],
];
templates.push(
  ...[
    ["or", "或门"],
    ["nand", "与非门"],
    ["nor", "或非门"],
    ["xnor", "同或门"],
  ].map(([k, n]) => [k, n, k.toUpperCase(), binaryGatePins]),
  [
    "not",
    "非门",
    "NOT",
    [
      ["A", "in", 1],
      ["Y", "out", 1],
    ],
  ],
  [
    "alu",
    "算术逻辑单元",
    "ALU",
    [
      ["A", "in", 32],
      ["B", "in", 32],
      ["op", "in", 4],
      ["Y", "out", 32],
      ["flags", "out", 4],
    ],
  ],
  [
    "add",
    "加法器",
    "ADD",
    [
      ["A", "in", 32],
      ["B", "in", 32],
      ["Y", "out", 32],
    ],
  ],
  [
    "regfile",
    "寄存器堆",
    "RF",
    [
      ["RA1", "in", 5],
      ["RA2", "in", 5],
      ["WA", "in", 5],
      ["WD", "in", 32],
      ["clk", "in", 1],
      ["RD1", "out", 32],
      ["RD2", "out", 32],
    ],
  ],
  [
    "memory",
    "存储器",
    "MEM",
    [
      ["addr", "in", 32],
      ["WD", "in", 32],
      ["WE", "in", 1],
      ["clk", "in", 1],
      ["RD", "out", 32],
    ],
  ],
  [
    "extend",
    "位宽扩展",
    "EXT",
    [
      ["imm", "in", 16],
      ["Y", "out", 32],
    ],
  ],
  [
    "control",
    "控制单元",
    "CTRL",
    [
      ["op", "in", 4],
      ["ALUSrc", "out", 1],
      ["RegWrite", "out", 1],
      ["MemWrite", "out", 1],
    ],
  ],
);
const lanes = (prefix, dir) =>
  Array.from({ length: 8 }, (_, i) => [prefix + i, dir, 4]);
export const architectureTemplates = [
  [
    "collect",
    "总线拼接 8×4 → 32",
    "PACK",
    [...lanes("in", "in"), ["out", "out", 32]],
  ],
  [
    "split",
    "总线拆分 32 → 8×4",
    "SPLIT",
    [["in", "in", 32], ...lanes("out", "out")],
  ],
  [
    "fifo",
    "同步 FIFO（32 位）",
    "FIFO",
    [
      ["clk", "in", 1],
      ["rst", "in", 1],
      ["wr_en", "in", 1],
      ["din", "in", 32],
      ["rd_en", "in", 1],
      ["dout", "out", 32],
      ["full", "out", 1],
      ["empty", "out", 1],
    ],
  ],
  [
    "sync",
    "单比特双触发器同步器",
    "SYNC",
    [
      ["clk_dst", "in", 1],
      ["async_in", "in", 1],
      ["sync_out", "out", 1],
    ],
  ],
];
export const allTemplates = [...templates, ...architectureTemplates];
export function fromTemplate(spec, step = 8) {
  const [kind, name, , ports] = spec;
  const d = definition(
    name,
    ports.map((args) => pin(...args)),
    kind,
  );
  d.presetGrid = step;
  if (kind === "collect" || kind === "split") {
    const pack = kind === "collect";
    const bus = d.pins.find((p) => p.width === 32);
    d.body = graph();
    d.pins
      .filter((p) => p !== bus)
      .forEach((p, i) => {
        const lane = endpoint(boundary, p.id),
          slice = endpoint(boundary, bus.id, [4 * i + 3, 4 * i]);
        d.body.links.push(pack ? wire(lane, slice) : wire(slice, lane));
      });
    d.notes = "第 i 路对应总线 [4i+3:4i]，第 0 路位于最低四位。";
  }
  if (kind === "fifo")
    d.notes =
      "单时钟，复位后为空。满时禁止写入，空时禁止读取。深度由后续实现确定。";
  if (kind === "sync") d.notes = "在目的时钟域用两级串联触发器同步单比特电平。";
  return d;
}
export function stockDefinition(d) {
  if (
    d.body ||
    d.symbol ||
    d.notes ||
    d.shape !== "rect" ||
    d.pins.some((p) => p.showName !== undefined)
  )
    return false;
  const spec = templates.find((t) => t[0] === d.kind && t[1] === d.name);
  return (
    !!spec &&
    spec[3].length === d.pins.length &&
    spec[3].every(([name, dir, w], i) => {
      const p = d.pins[i];
      return p.name === name && p.dir === dir && p.width === w;
    })
  );
}
export function preset() {
  const p = blank("采集通道架构");
  function add(name, kind, pins, label, x, y) {
    const d = definition(
      name,
      pins.map(([a, b, c]) => pin(a, b, c, a)),
      kind,
    );
    p.defs.push(d);
    const n = node(d, label, x, y);
    p.root.nodes.push(n);
    return n;
  }
  const src = add("采样输入", "input", [["data", "in", 16]], "ADC_IN", 0, 45);
  const clk = add("时钟源", "clock", [["clk", "out", 1]], "SYS_CLK", 0, 235);
  const buf = add(
    "采样缓冲",
    "reg",
    [
      ["din", "in", 16],
      ["clk", "in", 1],
      ["dout", "out", 16],
    ],
    "FIFO_0",
    235,
    110,
  );
  const dsp = add(
    "16 位幅值限幅器",
    "module",
    [
      ["din", "in", 16],
      ["limit", "in", 16],
      ["dout", "out", 16],
    ],
    "LIMIT_0",
    470,
    110,
  );
  const sink = add(
    "数据输出",
    "output",
    [["data", "out", 16]],
    "DATA_OUT",
    705,
    110,
  );
  const link = (l, a, r, b) =>
    p.root.links.push(wire(endpoint(l.id, a), endpoint(r.id, b)));
  link(src, "data", buf, "din");
  link(clk, "clk", buf, "clk");
  link(buf, "dout", dsp, "din");
  link(dsp, "dout", sink, "data");
  return p;
}
export function adderExample() {
  const p = blank("32 位分层加法器"),
    spec = [
      ["A", "in"],
      ["B", "in"],
      ["Cin", "in"],
      ["Y", "out"],
      ["Cout", "out"],
    ];
  const make = (w) =>
    definition(
      "adder_" + w + "b",
      spec.map(([s, d]) => pin(s, d, ["Cin", "Cout"].includes(s) ? 1 : w, s)),
    );
  const wide = make(32),
    small = make(4);
  wide.body = graph();
  p.defs.push(wide, small);
  p.root.nodes.push(node(wide, "U_TOP", 0, 0));
  let prev = null;
  for (let i = 0; i < 8; i++) {
    const n = node(small, "U" + i, (i % 4) * 235, Math.floor(i / 4) * 215);
    wide.body.nodes.push(n);
    for (const s of ["A", "B", "Y"])
      wide.body.links.push(
        wire(endpoint(boundary, s, [4 * i + 3, 4 * i]), endpoint(n.id, s)),
      );
    wide.body.links.push(
      wire(
        prev ? endpoint(prev.id, "Cout") : endpoint(boundary, "Cin"),
        endpoint(n.id, "Cin"),
      ),
    );
    prev = n;
  }
  wide.body.links.push(
    wire(endpoint(prev.id, "Cout"), endpoint(boundary, "Cout")),
  );
  return p;
}
export function symbolExample(datapath = false) {
  const p = blank(datapath ? "处理器执行通路" : "一位全加器");
  const definitions = new Map();
  function part(kind, label, x, y) {
    if (!definitions.has(kind)) {
      const [, name, , pins] = templates.find((t) => t[0] === kind);
      const d = definition(
        name,
        pins.map(([n, dir, w]) => pin(n, dir, w, n)),
        kind,
      );
      if (datapath && kind === "mux")
        d.pins.filter((s) => s.name !== "sel").forEach((s) => (s.width = 32));
      if (datapath && kind === "control")
        d.pins.push(pin("ALUOp", "out", 4, "ALUOp"));
      definitions.set(kind, d);
      p.defs.push(d);
    }
    const n = node(definitions.get(kind), label, x, y);
    p.root.nodes.push(n);
    return n;
  }
  function link(l, a, r, b) {
    p.root.links.push(wire(endpoint(l.id, a), endpoint(r.id, b)));
  }
  if (datapath) {
    const rf = part("regfile", "寄存器堆", 0, 130),
      ext = part("extend", "立即数扩展", 0, 270);
    const ctl = part("control", "控制单元", 240, -40),
      mux = part("mux", "操作数选择", 240, 225);
    const alu = part("alu", "执行单元", 492, 130),
      mem = part("memory", "数据存储器", 735, 180);
    link(rf, "RD1", alu, "A");
    link(rf, "RD2", mux, "A");
    link(ext, "Y", mux, "B");
    link(ctl, "ALUSrc", mux, "sel");
    link(ctl, "ALUOp", alu, "op");
    link(mux, "Y", alu, "B");
    link(alu, "Y", mem, "addr");
    link(ctl, "MemWrite", mem, "WE");
  } else {
    const ci = part("input", "Cin", 0, -60),
      a = part("input", "A", 0, 90),
      b = part("input", "B", 0, 240);
    const x1 = part("xor", "XOR1", 215, 90),
      g1 = part("and", "AND1", 215, 245);
    const x2 = part("xor", "XOR2", 430, -25),
      g2 = part("and", "AND2", 430, 120);
    const g3 = part("or", "OR1", 645, 225),
      sum = part("output", "Sum", 645, -25),
      co = part("output", "Cout", 855, 225);
    link(a, "IN", x1, "A");
    link(b, "IN", x1, "B");
    link(a, "IN", g1, "A");
    link(b, "IN", g1, "B");
    link(ci, "IN", x2, "A");
    link(x1, "Y", x2, "B");
    link(ci, "IN", g2, "A");
    link(x1, "Y", g2, "B");
    link(g2, "Y", g3, "A");
    link(g1, "Y", g3, "B");
    link(x2, "Y", sum, "OUT");
    link(g3, "Y", co, "OUT");
  }
  return p;
}
