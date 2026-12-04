const svgNS = "http://www.w3.org/2000/svg";

export function diagramSVG(board, markup) {
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("width", "1");
  svg.setAttribute("height", "1");
  Object.assign(svg.style, {
    position: "absolute",
    left: "-10000px",
    pointerEvents: "none",
  });
  svg.innerHTML = "<g>" + markup + "</g>";
  const drawing = svg.firstElementChild;
  drawing
    .querySelectorAll('[data-seg], .mark-hit, [fill="transparent"], title')
    .forEach((el) => el.remove());
  board.append(svg);
  try {
    const bounds = drawing.getBBox();
    const pad = 24;
    const x = Math.floor(bounds.x) - pad,
      y = Math.floor(bounds.y) - pad;
    const width = Math.ceil(bounds.x + bounds.width) + pad - x;
    const height = Math.ceil(bounds.y + bounds.height) + pad - y;
    svg.setAttribute("width", width);
    svg.setAttribute("height", height);
    svg.setAttribute("viewBox", [x, y, width, height].join(" "));
    const background = document.createElementNS(svgNS, "rect");
    for (const [key, value] of Object.entries({
      x,
      y,
      width,
      height,
      fill: getComputedStyle(board).backgroundColor,
    }))
      background.setAttribute(key, value);
    svg.prepend(background);
    const props = [
      "fill",
      "stroke",
      "stroke-width",
      "stroke-linejoin",
      "stroke-linecap",
      "stroke-dasharray",
      "font-family",
      "font-size",
      "font-weight",
      "dominant-baseline",
      "text-anchor",
    ];
    for (const el of drawing.querySelectorAll(
      "path, polyline, line, rect, circle, ellipse, polygon, text, tspan",
    )) {
      const computed = getComputedStyle(el);
      const values = props.map((prop) => computed.getPropertyValue(prop));
      props.forEach((prop, i) => el.style.setProperty(prop, values[i]));
    }
    svg.removeAttribute("style");
    return {
      width,
      height,
      blob: new Blob([new XMLSerializer().serializeToString(svg)], {
        type: "image/svg+xml;charset=utf-8",
      }),
    };
  } finally {
    svg.remove();
  }
}

async function rasterize({ blob, width, height }) {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(Error("无法渲染图纸"));
      image.src = url;
    });
    // Bound both dimensions and total memory for very large sheets.
    const ratio = Math.min(
      3,
      8192 / Math.max(width, height),
      Math.sqrt(24_000_000 / (width * height)),
    );
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function encodeCanvas(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(Error("无法编码图纸"))),
      type,
      quality,
    );
  });
}

// Single-page PDF with an embedded JPEG. Offsets and stream lengths count bytes.
export function diagramPDF(jpeg, width, height) {
  const [pageWidth, pageHeight] = width > height ? [842, 595] : [595, 842];
  const scale = Math.min((pageWidth - 36) / width, (pageHeight - 36) / height);
  const w = width * scale,
    h = height * scale;
  const placement = [w, 0, 0, h, (pageWidth - w) / 2, (pageHeight - h) / 2]
    .map((v) => v.toFixed(4))
    .join(" ");
  const commands = `q\n${placement} cm\n/Sheet Do\nQ\n`;
  const parts = [],
    offsets = [0];
  let size = 0;
  function append(value) {
    // All syntax strings are ASCII, the image stream is an encoded Blob.
    parts.push(value);
    size += typeof value === "string" ? value.length : value.size;
  }
  function object(...content) {
    offsets.push(size);
    append(`${offsets.length - 1} 0 obj\n`);
    content.forEach(append);
    append("\nendobj\n");
  }
  append("%PDF-1.4\n");
  object("<< /Type /Catalog /Pages 2 0 R >>");
  object("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  object(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Sheet 4 0 R >> >> /Contents 5 0 R >>`,
  );
  object(
    `<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.size} >>\nstream\n`,
    jpeg,
    "\nendstream",
  );
  object(`<< /Length ${commands.length} >>\nstream\n${commands}endstream`);
  const xref = size;
  append(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (const offset of offsets.slice(1))
    append(String(offset).padStart(10, "0") + " 00000 n \n");
  append(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
  );
  return new Blob(parts, { type: "application/pdf" });
}

export async function exportDiagram(svg, format) {
  if (format === "svg") return svg.blob;
  const canvas = await rasterize(svg);
  if (format === "png") return encodeCanvas(canvas, "image/png");
  const jpeg = await encodeCanvas(canvas, "image/jpeg", 0.96);
  return diagramPDF(jpeg, canvas.width, canvas.height);
}
