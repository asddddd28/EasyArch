const paths = {
  arc: "M2 19 11 3h2l9 16M7 14h10",
  chip: "M5 5h14v14H5zM8 2v3m4-3v3m4-3v3M8 19v3m4-3v3m4-3v3M2 8h3m-3 4h3m-3 4h3m14-8h3m-3 4h3m-3 4h3",
  module: "M4 5h16v14H4zM1 9h3m-3 6h3m16-6h3m-3 6h3",
  input: "M2 6h10l6 6-6 6H2zM18 12h4",
  output: "M2 12h5M7 6h9l6 6-6 6H7z",
  clock: "M2 16h5V6h6v10h6V6h3",
  constant: "M3 17h5V7h8v10h5",
  reg: "M5 4h14v16H5zM8 8h8m-8 4h8m-8 4h8",
  mux: "m6 3 13 4v10L6 21zM2 8h4m-4 8h4m13-4h3",
  and: "M4 5h7a7 7 0 0 1 0 14H4zM1 9h3m-3 6h3m14-3h4",
  xor: "M4 4q6 8 0 16m4-15q8 0 13 7-5 7-13 7 5-7 0-14z",
  layers: "m2 8 10-5 10 5-10 5zM3 12l9 5 9-5M3 16l9 5 9-5",
  folder: "M3 6h6l2 3h10v11H3z",
  save: "M4 3h13l4 4v14H3V3zM7 3v7h10V3M7 21v-7h10v7",
  export: "M12 15V3m-4 4 4-4 4 4M4 13v7h16v-7",
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  zoom: "M9 5a5 5 0 1 0 0 10 5 5 0 0 0 0-10m4 9 6 6",
  fit: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
  cursor: "m5 3 14 10-7 1-3 7z",
  hand: "M6 13V7q2-3 3 0v5-8q2-3 3 0v8-9q2-2 3 1v8-6q2-2 3 1v8q0 7-6 7-3 0-5-3l-4-6q0-3 3 0z",
  undo: "m8 5-6 6 6 6M3 11h10q7 0 7 7",
  redo: "m16 5 6 6-6 6m5-6h-10q-7 0-7 7",
  chev: "m9 5 7 7-7 7",
  down: "m6 9 6 6 6-6",
  search: "M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14m5 12 6 6",
  settings: "M3 7h7m5 0h6M3 17h12m4 0h2M10 4v6m5 4v6",
  file: "M5 3h9l5 5v13H5zM14 3v6h5",
  text: "M3 5h18M12 5v15m-5 0h10M3 5v3m18-3v3",
  link: "M10 14l4-4m-5 2-2 2a3 3 0 0 0 4 4l3-3m-4-6 3-3a3 3 0 0 1 5 4l-2 2",
  image: "M3 3h18v18H3zM3 17l5-5 3 3 4-6 6 8M8 7h1v1H8z",
  shapes: "M2 11 7 2l5 9zM3 14h8v8H3zM21 15a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
  line: "M3 20 21 4",
  rect: "M3 5h18v14H3z",
  circle: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0",
  ellipse: "M22 12a10 6 0 1 1-20 0 10 6 0 0 1 20 0",
  arrow: "m3 20 17-16m-9 0h9v9",
  wire: "M3 17h7V7h11",
  check: "m4 12 5 5L20 6",
  grid: "M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z",
  close: "m5 5 14 14M19 5 5 19",
  edit: "m4 16 12-12 4 4L8 20l-5 1z",
  copy: "M8 8h12v13H8zM4 16H3V3h12v2",
  trash: "M3 6h18M8 6V3h8v3M6 6l1 15h10l1-15",
  tree: "M4 3v15h6M4 8h6m0-3h10v6H10zm0 10h10v6H10z",
  book: "M4 4h15v16H4zM8 4v16",
  home: "m3 11 9-8 9 8M5 10v11h14V10",
  keyboard: "M2 5h20v14H2zM5 9h1m3 0h1m3 0h1m3 0h1M6 15h12",
  dot: "M12 12h.01",
  more: "M5 12h.01m7 0h.01m7 0h.01",
};
export function icon(k, size = 17) {
  return (
    '<svg aria-hidden="true" width="' +
    size +
    '" height="' +
    size +
    '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    (paths[k] || paths.module) +
    '"/></svg>'
  );
}
export const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
