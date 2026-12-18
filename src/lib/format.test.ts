import { describe, expect, it } from "vitest";
import { formatBytes, formatPercent } from "./format";

describe("formatBytes", () => {
  it("formats bytes below 1 KB as-is", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
  });

  it("scales to KB, MB and GB", () => {
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(formatBytes(2.5 * 1024 * 1024 * 1024)).toBe("2.5 GB");
  });

  it("handles invalid input", () => {
    expect(formatBytes(-1)).toBe("0 B");
    expect(formatBytes(Number.NaN)).toBe("0 B");
  });
});

describe("formatPercent", () => {
  it("formats a share with one decimal", () => {
    expect(formatPercent(210, 360)).toBe("58.3%");
    expect(formatPercent(300, 360)).toBe("83.3%");
    expect(formatPercent(360, 360)).toBe("100.0%");
    expect(formatPercent(0, 360)).toBe("0.0%");
  });

  it("returns 0.0% when the total is 0 or invalid", () => {
    expect(formatPercent(100, 0)).toBe("0.0%");
    expect(formatPercent(0, 0)).toBe("0.0%");
    expect(formatPercent(Number.NaN, 360)).toBe("0.0%");
    expect(formatPercent(100, Number.NaN)).toBe("0.0%");
  });
});
