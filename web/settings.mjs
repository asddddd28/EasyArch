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

const releasesEndpoint =
  "https://api.github.com/repos/asddddd28/EasyArch/releases/latest";

function stableVersion(value) {
  const match =
    /^(?:v)?(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:\+[\w.-]+)?$/i.exec(
      value,
    );
  if (!match) throw Error("版本号格式无效");
  return match.slice(1, 4).map(Number);
}

async function latestVersion(desktop) {
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 10000);
  let failure;
  try {
    const response = await fetch(releasesEndpoint, {
      signal: abort.signal,
      headers: { Accept: "application/vnd.github+json" },
      cache: "no-store",
    });
    if (response.status === 404) return null;
    if (!response.ok) {
      const limited = response.status === 429 ||
        (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0");
      throw Error(limited ? "当前网络出口的 GitHub API 请求已达限额" :
        "GitHub API 返回 HTTP " + response.status);
    }
    return stableVersion((await response.json()).tag_name);
  } catch (error) {
    failure = error.name === "AbortError" ? "连接 GitHub API 超时" :
      error instanceof TypeError ? "无法连接 GitHub API" : error.message;
  } finally {
    clearTimeout(timeout);
  }
  if (!desktop) throw Error(failure);
  try {
    return stableVersion(await desktop.invoke("latest_release_tag"));
  } catch (error) {
    throw Error(failure + "；" + (error?.message ?? String(error)));
  }
}

function initUpdateCheck(field, saveForUpdate) {
  const button = field("check-updates"),
    message = field("update-status"),
    release = field("update-release");
  const desktop = window.__TAURI__?.core ?? window.__TAURI_INTERNALS__;
  const install = field("install-update");
  let candidate, ready = false;
  install.onclick = async () => {
    if (!desktop || !candidate || install.disabled) return;
    install.disabled = button.disabled = true;
    try {
      if (ready) {
        if (!await saveForUpdate()) {
          message.textContent = "工程尚未保存，更新包已保留。";
          return;
        }
        message.textContent = "正在安装更新，请完成系统提示…";
        await desktop.invoke("install_update", { version: candidate });
      } else {
        message.textContent = "正在下载并校验 v" + candidate + "…";
        const file = await desktop.invoke("prepare_update", { version: candidate });
        ready = true;
        install.textContent = file.endsWith(".msi") ? "保存并启动安装程序" : "保存、安装并重启";
        message.textContent = file + " 已通过 SHA-256 校验。";
      }
    } catch (error) {
      message.textContent = "更新失败：" + (error?.message ?? String(error));
      release.hidden = false;
    } finally {
      install.disabled = button.disabled = false;
    }
  };
  if (desktop)
    release.onclick = async (event) => {
      event.preventDefault();
      try {
        await desktop.invoke("open_release_page");
      } catch {
        message.textContent =
          "无法打开浏览器。可访问 github.com/asddddd28/EasyArch/releases";
      }
    };
  button.onclick = async () => {
    button.disabled = true;
    candidate = null;
    ready = false;
    install.hidden = true;
    install.textContent = "下载更新";
    release.hidden = true;
    message.hidden = false;
    message.textContent = "正在检查更新…";
    try {
      const latest = await latestVersion(desktop);
      if (!latest) {
        message.textContent = "GitHub 暂无正式发布版本。";
        return;
      }
      const installed = stableVersion(
        document
          .querySelector("footer .version")
          .textContent.trim()
          .split(/\s+/)
          .at(-1),
      );
      const firstDifference = latest.findIndex((n, i) => n !== installed[i]);
      const newer =
        firstDifference >= 0 &&
        latest[firstDifference] > installed[firstDifference];
      message.textContent = newer
        ? "发现新版本 v" +
          latest.join(".") +
          "，当前为 v" +
          installed.join(".") +
          "。"
        : firstDifference < 0
          ? "当前已是最新正式版 v" + latest.join(".") + "。"
          : "当前版本高于最新正式版 v" + latest.join(".") + "。";
      release.hidden = !newer;
      candidate = newer ? latest.join(".") : null;
      install.hidden = !desktop || !newer;
    } catch (error) {
      message.textContent = error.message + "。可稍后重试或打开发布页。";
      release.hidden = false;
    } finally {
      button.disabled = false;
    }
  };
}

export function initSettings(getInfo, saveForUpdate) {
  const dialog = document.querySelector("#settings-dialog");
  const form = dialog.querySelector("form");
  const field = (id) => dialog.querySelector("#" + id);
  initUpdateCheck(field, saveForUpdate);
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
      ? /Linux/i.test(navigator.userAgent)
        ? "Linux 桌面 · Tauri / WebKitGTK"
        : "Windows 桌面 · Tauri / WebView2"
      : "浏览器";
    field("settings-project").textContent = info.project;
    error.hidden = true;
    dialog.showModal();
    choices.querySelector("input:checked").focus();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    if (field("install-update").disabled) return;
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
    if (field("install-update").disabled) return;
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
