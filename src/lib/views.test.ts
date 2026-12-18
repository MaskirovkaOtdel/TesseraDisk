import { describe, expect, it } from "vitest";
import { extensionRows, percentOf, topFileRows } from "./views";

// Fixture numbers shared with the Playwright spec: a 360-byte root.
const ROOT_TOTAL = 360;

describe("percentOf", () => {
  it("computes a numeric share", () => {
    expect(percentOf(210, ROOT_TOTAL)).toBeCloseTo(58.333, 2);
    expect(percentOf(360, ROOT_TOTAL)).toBe(100);
    expect(percentOf(0, ROOT_TOTAL)).toBe(0);
  });

  it("is 0 when the total is 0 or invalid", () => {
    expect(percentOf(100, 0)).toBe(0);
    expect(percentOf(Number.NaN, ROOT_TOTAL)).toBe(0);
    expect(percentOf(100, Number.NaN)).toBe(0);
  });
});

describe("extensionRows", () => {
  it("shapes rows with labels and percents of the root total", () => {
    const rows = extensionRows(
      [
        { extension: "txt", total_size: 300, count: 2 },
        { extension: "log", total_size: 50, count: 1 },
        { extension: "", total_size: 10, count: 1 },
      ],
      ROOT_TOTAL,
    );
    expect(rows.map((r) => r.label)).toEqual(["txt", "log", "(none)"]);
    expect(rows[0].percent).toBe("83.3%");
    expect(rows[0].percentValue).toBeCloseTo(83.333, 2);
    expect(rows[0].total_size).toBe(300);
    expect(rows[0].count).toBe(2);
    expect(rows[1].percent).toBe("13.9%");
    expect(rows[2].extension).toBe("");
  });

  it("handles an empty stats list and a zero root total", () => {
    expect(extensionRows([], ROOT_TOTAL)).toEqual([]);
    const rows = extensionRows([{ extension: "txt", total_size: 5, count: 1 }], 0);
    expect(rows[0].percent).toBe("0.0%");
    expect(rows[0].percentValue).toBe(0);
  });
});

describe("topFileRows", () => {
  it("shapes rows preserving order, with percents of the root total", () => {
    const rows = topFileRows(
      [
        { name: "c.txt", size_logical: 200 },
        { name: "a.txt", size_logical: 100 },
        { name: "b.log", size_logical: 50 },
        { name: "d.bin", size_logical: 10 },
      ],
      ROOT_TOTAL,
    );
    expect(rows.map((r) => r.name)).toEqual(["c.txt", "a.txt", "b.log", "d.bin"]);
    expect(rows[0].percent).toBe("55.6%");
    expect(rows[0].size_logical).toBe(200);
    expect(rows[3].percent).toBe("2.8%");
  });
});
