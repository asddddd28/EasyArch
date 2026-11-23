export const gridSteps = [2, 4, 8, 16, 32];
export const themes = [
  ["modern", "现代"],
  ["xp", "XP 复古"],
  ["eda", "EDA 工作台"],
];
export const wireWidths = [1, 1.5, 2.2, 3, 4];
export const canvasColors = [
  ["background", "画布背景"],
  ["grid", "网格"],
  ["wire", "导线"],
  ["junction", "端点与连接点"],
  ["outline", "符号轮廓"],
  ["fill", "符号填充"],
  ["label", "实例名与引脚名"],
  ["selectedWire", "选中导线"],
];
const defaultPalette = {
  background: "#f4f6ef",
  grid: "#bac7b9",
  wire: "#69977a",
  junction: "#337848",
  outline: "#273b31",
  fill: "#fffef9",
  label: "#405645",
  selectedWire: "#c57a25",
};
const themeColors = {
  xp: { background: "#fffdf5", grid: "#b9bdc8" },
  eda: { background: "#eef2eb", grid: "#b3c2b8", outline: "#844d40" },
};
export function canvasPalette(theme, palettes = {}) {
  return { ...defaultPalette, ...themeColors[theme], ...palettes[theme] };
}
const key = "easyarc.preferences.v1";
const defaults = {
  theme: "modern",
  visible: true,
  enabled: true,
  size: 8,
  orthogonal: true,
  wireWidth: 2.2,
  palettes: {},
};

export function normalizePreferences(raw) {
  const result = { ...defaults, palettes: {} };
  if (!raw || typeof raw !== "object") return result;
  if (themes.some(([id]) => id === raw.theme)) result.theme = raw.theme;
  if (wireWidths.includes(raw.wireWidth)) result.wireWidth = raw.wireWidth;
  for (const [theme] of themes) {
    const palette = {};
    for (const [key] of canvasColors) {
      const color = raw.palettes?.[theme]?.[key];
      if (typeof color === "string" && /^#[a-f0-9]{6}$/i.test(color))
        palette[key] = color.toLowerCase();
    }
    if (Object.keys(palette).length) result.palettes[theme] = palette;
  }
  if (gridSteps.includes(raw.size)) result.size = raw.size;
  for (const field of ["visible", "enabled", "orthogonal"])
    if (typeof raw[field] === "boolean") result[field] = raw[field];
  return result;
}

function readPreferences() {
  try {
    const raw =
      localStorage.getItem(key) ?? localStorage.getItem("easyarc.grid");
    return normalizePreferences(JSON.parse(raw));
  } catch {
    return { ...defaults };
  }
}
export const preferences = readPreferences();

export function previewAppearance({ theme, visible, palettes, wireWidth }) {
  const style = document.documentElement.style;
  for (const [key, value] of Object.entries(canvasPalette(theme, palettes)))
    style.setProperty("--canvas-" + key, value);
  style.setProperty("--canvas-wire-width", String(wireWidth));
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.gridVisible = String(visible);
}
export function savePreferences(changes) {
  const next = normalizePreferences({ ...preferences, ...changes });
  localStorage.setItem(key, JSON.stringify(next));
  Object.assign(preferences, next);
  previewAppearance(preferences);
  window.dispatchEvent(new Event("easyarch-grid"));
}
