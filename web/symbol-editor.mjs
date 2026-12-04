import {
  selectionBox,
  selectsBounds,
  selectsRoute,
  marqueeMarkup,
} from "./marquee.mjs";
import { fonts } from "./annotations.mjs";
import { esc, icon } from "./icons.mjs";
import {
  defaultSymbol,
  symbolSizeLimit,
  symbolFor,
  rect,
  ellipse,
  poly,
  symbolDrawing,
  symbolDisplayHeight,
  pinDrawing,
  pinNameVisible,
  labelPosition,
  reflection,
  mapPart,
  mirrorPart,
  mirrorPin,
} from "./symbols.mjs";
import { grid, gridControl, snap, orthoPoint } from "./geometry.mjs";

const tools = [
  ["select", "选择", "cursor"],
  ["pan", "平移视图", "hand"],
  ["line", "直线", "wire"],
  ["curve", "曲线", "edit"],
  ["rect", "矩形", "module"],
  ["ellipse", "椭圆", "zoom"],
  ["pen", "自由线", "edit"],
  ["text", "文字", "file"],
];

const limit = (v, min, max) => Math.max(min, Math.min(max, v));
function bounds(parts) {
  const coords = [];
  for (const part of parts)
    mapPart(structuredClone(part), (x, y) => {
      coords.push([x, y]);
      return [x, y];
    });
  return [
    Math.min(...coords.map((p) => p[0])),
    Math.min(...coords.map((p) => p[1])),
    Math.max(...coords.map((p) => p[0])),
    Math.max(...coords.map((p) => p[1])),
  ];
}
function newFigure(tool, [x, y], [X, Y]) {
  if (tool === "rect") return rect(x, y, X, Y);
  if (tool === "ellipse") return ellipse(x, y, X, Y);
  if (tool === "curve")
    return {
      commands: [
        ["M", x, y],
        ["Q", (x + X) / 2, Math.max(0, Math.min(y, Y) - 8), X, Y],
      ],
    };
  return poly([
    [x, y],
    [X, Y],
  ]);
}

export function editSymbol(def, commit) {
  if (document.getElementById("symbol-page")) return;
  let draft = structuredClone(symbolFor(def)),
    tool = "select",
    active = null,
    g = null,
    clipboard = [],
    closingApp = false;
  const selectedPins = new Set(),
    selectedLabels = new Set();
  const selectionSize = () =>
    selected.size + selectedPins.size + selectedLabels.size;
  const selected = new Set(),
    undo = [],
    redo = [];
  const width = () => draft.width ?? 160,
    height = () => draft.height ?? 100;
  let viewOffset = [0, 0];
  let style = { size: 12, font: fonts[0], color: "#273b31" };
  const page = document.createElement("section");
  page.id = "symbol-page";
  page.innerHTML = `<header><button id="symbol-exit">← 返回电路</button><strong>符号编辑</strong><span>${esc(def.name)}</span><button class="accent" id="symbol-apply">应用并返回</button></header>
    <div class="sym-work"><aside class="sym-tools"><h3>绘图工具</h3>${tools.map(([k, n, i]) => '<button data-tool="' + k + '">' + icon(i) + " " + n + "</button>").join("")}<button id="sym-fit">${icon("fit")} 视图居中</button></aside>
    <div class="sym-stage"><svg id="symbol-paper" aria-label="符号绘图区" role="application">
      <defs><pattern id="symbol-grid" patternUnits="userSpaceOnUse"><circle r=".52" fill="#9cae9c"/></pattern></defs>
      <rect id="sym-grid-area" fill="url(#symbol-grid)"/>
      <g id="sym-coordinates"><rect id="sym-frame" fill="none" stroke="#7c9c76" stroke-dasharray="3 2" stroke-width=".7"/>
      <g id="symbol-layer"></g><path id="sym-resize" aria-label="拖动调整边框大小" d="M-5 3L3 -5V3Z" fill="#538453"/></g>
    </svg></div><aside class="sym-settings"><h3>符号边界</h3><div class="sym-pair"><label>宽度<input id="sym-width" type="number" min="24" max="${symbolSizeLimit}"></label><label>高度<input id="sym-height" type="number" min="24" max="${symbolSizeLimit}"></label></div>
    <label class="sym-inline"><input type="checkbox" id="sym-scale">调整边界时缩放图形</label>
    <label class="sym-inline"><input type="checkbox" id="sym-labels">默认显示引脚名称</label>
    <h3>文字样式</h3><label>字体<select id="sym-font">${fonts.map((f) => "<option>" + f + "</option>").join("")}</select></label>
    <div class="sym-pair"><label>字号<input id="sym-size" type="number" min="4" max="160"></label><label>颜色<input id="sym-color" type="color"></label></div>
    <label id="sym-caption" hidden>文字内容<input id="sym-text" maxlength="160"></label>
    <h3>编辑操作</h3><div class="symbol-options"><button id="sym-back">撤销</button><button id="sym-next">重做</button><button id="sym-delete">删除图形</button><button id="sym-default">恢复预设</button></div></aside></div>
    <footer><span id="sym-tip"></span><span class="grid-controls" id="symbol-grid-controls"></span></footer>
    <dialog id="sym-confirm"><h2>应用符号修改？</h2><p>应用后会更新工程中使用此定义的实例。</p><div class="dlgfoot"><button id="sym-stay" autofocus>继续编辑</button><button id="sym-discard">放弃并退出</button><button class="primary" id="sym-confirm-apply">应用并退出</button></div></dialog>`;
  const background = [...document.body.children].filter((el) => !el.inert);
  background.forEach((el) => (el.inert = true));
  document.body.append(page);
  const $ = (id) => page.querySelector("#" + id),
    paper = $("symbol-paper"),
    layer = $("symbol-layer"),
    prompt = $("sym-confirm");
  const buttons = [...page.querySelectorAll("[data-tool]")];
  const native = window.__TAURI__?.core ?? window.__TAURI_INTERNALS__;
  const registration = native?.invoke("symbol_edit_state", {
    active: true,
    close: false,
  });
  registration?.catch(console.error);
  const resetSel = () => {
    selectedPins.clear();
    selectedLabels.clear();
    selected.clear();
    active = null;
  };
  const choose = (i) => {
    resetSel();
    selected.add(i);
    active = i;
  };
  const snapshot = () => JSON.stringify(draft);
  const remember = (before) => {
    if (before !== snapshot()) {
      undo.push(before);
      if (undo.length > 80) undo.shift();
      redo.length = 0;
    }
  };
  function change(fn) {
    const before = snapshot();
    fn();
    remember(before);
    paint();
  }
  function history(back) {
    const from = back ? undo : redo,
      to = back ? redo : undo;
    if (!from.length) return;
    to.push(snapshot());
    draft = JSON.parse(from.pop());
    resetSel();
    paint();
  }
  function resize(w, h, original) {
    w = limit(w, 24, symbolSizeLimit);
    h = limit(h, 24, symbolSizeLimit);
    if (!Number.isFinite(w) || !Number.isFinite(h)) return;
    const ow = original.width ?? 160,
      oh = original.height ?? 100;
    const scale = $("sym-scale").checked;
    if (!scale) {
      const [, , maxX, maxY] = bounds(original.parts);
      w = Math.min(
        symbolSizeLimit,
        Math.max(
          w,
          Math.ceil(maxX),
          ...original.pins.map((a) => Math.ceil(a.tx)),
        ),
      );
      h = Math.min(
        symbolSizeLimit,
        Math.max(
          h,
          Math.ceil(maxY),
          ...original.pins.map((a) => Math.ceil(a.ty)),
        ),
      );
    }
    draft = structuredClone(original);
    draft.width = w;
    draft.height = h;
    if (scale)
      for (const p of draft.parts)
        mapPart(p, (x, y) => [(x * w) / ow, (y * h) / oh]);
    for (const a of draft.pins) {
      a.x = scale ? (a.x * w) / ow : a.x === ow ? w : limit(a.x, 0, w);
      a.y = scale ? (a.y * h) / oh : a.y === oh ? h : limit(a.y, 0, h);
      if (scale) {
        if (a.labelDx !== undefined) a.labelDx *= w / ow;
        if (a.labelDy !== undefined) a.labelDy *= h / oh;
        a.tx *= w / ow;
        a.ty *= h / oh;
      }
    }
  }
  function updateView() {
    if (g?.kind === "resize") return;
    const w = width(), h = symbolDisplayHeight(draft);
    $("sym-coordinates").setAttribute("transform", `scale(1 ${h / height()})`);
    $("symbol-grid").setAttribute("height", grid.size * h / height());
    const box = [viewOffset[0] - w * 0.14, viewOffset[1] - h * 0.16, w * 1.28, h * 1.32];
    paper.setAttribute("viewBox", box.join(" "));
    const scale = Math.min(paper.clientWidth / box[2], paper.clientHeight / box[3]);
    if (!scale) return;
    const visibleW = paper.clientWidth / scale, visibleH = paper.clientHeight / scale;
    const area = $("sym-grid-area");
    area.setAttribute("x", box[0] + (box[2] - visibleW) / 2);
    area.setAttribute("y", box[1] + (box[3] - visibleH) / 2);
    area.setAttribute("width", visibleW);
    area.setAttribute("height", visibleH);
  }
  function paint() {
    const w = width(), h = height(), part = draft.parts[active];
    updateView();
    $("sym-frame").setAttribute("width", w);
    $("sym-frame").setAttribute("height", h);
    $("sym-resize").setAttribute("transform", `translate(${w} ${h})`);
    $("symbol-grid").setAttribute("width", grid.size);
    let handles = "";
    if (tool === "select" && selectionSize() === 1)
      part?.commands?.forEach((c, i) => {
        for (let j = 1; j < c.length; j += 2)
          handles += `<circle class="vertex" data-c="${i}" data-j="${j}" cx="${c[j]}" cy="${c[j + 1]}" r="1.6"/>`;
      });
    const pins = draft.pins
      .map((a) => {
        const pin = def.pins.find((p) => p.id === a.port);
        return `<g class="editor-pin ${selectedPins.has(a.port) ? "pin-picked" : ""} ${selectedLabels.has(a.port) ? "label-picked" : ""} ${pinNameVisible(pin, draft) ? "" : "label-hidden"}" data-pin="${esc(a.port)}">
          <path data-anchor="both" d="M${a.x} ${a.y} L${a.tx} ${a.ty}" stroke="transparent" stroke-width="6" fill="none"/>
          ${pinDrawing(a, pin, draft, tool === "select")}
          ${tool === "select" ? `<rect data-anchor="tip" x="${a.tx - 1.7}" y="${a.ty - 1.7}" width="3.4" height="3.4"/>` : ""}
        </g>`;
      })
      .join("");
    layer.innerHTML =
      '<g class="outlines">' +
      symbolDrawing(draft) +
      "</g>" +
      pins +
      handles +
      (g?.box ? marqueeMarkup(g.box) : "");
    for (const i of selected)
      layer.querySelector('[data-part="' + i + '"]')?.classList.add("picked");
    buttons.forEach((b) =>
      b.classList.toggle("active", b.dataset.tool === tool),
    );
    $("sym-back").disabled = !undo.length;
    $("sym-next").disabled = !redo.length;
    $("sym-delete").disabled = !selected.size;
    $("sym-width").value = w;
    $("sym-height").value = h;
    $("sym-labels").checked = draft.showNames;
    $("sym-caption").hidden = part?.text === undefined;
    if (part?.text !== undefined && document.activeElement !== $("sym-text"))
      $("sym-text").value = part.text;
    const t = part?.text !== undefined ? part : style;
    $("sym-font").value = t.font ?? fonts[0];
    $("sym-size").value = t.size ?? 12;
    $("sym-color").value = t.color ?? "#273b31";
    $("sym-tip").textContent =
      tool === "pan"
        ? "拖动画布平移视图。使用其他工具时也可按住鼠标中键拖动。"
        : tool === "select"
        ? "向右框选完整对象，向左框选相交对象，Ctrl 追加。拖动图形、引脚或脚名可移动所选对象。"
        : tool === "text"
          ? "选择字号、字体与颜色，再单击放置文字。"
          : "Shift 正交 · Ctrl 单击多选 · 空格旋转 · 拖动边框右下角调整范围";
    paper.dataset.tool = tool;
  }
  function cancelDrag() {
    if (!g) return;
    if (g.kind === "pan") {
      viewOffset = g.offset;
      g = null;
      delete paper.dataset.panning;
      updateView();
      return;
    }
    draft = JSON.parse(g.before);
    const saved = g.selection;
    g = null;
    resetSel();
    if (saved) restoreSelection(saved);
    paint();
  }
  async function finish(apply) {
    if (apply) commit(structuredClone(draft));
    abort.abort();
    viewObserver.disconnect();
    ungrid();
    page.remove();
    background.forEach((el) => (el.inert = false));
    if (native) {
      await registration;
      await native.invoke("symbol_edit_state", {
        active: false,
        close: closingApp,
      });
    }
  }
  function ask(close = false) {
    cancelDrag();
    closingApp = closingApp || close;
    if (!prompt.open) prompt.showModal();
  }
  const abort = new AbortController(),
    listen = { signal: abort.signal };
  const viewObserver = new ResizeObserver(updateView);
  viewObserver.observe(paper);
  $("sym-fit").onclick = () => {
    cancelDrag();
    viewOffset = [0, 0];
    updateView();
  };
  window.addEventListener("easyarch-close-symbol", () => ask(true), listen);
  $("symbol-exit").onclick = () => ask();
  $("symbol-apply").onclick = () => finish(true);
  $("sym-stay").onclick = () => {
    closingApp = false;
    prompt.close();
  };
  prompt.oncancel = () => (closingApp = false);
  $("sym-discard").onclick = () => finish(false);
  $("sym-confirm-apply").onclick = () => finish(true);
  for (const b of buttons)
    b.onclick = () => {
      cancelDrag();
      tool = b.dataset.tool;
      if (tool !== "pan" && tool !== "select") resetSel();
      paint();
    };
  $("sym-back").onclick = () => history(true);
  $("sym-next").onclick = () => history(false);
  function remove() {
    if (selected.size)
      change(() => {
        draft.parts = draft.parts.filter((_, i) => !selected.has(i));
        resetSel();
      });
  }
  $("sym-delete").onclick = remove;
  $("sym-default").onclick = () =>
    change(() => {
      draft = defaultSymbol(def);
      resetSel();
    });
  $("sym-labels").onchange = (e) =>
    change(() => (draft.showNames = e.target.checked));
  for (const n of ["width", "height"])
    $("sym-" + n).onchange = () =>
      change(() =>
        resize(
          Number($("sym-width").value),
          Number($("sym-height").value),
          draft,
        ),
      );
  $("sym-text").oninput = (e) =>
    change(() => (draft.parts[active].text = e.target.value));
  for (const k of ["font", "size", "color"])
    $("sym-" + k).onchange = (e) =>
      change(() => {
        const v =
          k === "size" ? limit(+e.target.value, 4, 160) : e.target.value;
        style[k] = v;
        for (const i of selected)
          if (draft.parts[i].text !== undefined) draft.parts[i][k] = v;
      });
  function raw(e) {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      layer.getScreenCTM().inverse(),
    );
    return [p.x, p.y];
  }
  function pt(e) {
    const [x, y] = raw(e);
    return [limit(snap(x), 0, width()), limit(snap(y), 0, height())];
  }
  function selectionState() {
    return {
      parts: [...selected],
      pins: [...selectedPins],
      labels: [...selectedLabels],
      active,
    };
  }
  function restoreSelection(state) {
    resetSel();
    state.parts.forEach((i) => selected.add(i));
    state.pins.forEach((id) => selectedPins.add(id));
    state.labels.forEach((id) => selectedLabels.add(id));
    active = state.active;
  }
  function selectItem(set, id, add) {
    if (add && set.has(id)) set.delete(id);
    else {
      if (!add && !set.has(id)) resetSel();
      set.add(id);
    }
    active = [...selected].at(-1) ?? null;
    return set.has(id);
  }
  function moveSelection() {
    const originals = [...selected].map((i) => [
      i,
      structuredClone(draft.parts[i]),
    ]);
    const pins = draft.pins
      .filter((a) => selectedPins.has(a.port) || selectedLabels.has(a.port))
      .map((a) => ({ ...a }));
    let [l, t, r, b] = bounds(originals.map(([, p]) => p));
    for (const a of pins) {
      const coords = selectedPins.has(a.port)
        ? [
            [a.x, a.y],
            [a.tx, a.ty],
          ]
        : [labelPosition(a)];
      for (const [x, y] of coords) {
        l = Math.min(l, x);
        t = Math.min(t, y);
        r = Math.max(r, x);
        b = Math.max(b, y);
      }
    }
    return { kind: "move", originals, pins, limits: [l, t, r, b] };
  }
  // Cache hit geometry at the start of the gesture, before paint replaces the SVG elements.
  function marqueeTargets() {
    const targets = [];
    const textBounds = (el) => {
      const b = el.getBoundingClientRect(),
        inv = layer.getScreenCTM().inverse();
      const a = new DOMPoint(b.left, b.top).matrixTransform(inv),
        z = new DOMPoint(b.right, b.bottom).matrixTransform(inv);
      return [a.x, a.y, z.x - a.x, z.y - a.y];
    };
    for (const el of layer.querySelectorAll("[data-part]")) {
      const id = Number(el.dataset.part),
        target = { set: selected, id };
      if (el.tagName === "text") target.bounds = textBounds(el);
      else {
        const box = el.getBBox();
        target.bounds = [box.x, box.y, box.width, box.height];
        const length = el.getTotalLength(),
          count = Math.max(1, Math.ceil(length / 2));
        target.route = Array.from({ length: count + 1 }, (_, i) => {
          const p = el.getPointAtLength((i * length) / count);
          return [p.x, p.y];
        });
      }
      targets.push(target);
    }
    for (const el of layer.querySelectorAll("[data-pin]")) {
      const id = el.dataset.pin,
        a = draft.pins.find((p) => p.port === id);
      targets.push({
        id,
        set: selectedPins,
        route: [
          [a.x, a.y],
          [a.tx, a.ty],
        ],
      });
      const label = el.querySelector('[data-anchor="label"]');
      if (label)
        targets.push({ id, set: selectedLabels, bounds: textBounds(label) });
    }
    return targets;
  }
  paper.onpointerdown = (e) => {
    if (g) return;
    if (e.button === 1 || (e.button === 0 && tool === "pan")) {
      e.preventDefault();
      g = { kind: "pan", offset: [...viewOffset], x: e.clientX, y: e.clientY, scale: paper.getScreenCTM().a, pointer: e.pointerId };
      paper.dataset.panning = "";
      paper.setPointerCapture(e.pointerId);
      return;
    }
    if (e.button !== 0) return;
    document.activeElement?.blur();
    const start = pt(e),
      [x, y] = start,
      before = snapshot(),
      el = e.target;
    if (el.id === "sym-resize")
      g = { kind: "resize", original: structuredClone(draft) };
    else if (tool === "select" && el.closest("[data-pin]")) {
      const port = el.closest("[data-pin]").dataset.pin;
      const which = el.dataset.anchor ?? "both";
      if (
        selectItem(
          which === "label" ? selectedLabels : selectedPins,
          port,
          e.ctrlKey || e.metaKey,
        )
      ) {
        g =
          selectionSize() > 1
            ? moveSelection()
            : {
                kind: "pin",
                port,
                which,
                original: { ...draft.pins.find((a) => a.port === port) },
              };
      }
    } else if (tool === "select") {
      if (el.dataset.c !== undefined)
        g = { kind: "vertex", c: +el.dataset.c, j: +el.dataset.j };
      else {
        const item = el.closest("[data-part]");
        if (!item) {
          const [x, y] = raw(e);
          g = {
            kind: "marquee",
            origin: { x, y },
            selection: selectionState(),
            add: e.ctrlKey || e.metaKey,
            targets: marqueeTargets(),
          };
          if (!g.add) resetSel();
        } else if (
          selectItem(selected, +item.dataset.part, e.ctrlKey || e.metaKey)
        )
          g = moveSelection();
      }
    } else if (tool === "text") {
      change(() => {
        choose(draft.parts.push({ text: "文字", x, y, ...style }) - 1);
        tool = "select";
      });
      $("sym-text").focus();
      $("sym-text").select();
      return;
    } else if (tool !== "select") {
      choose(draft.parts.push(newFigure(tool, start, start)) - 1);
      g = { kind: "draw" };
    }
    if (g) {
      Object.assign(g, { start, before });
      paper.setPointerCapture(e.pointerId);
    }
    paint();
  };
  paper.onpointermove = (e) => {
    if (!g) return;
    if (g.kind === "pan") {
      if (e.pointerId !== g.pointer) return;
      viewOffset = [g.offset[0] - (e.clientX - g.x) / g.scale, g.offset[1] - (e.clientY - g.y) / g.scale];
      updateView();
      return;
    }
    if (g.kind === "marquee") {
      const [x, y] = raw(e);
      g.box = selectionBox(g.origin, { x, y });
      if (g.add) restoreSelection(g.selection);
      else resetSel();
      for (const { set, id, route, bounds } of g.targets) {
        if (bounds && !selectsBounds(g.box, ...bounds)) continue;
        if (route && (g.box.crossing || !bounds) && !selectsRoute(g.box, route))
          continue;
        set.add(id);
      }
      active = [...selected].at(-1) ?? null;
      paint();
      return;
    }
    let q = pt(e);
    if (
      (e.shiftKey && ["move", "draw", "vertex", "pin"].includes(g.kind)) ||
      (grid.orthogonal && g.kind === "draw" && tool === "line")
    )
      q = orthoPoint(g.start, q);
    const [x, y] = q;
    let dx = x - g.start[0],
      dy = y - g.start[1];
    const part = draft.parts[active];
    if (g.kind === "resize") {
      const [X, Y] = raw(e);
      resize(snap(X), snap(Y), g.original);
    }
    if (g.kind === "pin") {
      const a = draft.pins.find((a) => a.port === g.port),
        old = g.original;
      if (g.which === "label") {
        const [lx, ly] = labelPosition(old);
        a.labelDx = (old.labelDx ?? 0) + limit(snap(lx + dx), 0, width()) - lx;
        a.labelDy = (old.labelDy ?? 0) + limit(snap(ly + dy), 0, height()) - ly;
      } else if (g.which === "both") {
        dx = limit(
          snap(old.x + dx) - old.x,
          -Math.min(old.x, old.tx),
          width() - Math.max(old.x, old.tx),
        );
        dy = limit(
          snap(old.y + dy) - old.y,
          -Math.min(old.y, old.ty),
          height() - Math.max(old.y, old.ty),
        );
        Object.assign(a, {
          x: old.x + dx,
          y: old.y + dy,
          tx: old.tx + dx,
          ty: old.ty + dy,
        });
      } else if (g.which === "anchor") {
        a.x = x;
        a.y = y;
      } else {
        a.tx = x;
        a.ty = y;
      }
      const X = a.x - a.tx,
        Y = a.y - a.ty;
      if (g.which !== "label" && (X || Y))
        a.side =
          Math.abs(X) >= Math.abs(Y)
            ? X < 0
              ? "left"
              : "right"
            : Y < 0
              ? "top"
              : "bottom";
    } else if (g.kind === "vertex") {
      part.commands[g.c][g.j] = x;
      part.commands[g.c][g.j + 1] = y;
    } else if (g.kind === "move") {
      const box = g.limits;
      dx = limit(snap(box[0] + dx) - box[0], -box[0], width() - box[2]);
      dy = limit(snap(box[1] + dy) - box[1], -box[1], height() - box[3]);
      for (const [i, p] of g.originals) {
        draft.parts[i] = structuredClone(p);
        mapPart(draft.parts[i], (x, y) => [x + dx, y + dy]);
      }
      for (const old of g.pins) {
        const a = draft.pins.find((p) => p.port === old.port);
        if (selectedPins.has(a.port))
          Object.assign(a, {
            x: old.x + dx,
            y: old.y + dy,
            tx: old.tx + dx,
            ty: old.ty + dy,
          });
        else {
          a.labelDx = (old.labelDx ?? 0) + dx;
          a.labelDy = (old.labelDy ?? 0) + dy;
        }
      }
    } else if (g.kind === "draw") {
      if (tool === "pen") {
        const last = part.commands.at(-1);
        if (x !== last[1] || y !== last[2]) part.commands.push(["L", x, y]);
      } else draft.parts[active] = newFigure(tool, g.start, q);
    }
    paint();
  };
  paper.onpointerup = (e) => {
    if (g) {
      if (g.kind === "pan") {
        if (e.pointerId !== g.pointer) return;
        delete paper.dataset.panning;
      } else remember(g.before);
      g = null;
      paint();
    }
  };
  paper.onpointercancel = cancelDrag;
  paper.oncontextmenu = (e) => {
    if (!["line", "curve", "pen"].includes(tool)) return;
    e.preventDefault();
    cancelDrag();
    tool = "select";
    resetSel();
    paint();
  };
  function rotate() {
    const parts = [...selected].map((i) => draft.parts[i]);
    if (!parts.length) return;
    const [l, t, r, b] = bounds(parts),
      cx = (l + r) / 2,
      cy = (t + b) / 2;
    change(() => {
      for (const part of parts) {
        mapPart(part, (x, y) => [cx - (y - cy), cy + x - cx]);
        if (part.text !== undefined)
          part.angle = ((part.angle ?? 0) + 90) % 360;
      }
      fitParts(parts);
    });
  }
  function fitParts(parts) {
    const [l, t, r, b] = bounds(parts),
      dx = Math.max(0, -l),
      dy = Math.max(0, -t);
    for (const part of parts) mapPart(part, (x, y) => [x + dx, y + dy]);
    draft.width = Math.max(width(), Math.min(symbolSizeLimit, r + dx));
    draft.height = Math.max(height(), Math.min(symbolSizeLimit, b + dy));
  }
  window.addEventListener(
    "keydown",
    (e) => {
      if (prompt.open) return;
      const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
      const k = e.key.toLowerCase(),
        ctrl = e.ctrlKey || e.metaKey;
      if (k === "escape") {
        e.preventDefault();
        if (g) cancelDrag();
        else if (typing) e.target.blur();
        else if (tool !== "select" || selectionSize()) {
          tool = "select";
          resetSel();
          paint();
        } else ask();
        return;
      }
      if (typing || g) return;
      if (ctrl && ["z", "y", "c", "v"].includes(k)) {
        e.preventDefault();
        if (k === "z" || k === "y") history(k === "z" && !e.shiftKey);
        if (k === "c")
          clipboard = structuredClone([...selected].map((i) => draft.parts[i]));
        if (k === "v" && clipboard.length)
          change(() => {
            resetSel();
            const parts = structuredClone(clipboard);
            for (const part of parts) {
              mapPart(part, (x, y) => [x + grid.size, y + grid.size]);
              active = draft.parts.push(part) - 1;
              selected.add(active);
            }
            fitParts(parts);
            clipboard = structuredClone(parts);
          });
      } else if (!ctrl && !e.altKey && e.shiftKey && ["x", "y"].includes(k)) {
        e.preventDefault();
        if (e.repeat || !selectionSize()) return;
        const horizontal = k === "y";
        const [l, t, r, b] = moveSelection().limits;
        const reflect = reflection(horizontal, horizontal ? l + r : t + b);
        change(() => {
          for (const i of selected) mirrorPart(draft.parts[i], reflect);
          for (const pin of draft.pins)
            if (selectedPins.has(pin.port) || selectedLabels.has(pin.port))
              mirrorPin(pin, reflect, horizontal, !selectedPins.has(pin.port));
        });
      } else if (k === "delete") {
        e.preventDefault();
        remove();
      } else if (k === " " && !e.repeat) {
        e.preventDefault();
        rotate();
      }
    },
    listen,
  );
  const ungrid = gridControl($("symbol-grid-controls"), paint);
  page.tabIndex = -1;
  page.focus();
}
