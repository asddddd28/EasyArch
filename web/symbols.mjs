import { esc } from "./icons.mjs";

// Geometry lives in a 160 脳 100 design space. Paths use absolute SVG commands.
export const SW = 160,
  SH = 100;
export const poly = (pts, closed = false) => ({
  commands: pts
    .map(([x, y], i) => [i ? "L" : "M", x, y])
    .concat(closed ? [["Z"]] : []),
});
export const rect = (x, y, X, Y) =>
  poly(
    [
      [x, y],
      [X, y],
      [X, Y],
      [x, Y],
    ],
    true,
  );
export function ellipse(x, y, X, Y) {
  const a = (X - x) / 2,
    b = (Y - y) / 2,
    c = x + a,
    d = y + b,
    k = 0.55228475;
  return {
    commands: [
      ["M", c, y],
      ["C", c + k * a, y, X, d - k * b, X, d],
      ["C", X, d + k * b, c + k * a, Y, c, Y],
      ["C", c - k * a, Y, x, d + k * b, x, d],
      ["C", x, d - k * b, c - k * a, y, c, y],
      ["Z"],
    ],
  };
}
const lettering = (text, x = 80, y = 50) => ({ text, x, y });
const outline = (...commands) => ({ commands });
const logic = ["and", "nand", "or", "nor", "xor", "xnor", "not"];
const blocks = [
  "collect",
  "split",
  "fifo",
  "sync",
  "module",
  "reg",
  "memory",
  "regfile",
  "control",
];
const labels = {
  collect: "PACK",
  split: "SPLIT",
  fifo: "FIFO",
  sync: "SYNC",
  mux: "MUX",
  alu: "ALU",
  add: "+",
  extend: "EXT",
  reg: "REG",
  regfile: "RF",
  memory: "MEM",
  control: "CTRL",
  constant: "K",
  input: "IN",
  output: "OUT",
};
function shapes(d) {
  const k = d.kind;
  const inverted = ["not", "nor", "nand", "xnor"].includes(k);
  let paths = [];
  if (k === "and" || k === "nand")
    paths = [
      outline(
        ["M", 36, 14],
        ["L", 84, 14],
        ["C", 140, 14, 140, 86, 84, 86],
        ["L", 36, 86],
        ["Z"],
      ),
    ];
  else if (["or", "nor", "xor", "xnor"].includes(k)) {
    paths = [
      outline(
        ["M", 36, 14],
        ["Q", 98, 12, 128, 50],
        ["Q", 98, 88, 36, 86],
        ["Q", 60, 50, 36, 14],
        ["Z"],
      ),
    ];
    if (k === "xor" || k === "xnor")
      paths.push(outline(["M", 27, 14], ["Q", 51, 50, 27, 86]));
  } else if (k === "not")
    paths = [
      poly(
        [
          [36, 14],
          [122, 50],
          [36, 86],
        ],
        true,
      ),
    ];
  else if (k === "mux")
    paths = [
      poly(
        [
          [46, 10],
          [112, 28],
          [112, 72],
          [46, 90],
        ],
        true,
      ),
    ];
  else if (k === "alu" || k === "add")
    paths = [
      poly(
        [
          [34, 8],
          [126, 29],
          [126, 71],
          [34, 92],
          [34, 59],
          [64, 50],
          [34, 41],
        ],
        true,
      ),
    ];
  else if (k === "extend")
    paths = [
      poly(
        [
          [24, 50],
          [136, 20],
          [136, 78],
          [24, 78],
        ],
        true,
      ),
    ];
  else if (k === "input" || k === "output")
    paths = [
      poly(
        [
          [26, 28],
          [106, 28],
          [132, 50],
          [106, 72],
          [26, 72],
        ],
        true,
      ),
    ];
  else if (k === "clock")
    paths = [
      rect(34, 18, 126, 82),
      poly([
        [47, 62],
        [63, 62],
        [63, 38],
        [87, 38],
        [87, 62],
        [109, 62],
      ]),
    ];
  else if (k === "constant") paths = [ellipse(48, 22, 112, 78)];
  else if (d.shape === "slant")
    paths = [
      poly(
        [
          [32, 12],
          [136, 12],
          [128, 88],
          [24, 88],
        ],
        true,
      ),
    ];
  else if (k === "control" || d.shape === "round")
    paths = [
      outline(
        ["M", 36, 12],
        ["L", 124, 12],
        ["Q", 136, 12, 136, 24],
        ["L", 136, 76],
        ["Q", 136, 88, 124, 88],
        ["L", 36, 88],
        ["Q", 24, 88, 24, 76],
        ["L", 24, 24],
        ["Q", 24, 12, 36, 12],
        ["Z"],
      ),
    ];
  else paths = [rect(24, 12, 136, 88)];
  if (inverted) {
    const x = k === "not" ? 122 : k === "nand" ? 126 : 128;
    paths.push(ellipse(x, 45, x + 10, 55));
  }
  if (k === "reg" || k === "regfile")
    paths.push(
      poly([
        [70, 12],
        [80, 22],
        [90, 12],
      ]),
    );
  if (labels[k]) paths.push(lettering(labels[k], 80, k === "extend" ? 60 : 50));
  return paths;
}
function pinSide(k, s) {
  if (
    (["reg", "regfile", "memory"].includes(k) && /^clk$/i.test(s.name)) ||
    (k === "alu" && s.name === "op") ||
    (k === "mux" && s.name === "sel")
  )
    return "top";
  if (k === "alu" && s.name === "flags") return "bottom";
  if (k === "input" || k === "output") return s.dir === "in" ? "right" : "left";
  return s.dir === "out" ? "right" : "left";
}
function portFaceX(right, y) {
  return right ? 132 - (26 * Math.abs(y - 50)) / 22 : 26;
}
function pinGeometry(k, side, f, count) {
  if (side === "top" || side === "bottom") {
    const x = 32 + 96 * f,
      y = side === "top" ? 0 : 100;
    return {
      x,
      y,
      tx: x,
      ty: k === "mux" ? 19 : k === "alu" ? (side === "top" ? 18.5 : 81.5) : 12,
      side,
    };
  }
  const right = side === "right",
    gate = logic.includes(k);
  let y = 50 + (f - 0.5) * (count === 1 ? 0 : count === 2 ? 54 : 62);
  let tx = right ? 136 : 24;
  if (gate) {
    if (right)
      tx =
        k === "not"
          ? 132
          : k === "nand"
            ? 136
            : ["nor", "xnor"].includes(k)
              ? 138
              : k === "and"
                ? 126
                : 128;
    else if (["xor", "xnor", "or", "nor"].includes(k)) {
      const t = (y - 14) / 72;
      tx = 36 + 48 * t * (1 - t);
    } else tx = 36;
  } else if (k === "mux") tx = right ? 112 : 46;
  else if (k === "alu" || k === "add") {
    tx = right ? 126 : 34;
    if (!right && count === 2) y = f < 0.5 ? 28 : 72;
  } else if (k === "extend") {
    tx = right ? 136 : 24;
    y = 60 + (f - 0.5) * 15;
  } else if (k === "input" || k === "output") {
    y = 50 + (f - 0.5) * 35;
    tx = portFaceX(right, y);
  } else if (k === "clock") tx = right ? 126 : 34;
  else if (k === "constant") tx = right ? 112 : 48;
  return { x: right ? 160 : 0, y, tx, ty: y, side };
}
export function defaultSymbol(d) {
  return makePreset(d, true);
}
function makePreset(d, spaceRows) {
  const pins = [];
  for (const side of ["left", "right", "top", "bottom"]) {
    const group = d.pins.filter((s) => pinSide(d.kind, s) === side);
    group.forEach((s, i) =>
      pins.push({
        port: s.id,
        ...pinGeometry(d.kind, side, (i + 0.5) / group.length, group.length),
      }),
    );
  }
  const symbol = {
    parts: shapes(d),
    pins,
    showNames: blocks.includes(d.kind) || d.kind === "mux",
  };
  const sideCount = Math.max(
    ...["left", "right"].map(
      (side) => pins.filter((a) => a.side === side).length,
    ),
  );
  const dense = spaceRows && sideCount >= 4;
  if (d.presetGrid || dense) {
    const step = d.presetGrid ?? 8,
      align = (v) => Math.round(v / step) * step;
    const count = (side) => pins.filter((a) => a.side === side).length;
    const pitch = Math.ceil(16 / step) * step;
    // Use the middle 60% of the body for evenly spaced rows.
    const rowHeight = dense ? ((sideCount - 1) * pitch) / 0.6 : 0;
    const h =
      Math.ceil(Math.max(96, rowHeight, (sideCount + 1) * step) / (2 * step)) *
      2 *
      step;
    const w =
      Math.ceil(
        Math.max(160, (Math.max(count("top"), count("bottom")) + 1) * step) /
          (2 * step),
      ) *
      2 *
      step;
    symbol.width = w;
    symbol.height = h;
    for (const part of symbol.parts) {
      if (part.commands)
        for (const c of part.commands)
          for (let i = 1; i < c.length; i += 2) {
            c[i] *= w / 160;
            c[i + 1] *= h / 100;
          }
      else {
        part.x *= w / 160;
        part.y *= h / 100;
      }
    }
    for (const side of ["left", "right", "top", "bottom"]) {
      const horizontal = side === "left" || side === "right",
        span = horizontal ? h : w,
        group = pins.filter((a) => a.side === side);
      let last = -step;
      for (const [i, a] of group.entries()) {
        a.x *= w / 160;
        a.y *= h / 100;
        a.tx *= w / 160;
        a.ty *= h / 100;
        const key = horizontal ? "y" : "x";
        a[key] = Math.max(
          last + step,
          Math.min(span - (group.length - i - 1) * step, align(a[key])),
        );
        if (dense && horizontal) {
          a.y = align((h - (group.length - 1) * pitch) / 2) + i * pitch;
          if (blocks.includes(d.kind)) {
            a.ty = a.y;
            // Place block labels just inside the body, away from the lead.
            a.labelDx = a.tx - a.x;
            a.labelDy = 7;
          }
        }
        last = a[key];
        // Meet flat faces horizontally. For the curved input face, intersect its quadratic at the new height.
        if (horizontal) {
          const y = (a.y * 100) / h;
          if (d.kind === "input" || d.kind === "output") {
            const faceY = Math.max(28, Math.min(72, y));
            a.tx = (portFaceX(side === "right", faceY) * w) / 160;
            a.ty = (faceY * h) / 100;
          }
          if (
            [
              "module",
              "control",
              "memory",
              "regfile",
              "reg",
              "clock",
              "mux",
              "extend",
              "alu",
              "add",
            ].includes(d.kind) &&
            y >= 18 &&
            y <= 82
          )
            a.ty = a.y;
          else if (
            side === "left" &&
            ["and", "nand", "not", "or", "nor", "xor", "xnor"].includes(
              d.kind,
            ) &&
            y >= 14 &&
            y <= 86
          ) {
            a.ty = a.y;
            if (["or", "nor", "xor", "xnor"].includes(d.kind)) {
              const t = (y - 14) / 72;
              a.tx = ((36 + 48 * t * (1 - t)) * w) / 160;
            }
          }
        }
      }
    }
  }
  return symbol;
}
export function migratePortOutline(d) {
  if (!d.symbol?.parts || !Array.isArray(d.symbol.pins)) return;
  const current = defaultSymbol(d),
    saved = d.symbol;
  const w = current.width ?? 160,
    h = current.height ?? 100;
  // The left-pointing stock outline shipped for OUT before 0.7 and IN through 0.8.1.
  const oldOutline = poly(
    [
      [26, 50],
      [50, 28],
      [132, 28],
      [132, 72],
      [50, 72],
    ].map(([x, y]) => [x * (w / 160), y * (h / 100)]),
    true,
  );
  if (
    (saved.width ?? 160) !== w ||
    (saved.height ?? 100) !== h ||
    JSON.stringify(saved.parts[0]) !== JSON.stringify(oldOutline) ||
    JSON.stringify(saved.parts.slice(1)) !==
      JSON.stringify(current.parts.slice(1))
  )
    return;
  saved.parts[0] = current.parts[0];
  for (const a of saved.pins) {
    const standard = current.pins.find((p) => p.port === a.port);
    if (
      standard &&
      a.side === standard.side &&
      a.x === standard.x &&
      a.y === standard.y &&
      a.ty === a.y &&
      Math.abs(a.tx - ((a.side === "right" ? 132 : 26) * w) / 160) < 1e-8
    ) {
      a.tx = standard.tx;
      a.ty = standard.ty;
    }
  }
}
export function symbolFor(d) {
  const symbol = defaultSymbol(d);
  if (!d.symbol) return symbol;
  // v0.5 also stored unmodified presets when the symbol editor's Apply was used.
  // Upgrade those layouts without moving hand-edited geometry.
  if (
    symbol.height > (d.symbol.height ?? 100) &&
    d.symbol.pins.length === d.pins.length
  ) {
    const old = makePreset(d, false);
    if (
      (old.height ?? 100) === (d.symbol.height ?? 100) &&
      (old.width ?? 160) === (d.symbol.width ?? 160) &&
      JSON.stringify(old.parts) === JSON.stringify(d.symbol.parts) &&
      JSON.stringify(old.pins) === JSON.stringify(d.symbol.pins)
    )
      return { ...symbol, showNames: d.symbol.showNames };
  }
  const present = new Set(d.pins.map((p) => p.id));
  const saved = structuredClone(d.symbol);
  saved.pins = saved.pins.filter((a) => present.has(a.port));
  const existing = new Set(saved.pins.map((a) => a.port));
  const missing = symbol.pins.filter((a) => !existing.has(a.port));
  if (!missing.length) return saved;
  const step = d.presetGrid ?? 8,
    pitch = Math.ceil(16 / step) * step;
  // Fit additional pins around user-positioned anchors. Grow only an axis that runs out of slots.
  for (const [axis, size, base, sides] of [
    ["y", "height", 100, ["left", "right"]],
    ["x", "width", 160, ["top", "bottom"]],
  ]) {
    const oldSize = saved[size] ?? base;
    const groups = sides.map((side) => ({
      added: missing.filter((a) => a.side === side),
      used: saved.pins.filter((a) => a.side === side),
    }));
    let span = oldSize,
      placements;
    function allocate({ added, used }) {
      const occupied = used.map((a) => (a[axis] * span) / oldSize),
        slots = [];
      for (const a of added) {
        const ideal = (a[axis] * span) / (symbol[size] ?? base);
        let best = null;
        for (
          let v = Math.ceil((span * 0.16) / step) * step;
          v <= span * 0.84;
          v += step
        ) {
          if (
            occupied.every((p) => Math.abs(p - v) >= pitch) &&
            (best === null || Math.abs(v - ideal) < Math.abs(best - ideal))
          )
            best = v;
        }
        if (best === null) return null;
        occupied.push(best);
        slots.push(best);
      }
      return slots;
    }
    while ((placements = groups.map(allocate)).some((slots) => !slots))
      span = Math.ceil((span * 1.4 + pitch) / (2 * step)) * 2 * step;
    if (span !== oldSize) {
      const scale = span / oldSize,
        tip = axis === "x" ? "tx" : "ty";
      saved[size] = span;
      for (const a of saved.pins) {
        a[axis] *= scale;
        a[tip] *= scale;
      }
      for (const part of saved.parts) {
        if (part.commands)
          for (const cmd of part.commands)
            for (let i = axis === "x" ? 1 : 2; i < cmd.length; i += 2)
              cmd[i] *= scale;
        else part[axis] *= scale;
      }
    }
    groups.forEach(({ added }, i) =>
      added.forEach((a, j) => {
        a.slot = placements[i][j];
      }),
    );
  }
  for (const a of missing) {
    const sx = (saved.width ?? 160) / (symbol.width ?? 160),
      sy = (saved.height ?? 100) / (symbol.height ?? 100);
    const { slot, ...anchor } = a;
    Object.assign(anchor, {
      x: a.x * sx,
      y: a.y * sy,
      tx: a.tx * sx,
      ty: a.ty * sy,
    });
    if (a.side === "left" || a.side === "right") anchor.y = anchor.ty = slot;
    else anchor.x = anchor.tx = slot;
    saved.pins.push(anchor);
  }
  return saved;
}

const arity = { M: 2, L: 2, Q: 4, C: 6, Z: 0 };
export const symbolSizeLimit = 65536;
const finite = (n) => Number.isFinite(n) && Math.abs(n) <= 2 * symbolSizeLimit;
export function validSymbol(s) {
  return (
    !!s &&
    [s.width ?? 160, s.height ?? 100].every(
      (v) => Number.isFinite(v) && v >= 24 && v <= symbolSizeLimit,
    ) &&
    typeof s.showNames === "boolean" &&
    Array.isArray(s.parts) &&
    s.parts.length <= 2048 &&
    s.parts.every(
      (p) =>
        p &&
        (typeof p.text === "string"
          ? finite(p.x) &&
            finite(p.y) &&
            Number.isFinite(p.size ?? 12) &&
            (p.size ?? 12) >= 4 &&
            (p.size ?? 12) <= 160 &&
            typeof (p.font ?? "") === "string" &&
            /^#[0-9a-f]{6}$/i.test(p.color ?? "#273b31") &&
            [0, 90, 180, 270].includes(p.angle ?? 0)
          : Array.isArray(p.commands) &&
            p.commands.length > 0 &&
            p.commands[0][0] === "M" &&
            p.commands.every(
              (c) =>
                Array.isArray(c) &&
                Object.hasOwn(arity, c[0]) &&
                c.length === arity[c[0]] + 1 &&
                c.slice(1).every(finite),
            )),
    ) &&
    Array.isArray(s.pins) &&
    new Set(s.pins.map((a) => a?.port)).size === s.pins.length &&
    s.pins.every(
      (a) =>
        a &&
        typeof a.port === "string" &&
        (a.labelAlign === undefined || ["start", "end"].includes(a.labelAlign)) &&
        ["left", "right", "top", "bottom"].includes(a.side) &&
        [a.x, a.y, a.tx, a.ty, a.labelDx ?? 0, a.labelDy ?? 0].every(finite),
    )
  );
}
export function partMarkup(p, index) {
  const attr = 'data-part="' + index + '"';
  if (typeof p.text === "string")
    return (
      "<text " +
      attr +
      ' x="' +
      p.x +
      '" y="' +
      p.y +
      '" text-anchor="middle" dominant-baseline="central" font-size="' +
      (p.size ?? 12) +
      '" font-family="' +
      esc(p.font ?? "Segoe UI, sans-serif") +
      '" transform="rotate(' +
      (p.angle ?? 0) +
      " " +
      p.x +
      " " +
      p.y +
      ')" font-weight="600" stroke="none" fill="' +
      esc(p.color ?? "currentColor") +
      '">' +
      esc(p.text) +
      "</text>"
    );
  return (
    "<path " +
    attr +
    ' d="' +
    p.commands.map((c) => c.join(" ")).join(" ") +
    '" fill="' +
    (p.commands.at(-1)[0] === "Z" ? "var(--symbol-fill, #fffef9)" : "none") +
    '"/>'
  );
}
export function symbolDrawing(s) {
  return s.parts.map(partMarkup).join("");
}
export function mapPart(part, transform) {
  if (part.text !== undefined) [part.x, part.y] = transform(part.x, part.y);
  else for (const c of part.commands)
    for (let j = 1; j < c.length; j += 2)
      [c[j], c[j + 1]] = transform(c[j], c[j + 1]);
}

export function reflection(horizontal, sum) {
  return horizontal ? (x, y) => [sum - x, y] : (x, y) => [x, sum - y];
}

export function mirrorPart(part, reflect) {
  mapPart(part, reflect);
  if (part.text !== undefined && part.angle) part.angle = (360 - part.angle) % 360;
}

export function mirrorPin(pin, reflect, horizontal, labelOnly = false) {
  const [x, y, align] = labelPosition(pin);
  const [lx, ly] = reflect(x, y);
  if (!labelOnly) {
    [pin.x, pin.y] = reflect(pin.x, pin.y);
    [pin.tx, pin.ty] = reflect(pin.tx, pin.ty);
    const opposite = horizontal ? { left: "right", right: "left" } : { top: "bottom", bottom: "top" };
    pin.side = opposite[pin.side] ?? pin.side;
  }
  delete pin.labelDx;
  delete pin.labelDy;
  delete pin.labelAlign;
  const [baseX, baseY, baseAlign] = labelPosition(pin);
  if (lx !== baseX) pin.labelDx = lx - baseX;
  if (ly !== baseY) pin.labelDy = ly - baseY;
  const next = horizontal ? (align === "end" ? "start" : "end") : align;
  if (next !== baseAlign) pin.labelAlign = next;
}

export function instanceSymbol(def, instance) {
  const s = symbolFor(def);
  for (const horizontal of [true, false]) {
    if (!(horizontal ? instance.flipH : instance.flipV)) continue;
    const reflect = reflection(horizontal, horizontal ? (s.width ?? 160) : (s.height ?? 100));
    for (const part of s.parts) mirrorPart(part, reflect);
    for (const pin of s.pins) mirrorPin(pin, reflect, horizontal);
  }
  // Port captions identify the interface even when its outline points left or down.
  if (instance.rotation && (def.kind === "input" || def.kind === "output")) {
    const caption = s.parts.find((part) => part.text === labels[def.kind]);
    if (caption) caption.angle = ((caption.angle ?? 0) + 360 - instance.rotation) % 360;
  }
  return s;
}
// Early projects stored geometry on a 100-unit canvas and stretched tall pin banks on the sheet.
export function symbolDisplayHeight(s) {
  if (s.height !== undefined) return s.height;
  let left = 0, right = 0;
  for (const pin of s.pins) {
    if (pin.side === "left") left++;
    else if (pin.side === "right") right++;
  }
  return Math.max(100, 24 * left, 24 * right);
}
export function leadMarkup(a) {
  return (
    '<path d="M' +
    a.x +
    " " +
    a.y +
    " L" +
    a.tx +
    " " +
    a.ty +
    '" fill="none"/>'
  );
}
export function labelPosition(a) {
  const offset = {
    left: [4, -4, "start"],
    right: [-4, -4, "end"],
    top: [5, 4, "start"],
    bottom: [5, -2, "start"],
  }[a.side];
  return [
    a.x + offset[0] + (a.labelDx ?? 0),
    a.y + offset[1] + (a.labelDy ?? 0),
    a.labelAlign ?? offset[2],
  ];
}
export function pinNameVisible(pin, symbol) {
  return pin.showName ?? symbol.showNames;
}
export function nameMarkup(a, name) {
  const [x, y, anchor] = labelPosition(a);
  return (
    '<text data-anchor="label" x="' +
    x +
    '" y="' +
    y +
    '" text-anchor="' +
    anchor +
    '" font-size="9" fill="#435a49" stroke="none">' +
    esc(name) +
    "</text>"
  );
}

export function pinDrawing(a, pin, symbol, showHiddenLabel = false) {
  const label = pin.name + (pin.width > 1 ? "[" + pin.width + "]" : "");
  const caption = label.length > 17 ? label.slice(0, 16) + "…" : label;
  return `<title>${esc(label)}</title>` + leadMarkup(a) +
    `<circle data-anchor="anchor" cx="${a.x}" cy="${a.y}" r="2.7" fill="var(--canvas-fill)" stroke="var(--canvas-junction)" stroke-width="1.4"/>` +
    (pinNameVisible(pin, symbol) || showHiddenLabel ? nameMarkup(a, caption) : "");
}
