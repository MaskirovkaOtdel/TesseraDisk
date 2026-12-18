import { describe, expect, it } from "vitest";
import { hitTest, layoutTiles, type Rect } from "./treemap";

const EPS = 1e-6;

function area(r: Rect): number {
  return r.width * r.height;
}

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

const FIXTURE = [{ size: 210 }, { size: 100 }, { size: 50 }];

describe("layoutTiles", () => {
  it("keeps rects inside the container bounds", () => {
    const rects = layoutTiles(FIXTURE, 10, 20, 600, 400);
    expect(rects).toHaveLength(3);
    for (const r of rects) {
      expect(r.x).toBeGreaterThanOrEqual(10 - EPS);
      expect(r.y).toBeGreaterThanOrEqual(20 - EPS);
      expect(r.x + r.width).toBeLessThanOrEqual(610 + 1e-4);
      expect(r.y + r.height).toBeLessThanOrEqual(420 + 1e-4);
      expect(r.width).toBeGreaterThan(0);
      expect(r.height).toBeGreaterThan(0);
    }
  });

  it("produces no pairwise overlaps", () => {
    const items = [
      { size: 500 },
      { size: 300 },
      { size: 180 },
      { size: 90 },
      { size: 45 },
      { size: 20 },
      { size: 7 },
      { size: 3 },
    ];
    const rects = layoutTiles(items, 0, 0, 800, 500);
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        expect(overlapArea(rects[i], rects[j])).toBeLessThan(1e-4);
      }
    }
  });

  it("total rect area approximates the container area", () => {
    const rects = layoutTiles(FIXTURE, 0, 0, 600, 400);
    const total = rects.reduce((acc, r) => acc + area(r), 0);
    expect(Math.abs(total - 600 * 400)).toBeLessThan(600 * 400 * 0.001);
  });

  it("rect area ratios match size ratios for 210/100/50", () => {
    const rects = layoutTiles(FIXTURE, 0, 0, 600, 400);
    const areas = rects.map(area);
    const ratio = (a: number, b: number) => a / b;
    expect(ratio(areas[0], areas[1])).toBeCloseTo(210 / 100, 1);
    expect(ratio(areas[0], areas[2])).toBeCloseTo(210 / 50, 1);
    expect(ratio(areas[1], areas[2])).toBeCloseTo(100 / 50, 1);
  });

  it("gives zero-size items a zero rect and keeps order", () => {
    const rects = layoutTiles(
      [{ size: 100 }, { size: 0 }, { size: 50 }],
      0,
      0,
      300,
      200,
    );
    expect(rects[1]).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    expect(area(rects[0])).toBeGreaterThan(0);
    expect(area(rects[2])).toBeGreaterThan(0);
    const total = area(rects[0]) + area(rects[2]);
    expect(Math.abs(total - 300 * 200)).toBeLessThan(1);
  });
});

describe("hitTest", () => {
  const rects = layoutTiles(FIXTURE, 0, 0, 600, 400);

  it("hits the rect containing the point", () => {
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i];
      const cx = r.x + r.width / 2;
      const cy = r.y + r.height / 2;
      expect(hitTest(rects, cx, cy)).toBe(i);
    }
  });

  it("misses points outside the container", () => {
    expect(hitTest(rects, -5, 100)).toBe(-1);
    expect(hitTest(rects, 100, -5)).toBe(-1);
    expect(hitTest(rects, 10_000, 10_000)).toBe(-1);
  });

  it("never hits a zero rect", () => {
    const withZero = layoutTiles(
      [{ size: 100 }, { size: 0 }],
      0,
      0,
      100,
      100,
    );
    expect(hitTest(withZero, 50, 50)).toBe(0);
    expect(hitTest([{ x: 0, y: 0, width: 0, height: 0 }], 0, 0)).toBe(-1);
  });
});
