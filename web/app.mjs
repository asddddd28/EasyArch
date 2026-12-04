import { initTutorial } from "./tutorial.mjs";
import { verilogInterface } from "./module-design.mjs";
import { diagramSVG, exportDiagram } from "./diagram-export.mjs";
import { initSettings } from "./settings.mjs";
import { arrowShapes, linePatterns, markDefaults, wireDefaults, wireInk } from "./line-style.mjs";
import {
  annotationTypes,
  linkAddress,
  fonts,
  layoutText,
  annotationEnd,
  annotationMarkup,
  annotationBounds,
  selectsAnnotation,
  validAnnotation,
} from "./annotations.mjs";
import {
  selectionBox,
  selectsBounds,
  selectsRoute,
  marqueeMarkup,
} from "./marquee.mjs";
import {
  emptyLibrary,
  importDefinition,
  librarySnapshot,
  reconcile,
  withDefinitions,
} from "./user-library.mjs";
import {
  wireTarget,
  attachTarget,
  connectOverlaps,
  mergeWireJunctions,
  componentsThroughJunctions,
} from "./wiring.mjs";
import {
  grid,
  gridControl,
  snap,
  snapPoint,
  compact,
  orthoPoint,
  endpointRoute,
  slideSegment,
  turnPoint,
  turnTransform,
  pointsAttr,
} from "./geometry.mjs";
import {
  uid,
  pin,
  definition,
  graph,
  node,
  endpoint,
  wire,
  blank,
  defOf,
  boundary,
  junctionNode,
  portOf,
  reaches,
  validate,
  parsePins,
  netlist,
  templates,
  allTemplates,
  architectureTemplates,
  fromTemplate,
  stockDefinition,
  preset,
  adderExample,
  symbolExample,
} from "./model.mjs";
import { editSymbol } from "./symbol-editor.mjs";
import {
  symbolFor,
  instanceSymbol,
  reflection,
  symbolDrawing,
  symbolDisplayHeight,
  leadMarkup,
  pinDrawing,
  pinNameVisible,
} from "./symbols.mjs";
import { icon, esc } from "./icons.mjs";
const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
for (const el of $$("[data-i]")) el.innerHTML = icon(el.dataset.i);
const scene = $("#scene"),
  world = $("#world"),
  board = $("#board"),
  dialog = $("#dialog"),
  menu = $("#menu");
let p = preset(),
  trail = [],
  sel = null,
  edge = null,
  pending = null,
  mode = "select",
  camera = { x: 0, y: 0, z: 1 },
  drag = null;
let routes = new Map(),
  terminals = [],
  suppressDouble = 0;
let groupNodes = new Set(),
  groupWires = new Set(),
  marks = new Set(),
  clipboard = null,
  sketch = [],
  hover = null;
let undo = [],
  redo = [],
  timer,
  submit,
  layout = [],
  points = new Map(),
  dirty = false;
const api = window.__TAURI__?.core ?? window.__TAURI_INTERNALS__;
let file = { path: null, name: null, handle: null, written: false };
let baseline = null,
  restored = false,
  fileBusy = false;
const libraryKey = "easyarc.user-library.v1";
let library = emptyLibrary();
try {
  const data = JSON.parse(localStorage.getItem(libraryKey));
  if (data) library = librarySnapshot(data.roots, data.defs);
} catch {
  notify("无法读取本地用户模块库");
}
const draftKey = "easyarc.studio.v1";
try {
  const last = localStorage.getItem(draftKey);
  if (last) {
    const draft = JSON.parse(last),
      meta = draft._localFile;
    delete draft._localFile;
    p = validate(draft);
    restored = true;
    if (meta) {
      file = {
        path: api ? (meta.path ?? null) : null,
        name: meta.name ?? null,
        handle: null,
        written: !!meta.written,
      };
      baseline = Object.hasOwn(meta, "baseline")
        ? meta.baseline
        : JSON.stringify(p);
    }
    if (!reconcile(p, library))
      notify("已有连接与新版接口冲突，已保留工程内的模块副本");
    dirty = true;
  }
} catch {}
sel = p.root.nodes.find((n) => n.label === "FIFO_0")?.id ?? p.root.nodes[0]?.id;
const owner = () => defOf(p, trail.at(-1)?.def),
  sheet = () => owner()?.body ?? p.root;
const selected = () => sheet().nodes.find((n) => n.id === sel),
  selectedWire = () => sheet().links.find((w) => w.id === edge);
const idKey = (n, s) => JSON.stringify([n, s]);
function notify(msg) {
  $("#toast").textContent = msg;
  $("#toast").style.display = "block";
  clearTimeout(timer);
  timer = setTimeout(() => ($("#toast").style.display = "none"), 2800);
}
function refreshTitle() {
  const title =
    (dirty ? "* " : "") + (file.path ?? file.name ?? p.name) + " — EasyArch";
  if (document.title !== title) {
    document.title = title;
    if (api) api.invoke("project_title", { title }).catch(console.error);
  }
  $("#save").title = file.path
    ? "保存到 " + file.path + " (Ctrl+S)"
    : "保存工程 (Ctrl+S)";
}
function persist() {
  const snapshot = JSON.stringify(p);
  dirty = snapshot !== baseline;
  refreshTitle();
  try {
    const meta = { path: file.path, name: file.name, written: file.written };
    if (dirty) meta.baseline = baseline;
    localStorage.setItem(draftKey, JSON.stringify({ ...p, _localFile: meta }));
    $("#status").textContent = dirty
      ? "有未保存的修改"
      : file.written
        ? "工程已保存"
        : "尚未保存工程";
  } catch {
    $("#status").textContent = "本机草稿未保存";
  }
}
function record(
  before,
  oldLibrary = JSON.stringify(library),
  mergeUndo = false,
) {
  normalizeRoutes();
  const previous = new Map(
    JSON.parse(before).defs.map((d) => [d.id, JSON.stringify(d)]),
  );
  const changed = p.defs.filter(
    (d) => previous.get(d.id) !== JSON.stringify(d),
  );
  const next = librarySnapshot(
    library.roots,
    withDefinitions(p.defs, withDefinitions(library.defs, changed)),
  );
  if (JSON.stringify(next) !== oldLibrary)
    localStorage.setItem(libraryKey, JSON.stringify(next));
  library = next;
  if (!mergeUndo || !undo.length)
    undo.push({ project: before, library: oldLibrary });
  if (undo.length > 80) undo.shift();
  redo = [];
  persist();
}
function edit(fn) {
  const before = JSON.stringify(p),
    oldLibrary = JSON.stringify(library);
  try {
    fn();
    validate(p);
    record(before, oldLibrary);
    render();
  } catch (e) {
    library = JSON.parse(oldLibrary);
    p = JSON.parse(before);
    render();
    throw e;
  }
}
function history(back) {
  cancelGesture();
  groupNodes.clear();
  groupWires.clear();
  marks.clear();
  const from = back ? undo : redo,
    to = back ? redo : undo;
  if (!from.length) return;
  const state = from.at(-1);
  if (JSON.stringify(library) !== state.library)
    localStorage.setItem(libraryKey, state.library);
  to.push({ project: JSON.stringify(p), library: JSON.stringify(library) });
  from.pop();
  p = JSON.parse(state.project);
  library = JSON.parse(state.library);
  while (trail.length && !owner()?.body) trail.pop();
  sel = edge = pending = null;
  groupNodes.clear();
  groupWires.clear();
  marks.clear();
  persist();
  render();
}
function load(
  project,
  source = { path: null, name: null, handle: null, written: false },
) {
  validate(project);
  if (!reconcile(project, library))
    notify("已有连接与新版接口冲突，已保留工程内的模块副本");
  groupNodes.clear();
  groupWires.clear();
  marks.clear();
  clipboard = null;
  p = project;
  file = source;
  trail = [];
  undo = [];
  redo = [];
  sel = p.root.nodes[0]?.id;
  edge = pending = null;
  normalizeRoutes();
  baseline = JSON.stringify(p);
  persist();
  render();
  fit();
}
function dialogBox(title, html, onSubmit, label = "应用") {
  $("#dialog-title").textContent = title;
  $("#fields").innerHTML = html;
  $("#apply").textContent = label;
  $("#error").textContent = "";
  submit = onSubmit;
  dialog.showModal();
}
$("#form").onsubmit = (e) => {
  e.preventDefault();
  try {
    submit();
    dialog.close();
  } catch (err) {
    $("#error").textContent = err.message;
  }
};
$("#cancel").onclick = $("#dismiss").onclick = () => dialog.close();
function popup(x, y, items) {
  menu.replaceChildren();
  menu.hidden = false;
  for (const [name, fn, glyph] of items) {
    const b = document.createElement("button");
    b.textContent = name;
    if (glyph) b.insertAdjacentHTML("afterbegin", icon(glyph));
    b.onclick = () => {
      menu.hidden = true;
      try {
        fn();
      } catch (e) {
        notify(e.message);
      }
    };
    menu.append(b);
  }
  menu.style.left =
    Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 5)) + "px";
  menu.style.top =
    Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 5)) + "px";
}
document.addEventListener("pointerdown", (e) => {
  if (!menu.contains(e.target)) menu.hidden = true;
});
function confirmReplace(fn) {
  if (fileBusy) return;
  if (dirty)
    dialogBox(
      "切换工程",
      "<p>当前草稿将被替换。要保留独立副本，请先保存工程文件。</p>",
      fn,
      "切换",
    );
  else fn();
}
async function rememberPath(path) {
  try {
    await api.invoke("remember_project", { path });
  } catch {
    notify("已关联当前文件，本机未能记录下次启动的位置");
  }
}
const jsonTypes = [
  { description: "EasyArch JSON", accept: { "application/json": [".json"] } },
];
async function openProject() {
  if (fileBusy) return;
  fileBusy = true;
  try {
    if (api) {
      const result = await api.invoke("open_project");
      if (result) {
        const [path, contents] = result;
        load(JSON.parse(contents), {
          path,
          name: null,
          handle: null,
          written: true,
        });
        await rememberPath(path);
      }
    } else if (window.showOpenFilePicker) {
      const [handle] = await window.showOpenFilePicker({ types: jsonTypes });
      load(JSON.parse(await (await handle.getFile()).text()), {
        path: null,
        name: handle.name,
        handle,
        written: true,
      });
    } else $("#picker").click();
  } catch (e) {
    if (e.name !== "AbortError") notify("打开失败 · " + e);
  } finally {
    fileBusy = false;
  }
}
$("#picker").onchange = async (e) => {
  try {
    const selected = e.target.files[0];
    if (selected)
      load(JSON.parse(await selected.text()), {
        path: null,
        name: selected.name,
        handle: null,
        written: true,
      });
  } catch (e) {
    notify("打开失败 · " + e);
  } finally {
    e.target.value = "";
  }
};
function download(name, contents, mime = "application/json") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([contents], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function save(as = false, exporting = false) {
  if (fileBusy) return;
  const snapshot = JSON.stringify(p);
  if (!as && !exporting && file.written && snapshot === baseline) {
    notify("没有新的修改");
    return;
  }
  fileBusy = true;
  try {
    const name =
      p.name.replace(/[<>:"/\\|?*]/g, "_") +
      (exporting ? ".netlist.json" : ".easyarch.json");
    const contents = JSON.stringify(exporting ? netlist(p) : p, null, 2);
    if (exporting) {
      if (api) {
        if (!(await api.invoke("write_json", { name, contents }))) return;
      } else download(name, contents);
      notify("结构网表已导出");
      return;
    }
    let remember = false;
    if (api) {
      const path = await api.invoke("save_project", {
        name,
        contents,
        current: file.path,
        saveAs: as,
      });
      if (!path) return;
      remember = path !== file.path;
      file = { path, name: null, handle: null, written: true };
    } else if (window.showSaveFilePicker) {
      const handle =
        as || !file.handle
          ? await window.showSaveFilePicker({
              suggestedName: file.name ?? name,
              types: jsonTypes,
            })
          : file.handle;
      const stream = await handle.createWritable();
      try {
        await stream.write(contents);
        await stream.close();
      } catch (e) {
        await stream.abort().catch(() => {});
        throw e;
      }
      file = { path: null, name: handle.name, handle, written: true };
    } else {
      const filename = as ? name : (file.name ?? name);
      download(filename, contents);
      file = { path: null, name: filename, handle: null, written: true };
    }
    baseline = snapshot;
    persist();
    notify("工程已保存 · " + (file.path ?? file.name));
    if (remember) await rememberPath(file.path);
  } catch (e) {
    if (e.name !== "AbortError") notify("写入失败 · " + e);
  } finally {
    fileBusy = false;
  }
}
$("#save").onclick = () => save();
$("#export").onclick = (e) => {
  const { left, bottom } = e.currentTarget.getBoundingClientRect();
  popup(left, bottom + 5, [
    ["结构网表（JSON）", () => save(false, true)],
    ...(!board.hidden
      ? [
          ["当前图纸（PNG）", () => saveDiagram("png")],
          ["当前图纸（SVG）", () => saveDiagram("svg")],
          ["当前图纸（PDF）", () => saveDiagram("pdf")],
        ]
      : []),
  ]);
};
async function saveDiagram(format) {
  if (fileBusy || board.hidden) return;
  if (
    !layout.length &&
    !sheet().links.length &&
    !sheet().annotations?.length &&
    !sheet().junctions?.length
  ) {
    notify("当前图纸为空");
    return;
  }
  fileBusy = true;
  try {
    const title = [p.name, owner()?.name].filter(Boolean).join(" - ");
    const name =
      (title.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").slice(0, 140) ||
        "EasyArch") +
      "." +
      format;
    const svg = diagramSVG(board, diagramMarkup(true));
    const file = await exportDiagram(svg, format);
    if (api) {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(",")[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      if (!(await api.invoke("write_diagram", { name, format, data }))) return;
    } else download(name, file, file.type);
    notify("图纸已导出 · " + format.toUpperCase());
  } catch (err) {
    notify("导出失败 · " + err);
  } finally {
    fileBusy = false;
  }
}
$("#files").onclick = (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  popup(r.left, r.bottom + 5, [
    ["新建空白工程", () => confirmReplace(() => load(blank()))],
    ["打开工程文件…", () => confirmReplace(openProject)],
    ["另存为…", () => save(true)],
    ["示例 · 一位全加器", () => confirmReplace(() => load(symbolExample()))],
    [
      "示例 · 处理器执行通路",
      () => confirmReplace(() => load(symbolExample(true))),
    ],
    ["示例 · 采集通道", () => confirmReplace(() => load(preset()))],
    [
      "示例 · 32 位分层加法器",
      () => confirmReplace(() => load(adderExample())),
    ],
  ]);
};
$("#rename").onclick = () =>
  dialogBox(
    "重命名工程",
    '<label>工程名称<input id="new-name" value="' +
      esc(p.name) +
      '" required></label>',
    () => edit(() => (p.name = $("#new-name").value.trim())),
  );
initTutorial(api);
function catalogDefinition(type, id) {
  if (type === "user") return defOf(library, id);
  if (type === "def") return defOf(p, id);
  return fromTemplate(
    allTemplates.find((t) => t[0] === id),
    grid.size,
  );
}
function miniSymbol(type, id, kind) {
  const template = allTemplates.find((t) => t[0] === kind);
  const def =
    type !== "type"
      ? catalogDefinition(type, id)
      : {
          kind,
          shape: "rect",
          pins: (template?.[3] ?? []).map(([name, dir], i) => ({
            id: String(i),
            name,
            dir,
          })),
        };
  const symbol = symbolFor(def);
  return (
    '<svg aria-hidden="true" viewBox="0 0 ' +
    (symbol.width ?? 160) +
    " " +
    (symbol.height ?? 100) +
    '" width="29" height="24" stroke="currentColor" stroke-width="5">' +
    symbolDrawing(symbol) +
    symbol.pins.map(leadMarkup).join("") +
    "</svg>"
  );
}
const catalogStateKey = "easyarc.catalog.collapsed.v1";
let collapsedGroups = new Set();
try {
  const saved = JSON.parse(localStorage.getItem(catalogStateKey));
  if (Array.isArray(saved)) collapsedGroups = new Set(saved);
} catch {}
const collapsedSearchGroups = new Set();
const activeGroups = () =>
  $("#search").value.trim() ? collapsedSearchGroups : collapsedGroups;
function catalog() {
  const q = $("#search").value.trim().toLowerCase();
  const row = (type, id, kind, name, tag) =>
    '<button class="libitem" data-' +
    type +
    '="' +
    esc(id) +
    '" data-kind="' +
    esc(kind) +
    '" title="放置 ' +
    esc(name) +
    '"><span class="symbol">' +
    miniSymbol(type, id, kind) +
    "</span>" +
    esc(name) +
    "<small>" +
    esc(tag) +
    "</small></button>";
  const section = (id, name, rows, extra = "") => {
    const expanded = !activeGroups().has(id);
    return (
      '<div class="group"><button type="button" class="group-toggle" data-group="' +
      id +
      '" aria-controls="catalog-' +
      id +
      '" aria-expanded="' +
      expanded +
      '">' +
      icon("chev", 12) +
      name +
      "</button>" +
      extra +
      '</div><div id="catalog-' +
      id +
      '"' +
      (expanded ? "" : " hidden") +
      ">" +
      rows +
      "</div>"
    );
  };
  let html = "";
  for (const [id, name, items] of [
    ["basic", "基础器件", templates.slice(0, 5)],
    ["functional", "功能器件", templates.slice(5)],
  ]) {
    const rows = items
      .filter((t) => t.join(" ").toLowerCase().includes(q))
      .map(([k, n, t]) => row("type", k, k, n, t));
    if (rows.length) html += section(id, name, rows.join(""));
  }
  const projectRows = [
    ...p.defs
      .filter((d) => !stockDefinition(d) && d.name.toLowerCase().includes(q))
      .map((d) => row("def", d.id, d.kind, d.name, "↗")),
    ...architectureTemplates
      .filter(
        ([k, n, t]) =>
          !p.defs.some((d) => d.kind === k && d.name === n) &&
          (k + n + t).toLowerCase().includes(q),
      )
      .map(([k, n, t]) => row("type", k, k, n, t)),
  ];
  html += section(
    "project",
    "工程模块",
    projectRows.join("") || '<p class="lib-note">暂无匹配的工程模块</p>',
  );
  const users = library.roots
    .map((id) => defOf(library, id))
    .filter((d) => d.name.toLowerCase().includes(q));
  html += section(
    "user",
    "用户模块",
    users.map((d) => row("user", d.id, d.kind, d.name, "")).join("") ||
      '<p class="lib-note">' +
        (q ? "没有匹配的用户模块" : "用 ＋ 新建，也可从工程模块右键加入") +
        "</p>",
    '<button type="button" data-add-user title="新建用户模块" aria-label="新建用户模块">＋</button>',
  );
  $("#catalog").innerHTML = html;
}
$("#search").oninput = () => {
  collapsedSearchGroups.clear();
  catalog();
};
function position() {
  return {
    x: (scene.clientWidth / 2 - camera.x) / camera.z - 80,
    y: (scene.clientHeight / 2 - camera.y) / camera.z - 50,
  };
}
function place(defId, type, pos) {
  if (owner()?.designMode === "hdl") return;
  const atCenter = !pos;
  pos ??= position();
  pos = { x: snap(pos.x), y: snap(pos.y) };
  groupNodes.clear();
  groupWires.clear();
  marks.clear();
  pending = null;
  const t = allTemplates.find((a) => a[0] === type);
  if (
    defId &&
    owner() &&
    reaches({ defs: withDefinitions(library.defs, p.defs) }, defId, owner().id)
  ) {
    notify("当前模块不能引用自身或其上层定义");
    return;
  }
  let created;
  edit(() => {
    if (defId && !defOf(p, defId) && library.roots.includes(defId))
      importDefinition(p, library, defId);
    let d = defOf(p, defId);
    if (!d) {
      d = fromTemplate(t, grid.size);
      p.defs.push(d);
    }
    while (
      atCenter &&
      sheet().nodes.some((n) => n.x === pos.x && n.y === pos.y)
    ) {
      pos = { x: pos.x + 32, y: pos.y + 32 };
    }
    const base = t?.[2] ?? d.name;
    let i = 1;
    while (sheet().nodes.some((n) => n.label === base + "_" + i)) i++;
    created = node(d, base + "_" + i, pos.x, pos.y);
    sheet().nodes.push(created);
    connectPlacement(new Set([created.id]));
    sel = created.id;
    edge = pending = null;
  });
  if (type === "module") editNode();
}
const catalogView = $("#catalog");
let placing = null,
  suppressCatalogClick = false;
catalogView.onpointerdown = (e) => {
  const button = e.target.closest(".libitem");
  if (owner()?.designMode === "hdl" || e.button !== 0 || !button) return;
  placing = { button, start: [e.clientX, e.clientY], id: e.pointerId };
  button.setPointerCapture(e.pointerId);
};
catalogView.onpointermove = (e) => {
  if (!placing || e.pointerId !== placing.id) return;
  const op = placing;
  if (
    !op.ghost &&
    Math.hypot(e.clientX - op.start[0], e.clientY - op.start[1]) < 5
  )
    return;
  if (!op.ghost) {
    op.ghost = document.createElement("div");
    op.ghost.className = "placement-ghost";
    op.ghost.innerHTML = op.button.innerHTML;
    document.body.append(op.ghost);
  }
  op.ghost.style.transform =
    "translate(" + e.clientX + "px," + e.clientY + "px)";
};
function releasePlacement(e, drop) {
  if (!placing) return;
  const { ghost, button } = placing;
  placing = null;
  if (!ghost) return;
  ghost.remove();
  suppressCatalogClick = true;
  setTimeout(() => (suppressCatalogClick = false), 0);
  if (
    drop &&
    document.elementFromPoint(e.clientX, e.clientY)?.closest("#scene")
  ) {
    const q = toWorld(local(e));
    place(button.dataset.user ?? button.dataset.def, button.dataset.type, {
      x: q.x - 80,
      y: q.y - 48,
    });
  }
}
catalogView.onpointerup = (e) => releasePlacement(e, true);
catalogView.onpointercancel = (e) => releasePlacement(e, false);
catalogView.onkeydown = (e) => {
  if (
    [" ", "Enter"].includes(e.key) &&
    e.target.closest(".group-toggle, [data-add-user]")
  )
    e.stopPropagation();
};
catalogView.onclick = (e) => {
  const toggle = e.target.closest(".group-toggle");
  if (toggle) {
    const id = toggle.dataset.group,
      groups = activeGroups();
    const expanded = groups.delete(id);
    if (!expanded) groups.add(id);
    toggle.setAttribute("aria-expanded", String(expanded));
    document.getElementById(toggle.getAttribute("aria-controls")).hidden =
      !expanded;
    if (groups === collapsedGroups) {
      try {
        localStorage.setItem(catalogStateKey, JSON.stringify([...groups]));
      } catch {}
    }
    return;
  }
  const b = e.target.closest(".libitem");
  if (e.target.closest("[data-add-user]")) {
    const d = definition("新模块");
    d.presetGrid = grid.size;
    editDefinition(d, null, true);
  } else if (b && !suppressCatalogClick)
    place(b.dataset.user ?? b.dataset.def, b.dataset.type);
};
function saveToLibrary(d) {
  library = librarySnapshot(
    [...library.roots, d.id],
    withDefinitions(library.defs, withDefinitions(p.defs, [d])),
  );
}
function inspectDefinition(d, symbol) {
  const pinsById = new Map(d.pins.map((s) => [s.id, s]));
  const spec = symbolFor(d);
  const content = symbol
    ? '<svg role="img" class="module-preview schematic-body" viewBox="-16 -16 ' +
      ((spec.width ?? 160) + 32) +
      " " +
      (symbolDisplayHeight(spec) + 32) +
      '"><g transform="scale(1 ' + symbolDisplayHeight(spec) / (spec.height ?? 100) + ')">' +
      symbolDrawing(spec) +
      spec.pins
        .map(
          (a) => '<g class="preview-pin">' + pinDrawing(a, pinsById.get(a.port), spec) + '</g>',
        )
        .join("") +
      "</g></svg>"
    : '<div class="section-label">引脚接口</div>' +
      (d.pins
        .map(
          (s) =>
            '<div class="portrow"><em>' +
            esc(s.dir) +
            "</em><code>" +
            esc(s.name) +
            "</code><small>" +
            (s.width ?? "?") +
            " bit</small></div>",
        )
        .join("") || "<p>尚无引脚</p>") +
      (d.notes ? '<p class="note">' + esc(d.notes) + "</p>" : "");
  dialogBox(
    d.name + " · " + (symbol ? "符号" : "属性"),
    content,
    () => {},
    "关闭",
  );
}
catalogView.oncontextmenu = (e) => {
  const b = e.target.closest(".libitem");
  if (!b) return;
  e.preventDefault();
  const type = b.hasAttribute("data-user")
    ? "user"
    : b.hasAttribute("data-def")
      ? "def"
      : "type";
  const d = catalogDefinition(type, b.dataset[type]);
  const actions = [
    ["查看属性", () => inspectDefinition(d, false)],
    ["查看符号", () => inspectDefinition(d, true)],
  ];
  if (type === "user") {
    actions.push(
      ["编辑属性与接口", () => editDefinition(d, null, false)],
      [
        "编辑符号与引脚位置",
        () =>
          editSymbol(d, (symbol) =>
            edit(() => {
              const target = defOf(p, d.id) ?? defOf(library, d.id);
              target.symbol = symbol;
            }),
          ),
      ],
      [
        "从用户库移除",
        () =>
          dialogBox(
            "移除用户模块",
            "<p>从用户库移除「" +
              esc(d.name) +
              "」？已放置的实例和连线将保留在工程中。</p>",
            () =>
              edit(() => {
                library.roots = library.roots.filter((id) => id !== d.id);
              }),
            "移除",
          ),
      ],
    );
  } else if (!library.roots.includes(d.id)) {
    actions.push(["加入用户模块库", () => edit(() => saveToLibrary(d))]);
  }
  popup(e.clientX, e.clientY, actions);
};
function enter() {
  const n = selected();
  if (!n) return;
  const d = defOf(p, n.def);
  cancelGesture();
  mode = "select";
  if (!d.body) edit(() => (d.body = graph()));
  trail.push({ def: d.id, label: n.label, instance: n.id, camera: { ...camera } });
  sel = edge = pending = null;
  groupNodes.clear();
  groupWires.clear();
  marks.clear();
  render();
  fit();
}
function independent() {
  const n = selected();
  if (!n) return;
  edit(() => {
    const d = structuredClone(defOf(p, n.def));
    d.id = uid();
    d.name += " 副本";
    p.defs.push(d);
    n.def = d.id;
  });
}
function chosenNodes() {
  return new Set([...groupNodes, ...(sel ? [sel] : [])]);
}
function chosenWires() {
  return new Set([...groupWires, ...(edge ? [edge] : [])]);
}
function clearSelection() {
  sel = edge = null;
  groupNodes.clear();
  groupWires.clear();
  marks.clear();
}
function pick(id, isWire, add) {
  const nodes = chosenNodes(),
    wires = chosenWires(),
    set = isWire ? wires : nodes;
  if (!add && !set.has(id)) {
    marks.clear();
    nodes.clear();
    wires.clear();
  }
  if (add && set.has(id)) set.delete(id);
  else set.add(id);
  groupNodes = nodes;
  groupWires = wires;
  sel = !isWire && set.has(id) ? id : null;
  edge = isWire && set.has(id) ? id : null;
}
function remove() {
  const ids = chosenNodes();
  const nodes = new Set(
      sheet()
        .nodes.filter((n) => ids.has(n.id))
        .map((n) => n.id),
    ),
    wires = chosenWires();
  if (!nodes.size && !wires.size && !marks.size) return;
  edit(() => {
    const g = sheet();
    if (g.annotations)
      g.annotations = g.annotations.filter((m) => !marks.has(m.id));
    g.nodes = g.nodes.filter((n) => !nodes.has(n.id));
    g.links = g.links.filter(
      (w) => !wires.has(w.id) && !nodes.has(w.a.node) && !nodes.has(w.b.node),
    );
    if (g.junctions) {
      const used = new Set(
        g.links
          .flatMap((w) => [w.a, w.b])
          .filter((e) => e.node === junctionNode)
          .map((e) => e.port),
      );
      g.junctions = g.junctions.filter((j) => used.has(j.id));
    }
    clearSelection();
    pending = null;
  });
}
function attachedSelection(g, ids, explicit = new Set()) {
  const included = new Set(explicit),
    joints = new Set();
  for (const comp of componentsThroughJunctions(g, visualNode)) {
    if (comp.nodes.size && [...comp.nodes].every((id) => ids.has(id)))
      for (const w of comp.links) included.add(w.id);
  }
  const links = g.links.filter((w) => included.has(w.id));
  for (const w of links)
    for (const e of [w.a, w.b]) if (e.node === junctionNode) joints.add(e.port);
  return {
    links,
    junctions: (g.junctions ?? []).filter((j) => joints.has(j.id)),
  };
}
function copySelection() {
  const ids = chosenNodes(),
    wires = chosenWires(),
    g = sheet();
  if (!g.nodes.some((n) => ids.has(n.id)) && !wires.size && !marks.size) return;
  const required = new Set();
  function include(id) {
    if (required.has(id)) return;
    required.add(id);
    for (const child of defOf(p, id)?.body?.nodes ?? []) include(child.def);
  }
  for (const n of g.nodes) if (ids.has(n.id)) include(n.def);
  clipboard = structuredClone({
    defs: p.defs.filter((d) => required.has(d.id)),
    scope: owner()?.id ?? null,
    annotations: (g.annotations ?? []).filter((m) => marks.has(m.id)),
    nodes: g.nodes.filter((n) => ids.has(n.id)),
    ...attachedSelection(g, ids, wires),
  });
}
function pasteSelection() {
  if (!clipboard) return;
  if (owner() && clipboard.nodes.some((n) => reaches(p, n.def, owner().id))) {
    notify("粘贴会形成循环引用");
    return;
  }
  const g = sheet(),
    map = new Map(),
    offset = grid.size * 2;
  const copied = structuredClone(clipboard);
  edit(() => {
    clearSelection();
    for (const d of copied.defs) if (!defOf(p, d.id)) p.defs.push(d);
    for (const n of copied.nodes) {
      map.set(n.id, uid());
      n.id = map.get(n.id);
      const base = n.label;
      let i = 2;
      while (g.nodes.some((v) => v.label === n.label))
        n.label = base + "_" + i++;
      n.x += offset;
      n.y += offset;
      g.nodes.push(n);
      groupNodes.add(n.id);
      sel = n.id;
    }
    for (const m of copied.annotations) {
      m.id = uid();
      m.a = m.a.map((v) => v + offset);
      m.b = m.b.map((v) => v + offset);
      (g.annotations ??= []).push(m);
      marks.add(m.id);
    }
    const joints = new Map();
    for (const j of copied.junctions) {
      const id = uid();
      joints.set(j.id, id);
      j.id = id;
      j.x += offset;
      j.y += offset;
      (g.junctions ??= []).push(j);
    }
    for (const w of copied.links) {
      if (
        ![w.a, w.b].every(
          (e) =>
            (e.node === junctionNode && joints.has(e.port)) ||
            map.has(e.node) ||
            (clipboard.scope === (owner()?.id ?? null) &&
              portOf(p, g, owner(), e)),
        )
      )
        continue;
      for (const e of [w.a, w.b]) {
        if (e.node === junctionNode) e.port = joints.get(e.port);
        else e.node = map.get(e.node) ?? e.node;
      }
      w.id = uid();
      if (w.route) w.route = w.route.map(([x, y]) => [x + offset, y + offset]);
      g.links.push(w);
      groupWires.add(w.id);
    }
    connectPlacement(groupNodes, groupWires);
  });
  copySelection();
}
function transformSelection(operation) {
  const ids = chosenNodes();
  const selectedMarks = (sheet().annotations ?? []).filter((m) =>
    marks.has(m.id),
  );
  const items = layout.filter((it) => ids.has(it.n.id));
  const bounds = [...items, ...selectedMarks.map(annotationBounds)];
  const rotate = operation === "rotate", horizontal = operation === "horizontal";
  const explicitWires = rotate ? new Set() : chosenWires();
  const network = attachedSelection(sheet(), ids, explicitWires);
  for (const w of network.links)
    if (explicitWires.has(w.id))
      for (const [x, y] of routeOf(w)) bounds.push({ x, y, w: 0, h: 0 });
  if (!bounds.length) return;
  const cx =
    (Math.min(...bounds.map((o) => o.x)) +
      Math.max(...bounds.map((o) => o.x + o.w))) /
    2;
  const cy =
    (Math.min(...bounds.map((o) => o.y)) +
      Math.max(...bounds.map((o) => o.y + o.h))) /
    2;
  const transformPoint = rotate ? (x, y) => [cx - (y - cy), cy + (x - cx)] :
    reflection(horizontal, 2 * (horizontal ? cx : cy));
  edit(() => {
    for (const m of selectedMarks) {
      if (m.kind === "image") {
        if (rotate) m.angle = ((m.angle ?? 0) + 90) % 360;
        else {
          const key = horizontal !== Boolean((m.angle ?? 0) % 180) ? "flipH" : "flipV";
          m[key] = !m[key];
        }
      }
      if (m.kind === "text")
        m.angle = rotate ? ((m.angle ?? 0) + 90) % 360 : (360 - (m.angle ?? 0)) % 360;
      m.a = transformPoint(...m.a);
      m.b = transformPoint(...m.b);
    }
    for (const w of network.links) w.route = routeOf(w).map((pt) => transformPoint(...pt));
    for (const j of network.junctions) [j.x, j.y] = transformPoint(j.x, j.y);
    for (const it of items) {
      const target = it.placement ?? it.n;
      [target.x, target.y] = transformPoint(
        it.x + (horizontal ? it.w : 0), it.y + (horizontal ? 0 : it.h),
      );
      if (rotate) target.rotation = (it.angle + 90) % 360;
      else {
        const key = horizontal !== Boolean(it.angle % 180) ? "flipH" : "flipV";
        if (target[key]) delete target[key];
        else target[key] = true;
      }
    }
    // A mirrored pin may cross its previous lead. Keep that crossing electrically separate.
    if (rotate) connectPlacement(ids, network.links.map((w) => w.id));
  });
}
function pinRow(s, symbol) {
  return (
    '<div class="pin-edit" data-id="' +
    esc(s.id) +
    '"><input aria-label="引脚名" value="' +
    esc(s.name) +
    '" required><select aria-label="方向">' +
    ["in", "out", "io"]
      .map(
        (d) =>
          "<option " + (s.dir === d ? "selected" : "") + ">" + d + "</option>",
      )
      .join("") +
    '</select><input aria-label="位宽" type="number" min="1" max="4096" placeholder="未知" value="' +
    (s.width ?? "") +
    '"><label class="visibility"><input type="checkbox" aria-label="显示引脚名" ' +
    (pinNameVisible(s, symbol) ? "checked" : "") +
    '>显示</label><button type="button" title="删除引脚">×</button></div>'
  );
}
function openSymbol() {
  const n = selected();
  if (!n) return;
  editSymbol(defOf(p, n.def), (symbol) =>
    edit(() => (defOf(p, n.def).symbol = symbol)),
  );
}
function editNode() {
  const n = selected();
  if (!n) return;
  editDefinition(defOf(p, n.def), n, false);
}
function editDefinition(d, n, isNew) {
  const symbol = symbolFor(d);
  dialogBox(
    n ? "编辑模块" : isNew ? "新建用户模块" : "编辑模块接口",
    (n
      ? '<label>实例名称<input id="inst" required value="' +
        esc(n.label) +
        '"></label><label class="visibility"><input id="show-instance-name" type="checkbox" ' +
        (n.showName !== false ? "checked" : "") +
        ">显示实例名称</label>"
      : "") +
      '<label>共享定义名称<input required id="defname" value="' +
      esc(d.name) +
      '"></label><div class="section-label">接口 · 名称 / 方向 / 位宽</div><div id="pinrows">' +
      d.pins.map((s) => pinRow(s, symbol)).join("") +
      '</div><button type="button" class="action" id="addpin">＋ 添加引脚</button><label>批量追加引脚<textarea id="bulk" placeholder="in data[15:0]&#10;out valid[0:0]"></textarea></label><label>内部逻辑 / 约束说明<textarea id="notes">' +
      esc(d.notes) +
      "</textarea></label>",
    () => {
      const pins = $$("#pinrows .pin-edit")
        .map((r) => {
          const s = pin(
            r.children[0].value.trim(),
            r.children[1].value,
            r.children[2].value ? Number(r.children[2].value) : null,
            r.dataset.id,
          );
          const visible = r.querySelector('[type="checkbox"]').checked;
          // Preserve explicit overrides and let untouched defaults follow the symbol.
          if (
            visible !== symbol.showNames ||
            d.pins.find((p) => p.id === s.id)?.showName !== undefined
          )
            s.showName = visible;
          return s;
        })
        .concat(parsePins($("#bulk").value));
      if (new Set(pins.map((s) => s.name)).size !== pins.length)
        throw Error("引脚名称必须唯一。");
      edit(() => {
        const target = isNew
          ? structuredClone(d)
          : (defOf(p, d.id) ?? defOf(library, d.id));
        if (n) {
          const inst = sheet().nodes.find((i) => i.id === n.id);
          inst.label = $("#inst").value.trim();
          inst.showName = $("#show-instance-name").checked;
        }
        target.name = $("#defname").value.trim();
        if (target.symbol)
          target.symbol.pins = target.symbol.pins.filter((a) =>
            pins.some((s) => s.id === a.port),
          );
        target.notes = $("#notes").value;
        target.pins = pins;
        if (isNew) saveToLibrary(target);
        for (const [g, scope] of [
          [p.root, null],
          ...p.defs.filter((k) => k.body).map((k) => [k.body, k]),
        ])
          for (const w of g.links)
            for (const e of [w.a, w.b])
              if (!portOf(p, g, scope, e))
                throw Error("该引脚仍有连接。先移除对应连线，再删除引脚。");
      });
    },
  );
  $("#addpin").onclick = () =>
    $("#pinrows").insertAdjacentHTML(
      "beforeend",
      pinRow(pin("", "in"), symbol),
    );
  $("#pinrows").onclick = (e) => {
    if (e.target.tagName === "BUTTON") e.target.parentNode.remove();
  };
}
function slice(w) {
  const range = (e) => e.range?.join(":") ?? "";
  dialogBox(
    "编辑总线切片",
    '<p class="hint">留空表示整个端口。按高位到低位填写，例如 7:4，单个位可填写 3。</p>' +
      [w.a, w.b]
        .map(
          (e, i) =>
            "<label>端点 " +
            (i + 1) +
            " · " +
            esc(portOf(p, sheet(), owner(), e).name) +
            '<input class="slice" value="' +
            range(e) +
            '"></label>',
        )
        .join(""),
    () => {
      const ranges = $$(".slice").map((el) => {
        const v = el.value.trim();
        if (!v) return null;
        const m = /^(\d+)(?::(\d+))?$/.exec(v);
        if (!m) throw Error("切片格式示例：7:4");
        return [+m[1], +(m[2] ?? m[1])];
      });
      edit(() => {
        const target = sheet().links.find((x) => x.id === w.id);
        target.a.range = ranges[0];
        target.b.range = ranges[1];
      });
    },
  );
}
function insertImage(at) {
  const target = sheet(), picker = $("#image-picker");
  picker.value = "";
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file) return;
    try {
      if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024)
        throw Error("请选择 8 MiB 以内的 PNG、JPEG 或 WebP 图片。");
      const src = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(Error("无法读取图片。"));
        reader.readAsDataURL(file);
      });
      const img = new Image();
      img.src = src;
      await img.decode();
      if (sheet() !== target) return;
      const scale = Math.min(1, 320 / Math.max(img.naturalWidth, img.naturalHeight));
      const image = { id: uid(), kind: "image", name: file.name, src, a: at,
        b: [at[0] + img.naturalWidth * scale, at[1] + img.naturalHeight * scale] };
      edit(() => {
        (target.annotations ??= []).push(image);
        clearSelection();
        marks.add(image.id);
      });
    } catch (err) { notify("插入图片失败：" + err.message); }
  };
  picker.click();
}
function resizeImage(m) {
  const { x, y, w, h } = annotationBounds(m);
  dialogBox("图片尺寸", `<label>显示宽度（等比缩放）<input id="image-width" type="number" min="1" max="65536" step="any" required value="${w}"></label>`, () => {
    const width = $("#image-width").valueAsNumber;
    edit(() => { m.a = [x, y]; m.b = [x + width, y + width * h / w]; });
  });
}
async function openMarkLink(mark) {
  const url = linkAddress(mark?.url);
  if (!url) return;
  try {
    if (url.startsWith("file:")) {
      if (!api) return notify("请在 EasyArch 桌面版中打开本地文件链接。");
      await api.invoke("open_file_link", { url });
    } else if (api) await api.invoke("open_web_link", { url });
    else window.open(url, "_blank", "noopener,noreferrer");
  } catch (err) {
    notify("无法打开链接：" + err);
  }
}
function editText(m, creating = false) {
  const link = m.url !== undefined;
  dialogBox(
    (creating ? "插入" : "编辑") + (link ? "超链接" : "文字"),
    `<label>${link ? "显示文字（留空使用文件名或网址）" : "文字内容"}<textarea id="mark-content" ${link ? "" : "required"} maxlength="4096">` +
      esc(m.text) +
      "</textarea></label>" +
      `<label>链接地址<input id="mark-url" type="text" maxlength="4096" placeholder="网址或本地文件的完整路径" value="${esc(m.url ?? "")}" ${creating && link ? "required" : ""}></label>` +
      (api ? '<button type="button" id="mark-pick-file">选择本地文件…</button>' : "") +
      '<label>字体<select id="mark-font">' +
      [...new Set([...fonts, m.font])]
        .map(
          (f) =>
            "<option " +
            (f === m.font ? "selected" : "") +
            ">" +
            esc(f) +
            "</option>",
        )
        .join("") +
      "</select></label>" +
      '<label>字号<input type="number" id="mark-size" min="4" max="160" required value="' +
      m.size +
      '"></label>' +
      '<label>颜色<input type="color" id="mark-color" value="' +
      esc(m.color) +
      '"></label>',
    () => {
      const next = {
        ...m,
        text: $("#mark-content").value,
        font: $("#mark-font").value,
        size: +$("#mark-size").value,
        color: $("#mark-color").value,
      };
      const address = $("#mark-url").value.trim();
      if (address) {
        next.url = linkAddress(address);
        if (!next.url) throw Error("请输入 HTTP(S) 网址、本地文件的完整路径或 file:/// 地址。");
      } else delete next.url;
      if (!next.text.trim()) next.text = next.url?.startsWith("file:")
        ? decodeURIComponent(new URL(next.url).pathname.split("/").pop()) : next.url ?? "";
      if (!next.text) throw Error("请输入文字内容");
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.font = next.size + "px " + JSON.stringify(next.font);
      const placed = layoutText(next, (line) => ctx.measureText(line).width);
      edit(() => {
        if (creating) (sheet().annotations ??= []).push(placed);
        else sheet().annotations[sheet().annotations.findIndex((a) => a.id === m.id)] = placed;
        clearSelection();
        marks.add(m.id);
        mode = "select";
      });
    },
  );
  $("#mark-content").focus();
  if (api) $("#mark-pick-file").onclick = async () => {
    const input = $("#mark-url");
    try {
      const path = await api.invoke("pick_link_file");
      if (path && input.isConnected) input.value = path;
    } catch (err) { $("#error").textContent = String(err); }
  };
}
function editLineStyle(item, isWire) {
  const defaults = isWire ? wireDefaults() : markDefaults;
  const style = item.style ?? {};
  let reset = false;
  function select(label, key, options, fallback) {
    return `<label>${label}<select id="style-${key}">` +
      Object.entries(options).map(([value, text]) =>
        `<option value="${value}" ${value === (style[key] ?? fallback) ? "selected" : ""}>${text}</option>`
      ).join("") + "</select></label>";
  }
  const arrowField = (side, key) => {
    const e = item[side];
    const node = sheet().nodes.find((n) => n.id === e.node);
    const pin = portOf(p, sheet(), owner(), e);
    const name = [node?.label, pin?.name].filter(Boolean).join(" · ");
    return select(`端点 ${side.toUpperCase()} 箭头 · ${esc(name)}`, key, arrowShapes, "none");
  };
  dialogBox(isWire ? "导线属性" : "标记样式",
    `<label>线条颜色<input id="style-color" type="color" value="${style.color ?? defaults.color}"></label>
     <label>线宽（画布单位）<input id="style-width" type="number" min="0.5" max="12" step="any" required value="${style.width ?? defaults.width}"></label>` +
    (isWire ? select("线形", "pattern", linePatterns, "solid") +
      arrowField("a", "startArrow") + arrowField("b", "endArrow") : "") +
    '<button type="button" id="style-reset">恢复默认样式</button>',
    () => {
      const next = {};
      const color = $("#style-color").value;
      const width = $("#style-width").valueAsNumber;
      if (color !== defaults.color || (!reset && style.color !== undefined)) next.color = color;
      if (width !== defaults.width || (!reset && style.width !== undefined)) next.width = width;
      if (isWire) {
        for (const [key, fallback] of [["pattern", "solid"], ["startArrow", "none"], ["endArrow", "none"]]) {
          const value = $("#style-" + key).value;
          if (value !== fallback) next[key] = value;
        }
      }
      if (JSON.stringify(next) === JSON.stringify(style)) return;
      edit(() => {
        if (Object.keys(next).length) item.style = next;
        else delete item.style;
      });
    });
  $("#style-reset").onclick = () => {
    reset = true;
    $("#style-color").value = defaults.color;
    $("#style-width").value = defaults.width;
    if (isWire) {
      $("#style-pattern").value = "solid";
      $("#style-startArrow").value = $("#style-endArrow").value = "none";
    }
  };
}
function selectedMark() {
  if (marks.size !== 1 || chosenNodes().size || chosenWires().size) return null;
  return sheet().annotations?.find((a) => marks.has(a.id));
}
function selectedText() {
  const mark = selectedMark();
  return mark?.kind === "text" ? mark : null;
}
function inspector() {
  const scope = owner(),
    hdl = scope?.designMode === "hdl";
  const iface = layout.find(
    (it) => it.bound && it.n.id === sel && it.owner === scope,
  );
  const n = selected(),
    d = n && defOf(p, n.def),
    w = selectedWire(),
    el = $("#properties");
  const act = (id, i, s) =>
    '<button class="action" data-act="' +
    id +
    '">' +
    icon(i, 15) +
    s +
    "</button>";
  const kv = (k, v) =>
    '<div class="kv"><span>' +
    k +
    "</span><strong>" +
    esc(v) +
    "</strong></div>";
  const nodeCount = chosenNodes().size,
    wireCount = chosenWires().size;
  if (hdl) {
    el.innerHTML =
      '<div class="identity"><div class="idhead">VERILOG</div><strong>' +
      esc(scope.name) +
      "</strong></div>" +
      kv("当前设计约束", "HDL") +
      kv("模块端口", scope.pins.length) +
      '<p class="note">接口声明随模块属性更新。引脚改名后，请同步修改代码中的引用。</p>';
  } else if (nodeCount + wireCount > 1 || marks.size) {
    el.innerHTML =
      '<div class="section-label">当前选择</div>' +
      kv("模块实例", nodeCount) +
      kv("信号连接", wireCount) +
      (marks.size ? kv("图形标记", marks.size) : "") +
      (selectedText()?.url ? act("openLink", "link", "打开链接") + act("text", "edit", "编辑超链接") :
        selectedText() ? act("text", "text", "编辑文字与样式") :
        selectedMark()?.kind === "image" ? act("resizeImage", "image", "图片尺寸") :
        selectedMark() ? act("markStyle", "edit", "标记样式") : "") +
      act("remove", "trash", "删除所选对象");
  } else if (iface) {
    const pin = iface.d.pins[0];
    el.innerHTML =
      '<div class="identity"><div class="idhead">PORT</div><strong>' +
      esc(pin.name) +
      "</strong></div>" +
      kv("方向", { in: "输入", out: "输出", io: "双向" }[pin.dir]) +
      kv("位宽", pin.width ?? "待定") +
      '<p class="note">拖动端口可调整位置。名称、方向、位宽及增删由模块接口管理。</p>';
  } else if (n) {
    el.innerHTML =
      '<div class="identity"><div class="idhead">' +
      icon(d.kind, 19) +
      " " +
      esc(d.kind.toUpperCase()) +
      "</div><strong>" +
      esc(n.label) +
      "</strong><small>" +
      esc(d.name) +
      '</small></div><div class="section-label">实例属性</div>' +
      kv("层级", d.body ? "含内部设计" : "黑盒模块") +
      kv("位置", Math.round(n.x) + " , " + Math.round(n.y)) +
      '<div class="section-label">引脚接口 <span>' +
      d.pins.length +
      "</span></div>" +
      d.pins
        .map(
          (s) =>
            '<div class="portrow"><em class="' +
            s.dir +
            '">' +
            s.dir.toUpperCase() +
            "</em><code>" +
            esc(s.name) +
            "</code><small>" +
            (s.width ?? "?") +
            " bit</small></div>",
        )
        .join("") +
      act("edit", "settings", "编辑模块与接口") +
      act("symbol", "edit", "编辑符号与引脚位置") +
      act("enter", "layers", "进入模块内部") +
      (d.notes
        ? '<div class="section-label">内部约束</div><div class="note">' +
          esc(d.notes) +
          "</div>"
        : "");
  } else if (w) {
    const desc = (e) =>
      (e.node === junctionNode
        ? "导线"
        : (sheet().nodes.find((n) => n.id === e.node)?.label ?? "边界接口")) +
      " · " +
      portOf(p, sheet(), owner(), e).name +
      (e.range ? "[" + e.range.join(":") + "]" : "");
    el.innerHTML =
      '<div class="identity"><div class="idhead">' +
      icon("wire") +
      " WIRE</div><strong>信号连接</strong></div>" +
      kv("端点 A", desc(w.a)) +
      kv("端点 B", desc(w.b)) +
      act("wireStyle", "settings", "导线属性") +
      act("slice", "edit", "编辑总线切片") +
      act("remove", "trash", "删除连线");
  } else {
    el.innerHTML =
      '<div class="identity"><div class="idhead">' +
      icon("layers") +
      " SHEET</div><strong>" +
      esc(owner()?.name ?? "顶层架构") +
      "</strong></div>" +
      kv("模块实例", sheet().nodes.length) +
      kv("信号连接", sheet().links.length) +
      '<p class="note">选择模块或连线可查看属性。双击画布空白处可创建模块。</p>';
  }
  if (scope)
    el.insertAdjacentHTML(
      "beforeend",
      '<div class="section-label">内部设计</div>' +
        act("interface", "settings", "模块接口属性") +
        act(
          "designMode",
          hdl ? "layers" : "edit",
          hdl ? "切换至 Diagram 设计" : "切换至 HDL 设计",
        ),
    );
}
$("#properties").onclick = (e) => {
  const a = e.target.closest("[data-act]")?.dataset.act;
  if (a)
    ({
      interface: () => editDefinition(owner(), null, false),
      designMode: switchDesignMode,
      text: () => editText(selectedText()),
      openLink: () => openMarkLink(selectedText()),
      resizeImage: () => resizeImage(selectedMark()),
      markStyle: () => editLineStyle(selectedMark(), false),
      wireStyle: () => editLineStyle(selectedWire(), true),
      edit: editNode,
      symbol: openSymbol,
      enter,
      remove,
      slice: () => slice(selectedWire()),
    })[a]();
};
const hdlCode = $("#hdl-code");
let editingHdl = false;
function switchDesignMode() {
  const d = owner();
  if (!d) return;
  cancelGesture();
  clearSelection();
  mode = "select";
  edit(() => {
    d.designMode = d.designMode === "hdl" ? "diagram" : "hdl";
  });
  if (d.designMode === "hdl") hdlCode.focus();
  else fit();
}
hdlCode.onblur = () => {
  editingHdl = false;
};
hdlCode.oninput = () => {
  const d = owner();
  if (d?.designMode !== "hdl" || (d.hdlBody ?? "") === hdlCode.value) return;
  const before = JSON.stringify(p);
  d.hdlBody = hdlCode.value;
  record(before, JSON.stringify(library), editingHdl);
  editingHdl = true;
  $("#undo").disabled = false;
  $("#redo").disabled = true;
};
hdlCode.onkeydown = (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
    e.preventDefault();
    save(e.shiftKey);
  }
};
function render() {
  const d = owner(),
    hdl = d?.designMode === "hdl";
  board.hidden = hdl;
  $("#hdl-editor").hidden = !hdl;
  $("#canvas-grid").hidden = hdl;
  if (hdl) {
    $("#hdl-header").textContent = verilogInterface(d).header;
    if (hdlCode.value !== (d.hdlBody ?? "")) hdlCode.value = d.hdlBody ?? "";
  }
  catalog();
  if (!hdl) draw();
  inspector();
  $("#title").textContent = p.name;
  $("#counts").textContent = hdl
    ? "Verilog  /  " + d.pins.length + " 个端口"
    : sheet().nodes.length + " 个模块  /  " + sheet().links.length + " 条连接";
  $("#sheet").textContent = owner()?.name ?? "TOP LEVEL";
  $("#crumb").innerHTML =
    '<button data-level="0">' +
    icon("tree", 15) +
    " 顶层架构</button>" +
    trail
      .map(
        (t, i) =>
          icon("chev", 12) +
          '<button data-level="' +
          (i + 1) +
          '">' +
          esc(t.label) +
          "</button>",
      )
      .join("");
  $("#undo").disabled = !undo.length;
  $("#redo").disabled = !redo.length;
}
function returnToLevel(level) {
  const frame = trail[level];
  if (!frame) return;
  cancelGesture();
  mode = "select";
  pending = null;
  trail = trail.slice(0, level);
  clearSelection();
  sel = sheet().nodes.find((n) => n.id === frame.instance)?.id ?? null;
  camera = { ...frame.camera };
  render();
  transform();
}
$("#crumb").onclick = (e) => {
  const b = e.target.closest("button");
  if (b) returnToLevel(+b.dataset.level);
};
$("#undo").onclick = () => history(true);
$("#redo").onclick = () => history(false);
const W = 160;
let boundaryIds = new Map();
function visualNode(e) {
  return e.node === boundary ? boundaryIds.get(e.port) : e.node;
}
function buildLayout() {
  const g = sheet(),
    o = owner();
  points = new Map();
  layout = g.nodes.map((n) => ({ n, d: defOf(p, n.def), x: n.x, y: n.y }));
  boundaryIds = new Map();
  if (o) {
    const placements = new Map(
      (g.interfacePorts ?? []).map((v) => [v.port, v]),
    );
    const ids = new Set(g.nodes.map((n) => n.id));
    for (const pin of o.pins) {
      const placement = placements.get(pin.id);
      if (!placement) continue;
      let id = idKey(boundary, pin.id);
      while (ids.has(id)) id = "_" + id;
      ids.add(id);
      boundaryIds.set(pin.id, id);
      const d = {
        name: pin.name,
        kind: pin.dir === "out" ? "output" : "input",
        presetGrid: o.presetGrid ?? 8,
        pins: [{ ...pin, showName: false }],
      };
      const n = { ...placement, id, label: pin.name };
      layout.push({ n, d, placement, x: n.x, y: n.y, bound: true, owner: o });
    }
  }
  for (const item of layout) {
    const { n, d, x, y, bound } = item;
    item.symbol = instanceSymbol(d, n);
    if (bound && d.pins[0].dir === "io") {
      const caption = item.symbol.parts.find((p) => p.text === "IN");
      if (caption) caption.text = "IO";
    }
    item.bw = item.symbol.width ?? 160;
    item.bh = symbolDisplayHeight(item.symbol);
    item.sy = item.bh / (item.symbol.height ?? 100);
    item.angle = n.rotation ?? 0;
    item.w = item.angle % 180 ? item.bh : item.bw;
    item.h = item.angle % 180 ? item.bw : item.bh;
    item.ports = item.symbol.pins.map((a) => {
      const s = d.pins.find((s) => s.id === a.port),
        dirs = ["right", "bottom", "left", "top"];
      const [px, py] = turnPoint(
        a.x,
        a.y * item.sy,
        item.bw,
        item.bh,
        item.angle,
      );
      const pos = {
        x: x + px,
        y: y + py,
        side: dirs[(dirs.indexOf(a.side) + item.angle / 90) % 4],
        s,
      };
      points.set(idKey(bound ? boundary : n.id, s.id), pos);
      return pos;
    });
  }
}
function pathFor(a, b) {
  const delta = {
    left: [-12, 0],
    right: [12, 0],
    top: [0, -12],
    bottom: [0, 12],
  };
  const [dx, dy] = delta[a.side],
    [ux, uy] = delta[b.side];
  const ax = a.x + dx,
    ay = a.y + dy,
    bx = b.x + ux,
    by = b.y + uy;
  // Pick a short orthogonal route that leaves each terminal on its selected side.
  const mx = (ax + bx) / 2,
    my = (ay + by) / 2;
  const jog = (a.y % 24) * 0.55;
  const candidates = [
    [
      [mx + jog, ay],
      [mx + jog, by],
    ],
    [
      [ax, my],
      [bx, my],
    ],
    [[bx, ay]],
    [[ax, by]],
    [
      [ax, Math.min(ay, by) - 36],
      [bx, Math.min(ay, by) - 36],
    ],
    [
      [ax, Math.max(ay, by) + 36],
      [bx, Math.max(ay, by) + 36],
    ],
    [
      [Math.max(ax, bx) + 36, ay],
      [Math.max(ax, bx) + 36, by],
    ],
    [
      [Math.min(ax, bx) - 36, ay],
      [Math.min(ax, bx) - 36, by],
    ],
  ];
  let best,
    bestScore = Infinity;
  for (const turns of candidates) {
    const route = [[ax, ay], ...turns, [bx, by]];
    let score = 0;
    for (let i = 1; i < route.length; i++) {
      const [x, y] = route[i - 1],
        [X, Y] = route[i];
      if (x === X && y === Y) continue;
      score += Math.abs(X - x) + Math.abs(Y - y);
      for (const item of layout) {
        const left = item.x + 4,
          right = item.x + W - 4,
          top = item.y + 4,
          bottom = item.y + item.h - 4;
        if (
          (x === X &&
            x > left &&
            x < right &&
            Math.min(y, Y) < bottom &&
            Math.max(y, Y) > top) ||
          (y === Y &&
            y > top &&
            y < bottom &&
            Math.min(x, X) < right &&
            Math.max(x, X) > left)
        )
          score += 10000;
      }
    }
    if (score < bestScore) {
      best = route;
      bestScore = score;
    }
  }
  return compact([[a.x, a.y], ...best, [b.x, b.y]]);
}
// Normalize complete edits (including legacy sheets) after all branches have
// been attached, so a transient two-wire junction can still acquire a third arm.
function normalizeRoutes() {
  const original = trail,
    active = sheet();
  let layoutChanged = false;
  try {
    for (const d of [null, ...p.defs.filter((d) => d.body)]) {
      const g = d?.body ?? p.root;
      let ready = false;
      const route = (w) => {
        if (!ready) {
          trail = d ? [{ def: d.id }] : [];
          buildLayout();
          ready = layoutChanged = true;
        }
        return routeOf(w);
      };
      for (const w of g.links) if (!w.route) route(w);
      const replaced = mergeWireJunctions(
        g,
        route,
        (e) => portOf(p, g, d, e)?.width,
      );
      if (g === active && replaced.size) {
        edge = replaced.get(edge) ?? edge;
        groupWires = new Set(
          [...groupWires].map((id) => replaced.get(id) ?? id),
        );
      }
    }
  } finally {
    trail = original;
    if (layoutChanged) buildLayout();
  }
}
function positionOf(e) {
  if (e.node === junctionNode)
    return sheet().junctions?.find((j) => j.id === e.port);
  return points.get(idKey(e.node, e.port));
}
function routeOf(w) {
  const a = positionOf(w.a),
    b = positionOf(w.b);
  if (!a || !b) return [];
  // Older files contain endpoints only. Freeze their previous layout on first display.
  if (!w.route) {
    w.route =
      a.side && b.side
        ? pathFor(a, b)
        : compact([
            [a.x, a.y],
            [b.x, a.y],
            [b.x, b.y],
          ]);
    if (w.route.length < 2) w.route.push([b.x, b.y]);
  }
  const route = endpointRoute(w.route, [a.x, a.y], [b.x, b.y]);
  return route.length === 1 ? [route[0], route[0]] : route;
}
function pinTerminals() {
  return Array.from(points, ([key, v]) => {
    const [node, port] = JSON.parse(key);
    return { pt: [v.x, v.y], end: endpoint(node, port) };
  });
}
function connectPlacement(nodes, links = []) {
  const movedLinks = new Set(links);
  if (!nodes.size && !movedLinks.size) return;
  buildLayout();
  const g = sheet();
  for (const w of g.links)
    if (nodes.has(visualNode(w.a)) || nodes.has(visualNode(w.b)))
      movedLinks.add(w.id);
  connectOverlaps(
    g,
    pinTerminals(),
    nodes,
    movedLinks,
    routeOf,
    (e) =>
      e.range ? e.range[0] - e.range[1] + 1 : portOf(p, g, owner(), e)?.width,
    visualNode,
  );
}
function draw() {
  buildLayout();
  world.innerHTML = diagramMarkup();
  transform();
}
function diagramMarkup(forExport = false) {
  const annotations = sheet().annotations ?? [];
  let out = annotations
    .filter((m) => m.kind !== "text")
    .map((m) => annotationMarkup(m, !forExport && marks.has(m.id)))
    .join("");
  let names = "";
  const wires = forExport ? new Set() : chosenWires(),
    nodes = forExport ? new Set() : chosenNodes();
  const wireRoutes = new Map(),
    pinDegrees = new Map();
  const contactDots = new Set();
  for (const w of sheet().links) {
    for (const e of [w.a, w.b]) {
      const k = idKey(e.node, e.port);
      pinDegrees.set(k, (pinDegrees.get(k) ?? 0) + 1);
    }
    const pts = routeOf(w);
    wireRoutes.set(w.id, pts);
    if (
      pts.length &&
      pts.every((pt) => Math.hypot(pt[0] - pts[0][0], pt[1] - pts[0][1]) < 1e-6)
    ) {
      contactDots.add(idKey(w.a.node, w.a.port));
      contactDots.add(idKey(w.b.node, w.b.port));
    }
    out +=
      '<g class="wpath" data-wire="' +
      esc(w.id) +
      '">' + wireInk(pts, w.style, wires.has(w.id));
    for (let i = 1; i < pts.length; i++)
      out +=
        '<line data-seg="' +
        (i - 1) +
        '" x1="' +
        pts[i - 1][0] +
        '" y1="' +
        pts[i - 1][1] +
        '" x2="' +
        pts[i][0] +
        '" y2="' +
        pts[i][1] +
        `" stroke="transparent" stroke-width="${Math.max(12, (w.style?.width ?? 0) + 2)}"/>`;
    if (wires.has(w.id))
      for (const [x, y] of pts)
        out +=
          '<rect x="' +
          (x - 2) +
          '" y="' +
          (y - 2) +
          '" width="4" height="4" fill="var(--canvas-selectedWire)" pointer-events="none"/>';
    out += "</g>";
  }
  if (!forExport && pending && hover)
    out +=
      '<polyline id="wire-preview" points="' +
      pointsAttr([...sketch, ...hover]) +
      '" fill="none" stroke="var(--canvas-wire)" stroke-width="var(--canvas-wire-width)" pointer-events="none"/>';
  for (const it of layout) {
    const { n, d, x, y, h, symbol } = it;
    const active = nodes.has(n.id);
    out +=
      '<g class="cnode" data-node="' +
      esc(n.id) +
      '" transform="translate(' +
      x +
      " " +
      y +
      ')"><title>' +
      esc(n.label + " · " + d.name) +
      "</title>";
    out +=
      '<rect x="-3" y="-14" width="' +
      (it.w + 6) +
      '" height="' +
      (h + 16) +
      '" rx="4" fill="transparent" stroke="' +
      (active ? "#95b793" : "none") +
      '" stroke-dasharray="3 3"/>';
    if (n.showName !== false)
      names +=
        '<text class="instance-name" data-node="' +
        esc(n.id) +
        '"' +
        ' x="' +
        (x + (n.labelPosition?.[0] ?? 24)) +
        '" y="' +
        (y + (n.labelPosition?.[1] ?? -9)) +
        '" text-anchor="start" font-size="11" fill="var(--canvas-label)" font-family="Consolas,monospace">' +
        esc(n.label) +
        "</text>";
    out +=
      '<g transform="' +
      turnTransform(it.bw, it.bh, it.angle) +
      " scale(1 " +
      it.sy +
      ')" class="schematic-body">' +
      symbolDrawing(symbol);
    for (const a of symbol.pins) {
      const s = d.pins.find((s) => s.id === a.port),
        peer = it.bound ? boundary : n.id,
        ready =
          !forExport &&
          pending?.end?.node === peer &&
          pending?.end?.port === s.id;
      out +=
        '<g class="pin ' +
        (ready ? "pending" : "") +
        '" data-port="' +
        esc(s.id) +
        '" data-peer="' +
        esc(peer) +
        '"><circle cx="' +
        a.x +
        '" cy="' +
        a.y +
        '" r="8" fill="transparent" stroke="none"/>' +
        pinDrawing(a, s, symbol) +
        "</g>";
    }
    out += "</g></g>";
  }
  const pins = pinTerminals();
  for (const j of sheet().junctions ?? [])
    pins.push({ pt: [j.x, j.y], end: endpoint(junctionNode, j.id) });
  if (!forExport) {
    terminals = pins;
    routes = wireRoutes;
  }
  for (const t of pins) {
    const degree = pinDegrees.get(idKey(t.end.node, t.end.port)) ?? 0,
      isJoint = t.end.node === junctionNode;
    if (
      isJoint ||
      degree > 1 ||
      contactDots.has(idKey(t.end.node, t.end.port))
    ) {
      const loose = isJoint && degree === 1;
      out +=
        '<circle class="junction-dot" data-peer="' +
        esc(t.end.node) +
        '" data-port="' +
        esc(t.end.port) +
        '" cx="' +
        t.pt[0] +
        '" cy="' +
        t.pt[1] +
        '" r="' +
        (loose ? 3 : 4) +
        '" fill="' +
        (loose ? "var(--canvas-background)" : "var(--canvas-junction)") +
        '" stroke="var(--canvas-junction)"><title>' +
        (loose ? "悬空端" : "电气连接点") +
        "</title></circle>";
    }
  }
  out +=
    '<g class="canvas-text">' +
    names +
    annotations
      .filter((m) => m.kind === "text")
      .map((m) => annotationMarkup(m, !forExport && marks.has(m.id), false, forExport))
      .join("") +
    "</g>";
  if (!forExport && (pending || mode === "wire"))
    out +=
      '<circle id="snap-marker" r="' +
      7 / camera.z +
      '" fill="none" stroke="var(--canvas-junction)" pointer-events="none" visibility="hidden"/>';
  if (
    !forExport &&
    !layout.length &&
    !sheet().links.length &&
    !sheet().annotations?.length &&
    !pending &&
    mode === "select"
  )
    out =
      '<text text-anchor="middle" x="0" y="0" font-size="15" fill="#617862">双击空白处创建模块，或从左侧选择器件</text>';
  if (!forExport && drag?.kind === "drawMark")
    out += annotationMarkup(drag.mark, false, true);
  if (!forExport && drag?.box) out += marqueeMarkup(drag.box);
  return out;
}
function transform() {
  scene.toggleAttribute("data-wiring", mode === "wire" || !!pending);
  world.setAttribute(
    "transform",
    "translate(" + camera.x + " " + camera.y + ") scale(" + camera.z + ")",
  );
  board.style.backgroundSize =
    grid.size * camera.z + "px " + grid.size * camera.z + "px";
  board.style.backgroundPosition =
    camera.x -
    (grid.size * camera.z) / 2 +
    "px " +
    (camera.y - (grid.size * camera.z) / 2) +
    "px";
  $("#scale").textContent = Math.round(camera.z * 100) + "%";
  $("#pan").classList.toggle("on", mode === "pan");
  $("#text-tool").classList.toggle("on", mode === "text");
  $("#link-tool").classList.toggle("on", mode === "link");
  $("#image-tool").classList.toggle("on", mode === "image");
  $("#select").classList.toggle("on", mode === "select");
  $("#wire-tool").classList.toggle("on", mode === "wire" || !!pending);
  const drawingMark = annotationTypes.has(mode);
  const markButton = $("#mark-tool");
  if (markButton.dataset.mode !== mode) {
    markButton.dataset.mode = mode;
    markButton.innerHTML = icon(drawingMark ? mode : "shapes");
    markButton.classList.toggle("on", drawingMark);
    markButton.title = drawingMark
      ? annotationTypes.get(mode) + "标记 · 拖动绘制，右键结束"
      : "图形标记";
  }
  scene.style.cursor =
    mode === "pan"
      ? "grab"
      : mode === "wire" || pending || drawingMark || ["text", "link", "image"].includes(mode)
        ? "crosshair"
        : "default";
}
function fit() {
  if (board.hidden) return;
  buildLayout();
  const w = scene.clientWidth,
    h = scene.clientHeight;
  if (!layout.length && !sheet().links.length && !sheet().annotations?.length) {
    camera = { x: w / 2, y: h / 2, z: 1 };
    transform();
    return;
  }
  const wirePoints = sheet().links.flatMap(routeOf);
  for (const { n } of layout) {
    if (!n.labelPosition || n.showName === false) continue;
    const [lx, ly] = n.labelPosition;
    wirePoints.push(
      [n.x + lx, n.y + ly - 11],
      [n.x + lx + n.label.length * 7, n.y + ly + 2],
    );
  }
  for (const m of sheet().annotations ?? []) {
    const { x, y, w, h } = annotationBounds(m);
    wirePoints.push([x, y], [x + w, y + h]);
  }
  const extents = wirePoints.reduce(
    (b, [x, y]) => [
      Math.min(b[0], x),
      Math.max(b[1], x),
      Math.min(b[2], y),
      Math.max(b[3], y),
    ],
    [Infinity, -Infinity, Infinity, -Infinity],
  );
  const left = Math.min(extents[0], ...layout.map((n) => n.x)),
    right = Math.max(extents[1], ...layout.map((n) => n.x + n.w)),
    top = Math.min(extents[2], ...layout.map((n) => n.y)),
    bottom = Math.max(extents[3], ...layout.map((n) => n.y + n.h));
  const z = Math.max(
    0.1,
    Math.min(1.35, (w - 64) / (right - left), (h - 120) / (bottom - top)),
  );
  camera = {
    x: (w - (left + right) * z) / 2,
    y: (h - (top + bottom) * z) / 2 - 8,
    z,
  };
  transform();
}
function local(e) {
  const b = scene.getBoundingClientRect();
  return { x: e.clientX - b.left, y: e.clientY - b.top };
}
function toWorld(pos) {
  return { x: (pos.x - camera.x) / camera.z, y: (pos.y - camera.y) / camera.z };
}
function zoom(f, at = { x: scene.clientWidth / 2, y: scene.clientHeight / 2 }) {
  const old = toWorld(at);
  camera.z = Math.max(0.1, Math.min(3, camera.z * f));
  camera.x = at.x - old.x * camera.z;
  camera.y = at.y - old.y * camera.z;
  transform();
}
$("#select").onclick = () => {
  mode = "select";
  pending = null;
  draw();
};
$("#mark-tool").onclick = () => {
  const items = [...annotationTypes].map(([kind, name]) => [
    name + "标记",
    () => {
      cancelGesture();
      mode = kind;
      draw();
    },
    kind,
  ]);
  const b = $("#mark-tool").getBoundingClientRect();
  popup(b.left, b.top, items);
  menu.style.top = Math.max(4, b.top - menu.offsetHeight - 6) + "px";
};
for (const kind of ["text", "link", "image"]) $("#" + kind + "-tool").onclick = () => {
  cancelGesture();
  mode = kind;
  draw();
};
$("#pan").onclick = () => {
  mode = "pan";
  pending = null;
  draw();
};
$("#fit").onclick = fit;
$("#larger").onclick = () => zoom(1.2);
$("#smaller").onclick = () => zoom(1 / 1.2);
scene.onwheel = (e) => {
  e.preventDefault();
  zoom(Math.exp(-e.deltaY * 0.0015), local(e));
};
function preview(pt, shift) {
  if (!grid.orthogonal && !shift) return [pt];
  return [orthoPoint(sketch.at(-1), pt), pt];
}
function targetAt(q, element) {
  const hit = element?.closest(".pin, .junction-dot");
  if (hit) {
    const { peer, port } = hit.dataset;
    const end = endpoint(peer, port),
      pos = positionOf(end);
    if (pos) return { end, pt: [pos.x, pos.y] };
  }
  return wireTarget([q.x, q.y], 9 / camera.z, terminals, routes);
}
function startWire(target) {
  clearSelection();
  mode = "wire";
  pending = target;
  sketch = [target.pt];
  hover = [target.pt];
  draw();
}
function finishWire(target, shift = false) {
  const start = pending;
  if (!start) return;
  const route = compact([...sketch, ...preview(target.pt, shift)]);
  pending = null;
  mode = "select";
  hover = null;
  suppressDouble = performance.now() + 450;
  if (
    route.length < 2 ||
    (route.length === 2 &&
      Math.hypot(route[1][0] - route[0][0], route[1][1] - route[0][1]) < 1e-6)
  ) {
    draw();
    return;
  }
  edit(() => {
    const g = sheet(),
      width = (e) =>
        e.range ? e.range[0] - e.range[1] + 1 : portOf(p, g, owner(), e)?.width;
    const a = attachTarget(g, start, routeOf, width),
      b = attachTarget(g, target, routeOf, width);
    const w = wire(a, b);
    w.route = route;
    g.links.push(w);
    connectPlacement(new Set(), [w.id]);
    sel = null;
    edge = w.id;
  });
}
$("#wire-tool").onclick = () => {
  pending = null;
  mode = "wire";
  draw();
  notify("点击引脚、导线或空白处开始布线");
};
function exitWiring() {
  if (pending) finishWire({ pt: sketch.at(-1) });
  else {
    mode = "select";
    hover = null;
    draw();
  }
}
function cancelGesture() {
  if (drag?.kind === "marquee") {
    groupNodes = drag.originalNodes;
    groupWires = drag.originalWires;
    marks = drag.originalMarks;
    sel = drag.sel;
    edge = drag.edge;
  }
  if (drag?.before) p = JSON.parse(drag.before);
  if (drag?.pan) {
    camera.x = drag.x;
    camera.y = drag.y;
  }
  drag = null;
  pending = null;
  hover = null;
  lastTap = null;
}
let lastTap = null;
scene.onpointerdown = (e) => {
  if (e.button === 2 || drag) return;
  const pos = local(e),
    q = toWorld(pos),
    hit = e.target.closest("[data-node]"),
    segment = e.target.closest("[data-seg]"),
    port = e.target.closest(".pin");
  if (e.button === 1 || mode === "pan") {
    drag = { pan: true, pos, x: camera.x, y: camera.y };
  } else if (mode === "image") {
    mode = "select";
    draw();
    insertImage(snapPoint([q.x, q.y]));
    return;
  } else if (mode === "text" || mode === "link") {
    const link = mode === "link";
    const a = snapPoint([q.x, q.y]);
    mode = "select";
    draw();
    editText(
      {
        id: uid(),
        kind: "text",
        a,
        b: a,
        text: "",
        font: "Microsoft YaHei",
        size: 14,
        color: link ? "#1765a8" : "#405645",
        ...(link ? { url: "" } : {}),
      },
      true,
    );
    return;
  } else if (annotationTypes.has(mode)) {
    const a = snapPoint([q.x, q.y]);
    drag = {
      kind: "drawMark",
      point: q,
      mark: { kind: mode, id: uid(), a, b: a },
    };
  } else if (
    port ||
    pending ||
    mode === "wire" ||
    e.target.closest(".junction-dot")
  ) {
    const target = targetAt(q, e.target);
    if (!pending) {
      startWire(target ?? { pt: snapPoint([q.x, q.y]) });
      return;
    }
    if (target) {
      finishWire(target, e.shiftKey);
      return;
    }
    const pt = snapPoint([q.x, q.y]);
    sketch = compact([...sketch, ...preview(pt, e.shiftKey)]);
    hover = [pt];
    draw();
    return;
  } else if (
    hit &&
    e.target.closest(".instance-name") &&
    !(e.ctrlKey || e.metaKey)
  ) {
    clearSelection();
    sel = hit.dataset.node;
    const item = layout.find((it) => it.n.id === sel);
    const n = item.placement ?? item.n;
    drag = {
      kind: "label",
      point: q,
      n,
      origin: n.labelPosition ?? [24, -9],
      before: JSON.stringify(p),
    };
  } else if (hit || e.target.closest("[data-mark]")) {
    const markId = e.target.closest("[data-mark]")?.dataset.mark;
    const add = e.ctrlKey || e.metaKey;
    if (markId) {
      if (!add && !marks.has(markId)) clearSelection();
      if (add && marks.has(markId)) marks.delete(markId);
      else marks.add(markId);
      sel = edge = null;
    } else pick(hit.dataset.node, false, add);
    if (markId ? !marks.has(markId) : !sel) {
      render();
      return;
    }
    const ids = chosenNodes(),
      network = attachedSelection(sheet(), ids),
      items = layout.filter((it) => ids.has(it.n.id)),
      anchor = items.find((it) => it.n.id === sel);
    drag = {
      kind: markId ? "marks" : "nodes",
      point: q,
      origin: markId
        ? sheet().annotations.find((m) => m.id === markId).a
        : [anchor.x, anchor.y],
      annotations: (sheet().annotations ?? [])
        .filter((m) => marks.has(m.id))
        .map((m) => ({ m, a: m.a, b: m.b })),
      before: JSON.stringify(p),
      nodes: items.map((it) => ({
        n: it.placement ?? it.n,
        id: it.n.id,
        x: it.x,
        y: it.y,
      })),
      joints: network.junctions.map((j) => ({ j, x: j.x, y: j.y })),
      routes: network.links.map((w) => ({ w, pts: routeOf(w) })),
      multi: e.ctrlKey || e.metaKey,
    };
  } else if (segment) {
    const id = segment.closest(".wpath").dataset.wire;
    pick(id, true, e.ctrlKey || e.metaKey);
    if (!edge) {
      render();
      return;
    }
    drag = {
      kind: "segment",
      point: q,
      w: selectedWire(),
      route: routeOf(selectedWire()),
      i: +segment.dataset.seg,
      before: JSON.stringify(p),
    };
  } else {
    drag = {
      kind: "marquee",
      point: q,
      add: e.ctrlKey || e.metaKey,
      originalMarks: new Set(marks),
      originalNodes: chosenNodes(),
      originalWires: chosenWires(),
      sel,
      edge,
    };
    if (!drag.add) clearSelection();
  }
  scene.setPointerCapture(e.pointerId);
  if (!drag.pan) {
    inspector();
    draw();
  }
};
scene.onpointermove = (e) => {
  const pos = local(e),
    q = toWorld(pos);
  if (!drag) {
    if (pending || mode === "wire") {
      const t = targetAt(q, e.target),
        marker = $("#snap-marker");
      if (marker) {
        marker.setAttribute("visibility", t ? "visible" : "hidden");
        if (t) {
          marker.setAttribute("cx", t.pt[0]);
          marker.setAttribute("cy", t.pt[1]);
        }
      }
      if (pending) {
        hover = preview(t?.pt ?? snapPoint([q.x, q.y]), e.shiftKey);
        $("#wire-preview")?.setAttribute(
          "points",
          pointsAttr([...sketch, ...hover]),
        );
      }
    }
    return;
  }
  if (drag.pan) {
    camera.x = drag.x + pos.x - drag.pos.x;
    camera.y = drag.y + pos.y - drag.pos.y;
    transform();
    return;
  }
  if (
    !drag.moved &&
    Math.hypot(q.x - drag.point.x, q.y - drag.point.y) * camera.z < 3
  )
    return;
  drag.moved = true;
  if (drag.kind === "label") {
    const n = drag.n,
      [x, y] = drag.origin;
    n.labelPosition = [
      snap(n.x + x + q.x - drag.point.x) - n.x,
      snap(n.y + y + q.y - drag.point.y) - n.y,
    ];
    draw();
    return;
  }
  if (drag.kind === "drawMark") {
    drag.mark.b = annotationEnd(
      drag.mark.kind,
      drag.mark.a,
      snapPoint([q.x, q.y]),
      e.shiftKey,
    );
    draw();
    return;
  }
  if (drag.kind === "marquee") {
    const b = (drag.box = selectionBox(drag.point, q));
    marks = new Set(drag.add ? drag.originalMarks : []);
    for (const m of sheet().annotations ?? [])
      if (selectsAnnotation(b, m)) marks.add(m.id);
    groupNodes = new Set(drag.add ? drag.originalNodes : []);
    groupWires = new Set(drag.add ? drag.originalWires : []);
    for (const it of layout)
      if (selectsBounds(b, it.x, it.y, it.w, it.h)) groupNodes.add(it.n.id);
    for (const [id, route] of routes)
      if (selectsRoute(b, route)) groupWires.add(id);
    sel = groupNodes.size === 1 && !groupWires.size ? [...groupNodes][0] : null;
    edge =
      groupWires.size === 1 && !groupNodes.size ? [...groupWires][0] : null;
    inspector();
    draw();
    return;
  }
  let dx = q.x - drag.point.x,
    dy = q.y - drag.point.y;
  if (drag.kind === "segment") {
    const pts = slideSegment(drag.route, drag.i, [dx, dy]);
    if (pts.length > 1) drag.w.route = pts;
  } else {
    const [ox, oy] = drag.origin;
    dx = snap(ox + dx) - ox;
    dy = snap(oy + dy) - oy;
    if (e.shiftKey) {
      if (Math.abs(dx) > Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    for (const { m, a, b } of drag.annotations) {
      m.a = [a[0] + dx, a[1] + dy];
      m.b = [b[0] + dx, b[1] + dy];
    }
    for (const { n, x, y } of drag.nodes) {
      n.x = x + dx;
      n.y = y + dy;
    }
    for (const { j, x, y } of drag.joints) {
      j.x = x + dx;
      j.y = y + dy;
    }
    for (const { w, pts } of drag.routes)
      w.route = pts.map(([x, y]) => [x + dx, y + dy]);
  }
  draw();
};
scene.onpointerup = (e) => {
  if (!drag || e.button === 2) return;
  const op = drag;
  drag = null;
  if (op.pan) return;
  if (op.kind === "drawMark") {
    const q = toWorld(local(e));
    op.mark.b = annotationEnd(
      op.mark.kind,
      op.mark.a,
      snapPoint([q.x, q.y]),
      e.shiftKey,
    );
    if (validAnnotation(op.mark))
      edit(() => {
        (sheet().annotations ??= []).push(op.mark);
        clearSelection();
        marks.add(op.mark.id);
      });
    else draw();
    return;
  }
  if (op.kind === "marquee") {
    lastTap = null;
    render();
    return;
  }
  if (op.moved) {
    try {
      if (op.kind === "segment") connectPlacement(new Set(), [op.w.id]);
      else if (op.nodes?.length) {
        const moved = new Set(
          op.nodes
            .filter(({ n, x, y }) => n.x !== x || n.y !== y)
            .map(({ id }) => id),
        );
        if (moved.size)
          connectPlacement(
            moved,
            op.routes.map(({ w }) => w.id),
          );
      }
      validate(p);
      record(op.before);
    } catch (e) {
      p = JSON.parse(op.before);
      notify(e.message);
    }
    lastTap = null;
  }
  const note = op.kind === "marks" ? selectedText() : null;
  const tapId =
    !op.moved && !op.multi
      ? (note?.id ?? (["nodes", "label"].includes(op.kind) ? sel : null))
      : null;
  const second =
    tapId && lastTap?.id === tapId && performance.now() - lastTap.at < 440;
  lastTap = tapId && !second ? { id: tapId, at: performance.now() } : null;
  render();
  if (second) {
    if (note?.url) openMarkLink(note);
    else if (note) editText(note);
    else if (layout.some((it) => it.bound && it.n.id === sel))
      editDefinition(owner(), null, false);
    else editNode();
  }
};
scene.onpointercancel = () => {
  cancelGesture();
  render();
};
scene.ondblclick = (e) => {
  if (pending) {
    finishWire({ pt: sketch.at(-1) });
    return;
  }
  if (performance.now() < suppressDouble) return;
  if (!pending && !dialog.open && e.target === scene && mode === "select")
    place(null, "module", toWorld(local(e)));
};
scene.oncontextmenu = (e) => {
  e.preventDefault();
  if (["text", "link", "image"].includes(mode) || annotationTypes.has(mode)) {
    cancelGesture();
    mode = "select";
    menu.hidden = true;
    render();
    return;
  }
  const markId = e.target.closest("[data-mark]")?.dataset.mark;
  if (markId && mode === "select" && !pending) {
    if (!marks.has(markId)) {
      clearSelection();
      marks.add(markId);
    }
    render();
    const m = sheet().annotations.find((a) => a.id === markId);
    popup(e.clientX, e.clientY, [
      ...(m.url ? [["打开链接", () => openMarkLink(m)]] : []),
      m.kind === "text" ? [m.url ? "编辑超链接" : "编辑文字与样式", () => editText(m)] :
        m.kind === "image" ? ["图片尺寸", () => resizeImage(m)] : ["标记样式", () => editLineStyle(m, false)],
      ["删除所选标记与对象", remove],
    ]);
    return;
  }
  if (pending || mode === "wire") {
    menu.hidden = true;
    exitWiring();
    return;
  }
  const hit = e.target.closest("[data-node]"),
    w = e.target.closest(".wpath");
  const flipActions = [
    ["上下翻转 (Shift+X)", () => transformSelection("vertical")],
    ["左右翻转 (Shift+Y)", () => transformSelection("horizontal")],
  ];
  pending = null;
  clearSelection();
  if (hit && layout.some((it) => it.bound && it.n.id === hit.dataset.node)) {
    sel = hit.dataset.node;
    render();
    popup(e.clientX, e.clientY, [
      ["模块接口属性", () => editDefinition(owner(), null, false)],
      ...flipActions,
    ]);
  } else if (hit) {
    sel = hit.dataset.node;
    edge = null;
    render();
    popup(e.clientX, e.clientY, [
      ["编辑模块属性与接口", editNode],
      ["编辑符号与引脚位置", openSymbol],
      ...flipActions,
      ["进入内部设计", enter],
      ["放置同定义实例", () => place(selected().def)],
      ["转为独立定义", independent],
      ["删除实例", remove],
    ]);
  } else if (w) {
    sel = null;
    edge = w.dataset.wire;
    render();
    popup(e.clientX, e.clientY, [
      ["导线属性", () => editLineStyle(selectedWire(), true)],
      ["编辑总线切片", () => slice(selectedWire())],
      ["删除连线", remove],
    ]);
  } else
    popup(e.clientX, e.clientY, [
      ["创建通用模块", () => place(null, "module", toWorld(local(e)))],
      ["适应画布", fit],
    ]);
};
window.addEventListener("keydown", (e) => {
  if (
    document.querySelector("#symbol-page") ||
    document.querySelector("dialog[open]") ||
    /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)
  )
    return;
  const k = e.key.toLowerCase();
  if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && ["x", "y", "i", "o"].includes(k)) {
    if (e.isComposing || placing || drag || pending) return;
    e.preventDefault();
    if (e.repeat) return;
    if (k === "o") returnToLevel(trail.length - 1);
    else if (owner()?.designMode !== "hdl") {
      if (k === "i") {
        if (chosenNodes().size === 1 && !chosenWires().size && !marks.size) enter();
      } else {
        if (!chosenNodes().size && !chosenWires().size && !marks.size && mode === "select") {
          const hit = scene.querySelector("[data-node]:hover");
          if (hit) sel = hit.dataset.node;
        }
        transformSelection(k === "y" ? "horizontal" : "vertical");
      }
    }
    return;
  }
  if (
    owner()?.designMode === "hdl" &&
    !((e.ctrlKey || e.metaKey) && ["s", "o", "z", "y"].includes(k))
  )
    return;
  if (placing && k === "escape") {
    releasePlacement({}, false);
    return;
  }
  if (drag && k !== "escape") return;
  if (e.ctrlKey || e.metaKey) {
    if (["s", "z", "y", "o", "c", "v"].includes(k)) {
      e.preventDefault();
      if (k === "c") copySelection();
      if (k === "v" && !drag) pasteSelection();
      if (k === "s") save(e.shiftKey);
      if (k === "o") confirmReplace(openProject);
      if (k === "z") history(!e.shiftKey);
      if (k === "y") history(false);
    }
    return;
  }
  if (k === " ") {
    e.preventDefault();
    if (!e.repeat && !drag && !pending) transformSelection("rotate");
  }
  if (k === "t" && !drag && !pending) $("#text-tool").click();
  if (k === "delete") remove();
  if (k === "l" && !drag) {
    if (!pending) $("#wire-tool").click();
    return;
  }
  if (k === "escape") {
    if (["text", "link", "image"].includes(mode) || annotationTypes.has(mode)) mode = "select";
    if (pending || mode === "wire") {
      exitWiring();
      return;
    }
    cancelGesture();
    menu.hidden = true;
    render();
  }
  if (k === "f") fit();
  if (k === "h" || k === "v") {
    mode = k === "h" ? "pan" : "select";
    pending = null;
    draw();
  }
});
initSettings(() => ({ project: p.name, desktop: !!api }), async () => {
  if (fileBusy) return false;
  if (dirty) await save();
  return !dirty;
});
window.addEventListener("easyarch-preference-error", () =>
  notify("无法保存本机设置。"),
);
gridControl($("#canvas-grid"), transform);
const cleanBeforeMigration = !restored || baseline === JSON.stringify(p);
normalizeRoutes();
if (cleanBeforeMigration) baseline = JSON.stringify(p);
dirty = JSON.stringify(p) !== baseline;
refreshTitle();
if (restored)
  $("#status").textContent = dirty
    ? "有未保存的修改"
    : file.written
      ? "工程已保存"
      : "尚未保存工程";
render();
fit();
window.addEventListener("resize", fit);
