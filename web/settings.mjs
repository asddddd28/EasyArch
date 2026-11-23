import {
  preferences,
  themes,
  gridSteps,
  canvasColors,
  canvasPalette,
  wireWidths,
  previewAppearance,
  savePreferences,
} from "./preferences.mjs";

export function initSettings(getInfo) {
  const dialog = document.querySelector("#settings-dialog");
  const form = dialog.querySelector("form");
  const field = (id) => dialog.querySelector("#" + id);
  const spacing = field("setting-spacing"),
    visible = field("setting-visible"),
    snap = field("setting-snap"),
    ortho = field("setting-ortho"),
    error = field("settings-error");
  const choices = dialog.querySelector(".theme-choices");
  for (const [id, name] of themes) {
    const label = document.createElement("label");
    label.className = "theme-choice";
    label.innerHTML =
      '<input type="radio" name="theme" value="' +
      id +
      '"><span aria-hidden="true" class="theme-sample sample-' +
      id +
      '"><i></i><b></b><em></em></span><span>' +
      name +
      "</span>";
    choices.append(label);
  }
  for (const size of gridSteps)
    spacing.add(new Option(size + " 单位", String(size)));
  const width = field("setting-wire-width");
  for (const value of wireWidths)
    width.add(new Option(value + " 单位", String(value)));
  const colors = field("setting-colors");
  let draftPalettes = {};
  for (const [key, caption] of canvasColors) {
    const label = document.createElement("label");
    const picker = document.createElement("input");
    picker.type = "color";
    picker.name = key;
    label.append(caption, picker);
    colors.append(label);
  }
  function showColors() {
    const palette = canvasPalette(form.elements.theme.value, draftPalettes);
    for (const [key] of canvasColors) form.elements[key].value = palette[key];
  }
  function preview() {
    previewAppearance({
      theme: form.elements.theme.value,
      visible: visible.checked,
      palettes: draftPalettes,
      wireWidth: Number(width.value),
    });
  }
  choices.onchange = () => {
    showColors();
    preview();
  };
  visible.onchange = width.onchange = preview;
  colors.oninput = colors.onchange = (event) => {
    const theme = form.elements.theme.value;
    (draftPalettes[theme] ??= {})[event.target.name] = event.target.value;
    preview();
  };
  field("reset-palette").onclick = () => {
    delete draftPalettes[form.elements.theme.value];
    showColors();
    preview();
  };
  document.querySelector("#settings-button").onclick = () => {
    form.elements.theme.value = preferences.theme;
    draftPalettes = structuredClone(preferences.palettes);
    showColors();
    width.value = String(preferences.wireWidth);
    spacing.value = String(preferences.size);
    visible.checked = preferences.visible;
    snap.checked = preferences.enabled;
    ortho.checked = preferences.orthogonal;
    const info = getInfo();
    field("settings-version").textContent =
      document.querySelector("footer .version").textContent;
    field("settings-runtime").textContent = info.desktop
      ? "Windows 桌面 · Tauri / WebView2"
      : "浏览器";
    field("settings-project").textContent = info.project;
    error.hidden = true;
    dialog.showModal();
    choices.querySelector("input:checked").focus();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    try {
      savePreferences({
        theme: form.elements.theme.value,
        visible: visible.checked,
        palettes: draftPalettes,
        wireWidth: Number(width.value),
        enabled: snap.checked,
        orthogonal: ortho.checked,
        size: Number(spacing.value),
      });
      dialog.close();
    } catch {
      error.textContent = "无法保存本机设置，请检查本机存储后重试。";
      error.hidden = false;
    }
  };
  function cancel() {
    previewAppearance(preferences);
    dialog.close();
  }
  dialog.querySelectorAll("[data-close-settings]").forEach((button) => {
    button.onclick = cancel;
  });
  dialog.oncancel = (event) => {
    event.preventDefault();
    cancel();
  };
  previewAppearance(preferences);
}
