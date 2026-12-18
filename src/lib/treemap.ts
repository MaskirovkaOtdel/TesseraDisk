// Squarified treemap layout (Bruls, Huijsen and van Wijk).
//
// Pure functions only: given item sizes and a container rectangle,
// produce one rect per item, aligned with the input order. Zero-size
// items get a zero rect (they have no area). The frontend draws the
// rects on a canvas; nothing here touches the DOM.

export interface LayoutItem {
  size: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const ZERO_RECT: Rect = { x: 0, y: 0, width: 0, height: 0 };

interface ScaledItem {
  index: number;
  area: number;
}

/** Worst (largest) aspect ratio among the rects of `row` when laid out
 *  along a strip of length `side`. Lower is squarer. */
function worstAspect(row: ScaledItem[], side: number): number {
  if (row.length === 0 || side <= 0) return Number.POSITIVE_INFINITY;
  let sum = 0;
  let max = 0;
  let min = Number.POSITIVE_INFINITY;
  for (const item of row) {
    sum += item.area;
    if (item.area > max) max = item.area;
    if (item.area < min) min = item.area;
  }
  if (sum <= 0 || min <= 0) return Number.POSITIVE_INFINITY;
  const s2 = sum * sum;
  const side2 = side * side;
  return Math.max((side2 * max) / s2, s2 / (side2 * min));
}

/** Lay out one row as a strip along the short side of `rect`, writing
 *  into `rects`, and return the remaining free rectangle. */
function layoutRow(row: ScaledItem[], rect: Rect, rects: Rect[]): Rect {
  const sum = row.reduce((acc, item) => acc + item.area, 0);
  if (rect.width >= rect.height) {
    // Vertical strip on the left, items stacked top to bottom.
    const stripWidth = sum / rect.height;
    let cy = rect.y;
    for (const item of row) {
      const h = item.area / stripWidth;
      rects[item.index] = { x: rect.x, y: cy, width: stripWidth, height: h };
      cy += h;
    }
    return {
      x: rect.x + stripWidth,
      y: rect.y,
      width: rect.width - stripWidth,
      height: rect.height,
    };
  }
  // Horizontal strip on the top, items side by side.
  const stripHeight = sum / rect.width;
  let cx = rect.x;
  for (const item of row) {
    const w = item.area / stripHeight;
    rects[item.index] = { x: cx, y: rect.y, width: w, height: stripHeight };
    cx += w;
  }
  return {
    x: rect.x,
    y: rect.y + stripHeight,
    width: rect.width,
    height: rect.height - stripHeight,
  };
}

/** Squarified layout of `items` inside the container (x, y, width,
 *  height). Rects are returned in input order; zero-size (or invalid)
 *  items receive a zero rect. */
export function layoutTiles(
  items: LayoutItem[],
  x: number,
  y: number,
  width: number,
  height: number,
): Rect[] {
  const rects: Rect[] = items.map(() => ({ ...ZERO_RECT }));
  if (width <= 0 || height <= 0) return rects;

  const scaled: ScaledItem[] = [];
  let total = 0;
  items.forEach((item, index) => {
    if (Number.isFinite(item.size) && item.size > 0) {
      scaled.push({ index, area: item.size });
      total += item.size;
    }
  });
  if (scaled.length === 0 || total <= 0) return rects;

  const scale = (width * height) / total;
  for (const item of scaled) item.area *= scale;

  let remaining: Rect = { x, y, width, height };
  let row: ScaledItem[] = [];
  for (const item of scaled) {
    const side = Math.min(remaining.width, remaining.height);
    if (
      row.length === 0 ||
      worstAspect(row, side) >= worstAspect([...row, item], side)
    ) {
      row.push(item);
    } else {
      remaining = layoutRow(row, remaining, rects);
      row = [item];
    }
  }
  if (row.length > 0) layoutRow(row, remaining, rects);
  return rects;
}

/** Index of the rect containing point (px, py), or -1 when the point
 *  hits no rect (including zero rects). */
export function hitTest(rects: Rect[], px: number, py: number): number {
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (
      r.width > 0 &&
      r.height > 0 &&
      px >= r.x &&
      px < r.x + r.width &&
      py >= r.y &&
      py < r.y + r.height
    ) {
      return i;
    }
  }
  return -1;
}
