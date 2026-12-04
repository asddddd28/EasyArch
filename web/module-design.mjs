// The pin ID is the electrical identity. The diagram stores only its placement.
export function syncPortPlacements(def) {
  const sheet = def.body;
  if (!sheet) return;
  const entries = sheet.interfacePorts ?? [];
  if (!Array.isArray(entries)) throw Error("内部端口布局无效。");
  const byPin = new Map();
  for (const entry of entries) {
    if (
      !entry ||
      typeof entry.port !== "string" ||
      byPin.has(entry.port) ||
      !Number.isFinite(entry.x) ||
      !Number.isFinite(entry.y) ||
      ![0, 90, 180, 270].includes(entry.rotation ?? 0) ||
      ![entry.flipH, entry.flipV].every((v) => v === undefined || typeof v === "boolean") ||
      (entry.labelPosition !== undefined &&
        !(
          Array.isArray(entry.labelPosition) &&
          entry.labelPosition.length === 2 &&
          entry.labelPosition.every(Number.isFinite)
        ))
    )
      throw Error("内部端口布局无效。");
    byPin.set(entry.port, entry);
  }
  const xs = sheet.nodes.map((n) => n.x);
  const left = Math.floor(Math.min(0, ...xs) / 32) * 32 - 256;
  const right = Math.ceil(Math.max(0, ...xs) / 32) * 32 + 256;
  const pins = new Set(def.pins.map((p) => p.id));
  const placed = entries.filter((e) => pins.has(e.port));
  const nextRow = new Map();
  for (const pin of def.pins) {
    if (byPin.has(pin.id)) continue;
    const x = pin.dir === "out" ? right : left;
    let y = nextRow.get(x) ?? 0;
    while (
      placed.some((e) => Math.abs(e.x - x) < 160 && Math.abs(e.y - y) < 100)
    )
      y += 128;
    placed.push({ port: pin.id, x, y });
    nextRow.set(x, y + 128);
  }
  sheet.interfacePorts = placed;
}

// Verilog escaped identifiers end with whitespace. Encode non-printable or
// non-ASCII characters so project names also work with ASCII-only toolchains.
const keywords = new Set(
  "always and assign automatic begin buf bufif0 bufif1 case casex casez cell cmos config deassign default defparam design disable edge else end endcase endconfig endfunction endgenerate endmodule endprimitive endspecify endtable endtask event for force forever fork forkjoin function generate genvar highz0 highz1 if ifnone incdir include initial inout input instance integer join large liblist library localparam macromodule medium module nand negedge nmos nor noshowcancelled not notif0 notif1 or output parameter pmos posedge primitive pull0 pull1 pulldown pullup pulsestyle_onevent pulsestyle_ondetect rcmos real realtime reg release repeat rnmos rpmos rtran rtranif0 rtranif1 scalared showcancelled signed small specify specparam strong0 strong1 supply0 supply1 table task time tran tranif0 tranif1 tri tri0 tri1 triand trior trireg unsigned use uwire vectored wait wand weak0 weak1 while wire wor xnor xor".split(
    " ",
  ),
);
function identifier(raw) {
  return /^[a-zA-Z_][a-zA-Z0-9_$]*$/.test(raw) && !keywords.has(raw)
    ? raw
    : "\\" + raw + " ";
}
function asciiName(name) {
  return Array.from(name, (c) =>
    /^[!-~]$/.test(c) ? c : "_u" + c.codePointAt(0).toString(16) + "_",
  ).join("");
}
export function verilogInterface(def) {
  const used = new Set();
  const ports = def.pins.map((pin) => {
    const base = asciiName(pin.name);
    let name = base;
    for (let i = 2; used.has(name); i++) name = base + "_" + i;
    used.add(name);
    return { pin, name: identifier(name) };
  });
  const moduleName = identifier(asciiName(def.name));
  const declarations = ports.map(({ pin, name }) => {
    const dir = { in: "input", out: "output", io: "inout" }[pin.dir];
    const width = pin.width > 1 ? " [" + (pin.width - 1) + ":0]" : "";
    return (
      "  " +
      dir +
      width +
      " " +
      name +
      ";" +
      (pin.width == null ? " // 位宽待定" : "")
    );
  });
  return {
    header: [
      "module " + moduleName + "(" + ports.map((p) => p.name).join(", ") + ");",
      ...declarations,
    ].join("\n"),
    ports: ports.map(({ pin, name }) => ({
      port: pin.id,
      identifier: name.trimEnd(),
    })),
  };
}
export function hdlImplementation(def) {
  const { header, ports } = verilogInterface(def);
  return {
    language: "verilog",
    ports,
    source: header + "\n\n" + (def.hdlBody ?? "") + "\nendmodule\n",
  };
}
