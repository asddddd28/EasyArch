export function selectionBox(a, b) {
  return {
    left: Math.min(a.x, b.x),
    right: Math.max(a.x, b.x),
    top: Math.min(a.y, b.y),
    bottom: Math.max(a.y, b.y),
    crossing: b.x < a.x,
  };
}

export function selectsBounds(box, x, y, w, h) {
  if (box.crossing)
    return (
      x <= box.right && x + w >= box.left && y <= box.bottom && y + h >= box.top
    );
  return (
    x >= box.left && x + w <= box.right && y >= box.top && y + h <= box.bottom
  );
}

// Intersect the segment's parameter interval with the two axis-aligned slabs.
function crossesSegment(box, a, b) {
  let start = 0,
    end = 1;
  for (const [axis, low, high] of [
    [0, box.left, box.right],
    [1, box.top, box.bottom],
  ]) {
    const delta = b[axis] - a[axis];
    if (!delta) {
      if (a[axis] < low || a[axis] > high) return false;
      continue;
    }
    const u = (low - a[axis]) / delta,
      v = (high - a[axis]) / delta;
    start = Math.max(start, Math.min(u, v));
    end = Math.min(end, Math.max(u, v));
    if (start > end) return false;
  }
  return true;
}

export function selectsRoute(box, points) {
  if (!points.length) return false;
  if (!box.crossing)
    return points.every(([x, y]) => selectsBounds(box, x, y, 0, 0));
  return points.some((b, i) =>
    crossesSegment(box, points[Math.max(0, i - 1)], b),
  );
}

export function marqueeMarkup(b) {
  return (
    '<rect class="marquee ' +
    (b.crossing ? "crossing" : "window") +
    '" x="' +
    b.left +
    '" y="' +
    b.top +
    '" width="' +
    (b.right - b.left) +
    '" height="' +
    (b.bottom - b.top) +
    '" pointer-events="none" vector-effect="non-scaling-stroke"/>'
  );
}
