import { expect, test } from "@playwright/test";

// Read-only views (slice S2) against a mocked Tauri IPC layer.
//
// The fixture mirrors the Rust-side sample tree: root "fixture" totals
// 360 bytes with children sub (210), a.txt (100) and b.log (50);
// extension stats txt 300 x2, log 50 x1, bin 10 x1; top files c.txt 200,
// a.txt 100, b.log 50, d.bin 10. All percentages asserted below derive
// from these numbers.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const node = (
      id: number,
      parent: number | null,
      name: string,
      size: number,
      is_dir: boolean,
      children_count: number,
    ) => ({
      id,
      parent,
      name,
      size_logical: size,
      size_allocated: size,
      mtime_unix: 0,
      is_dir,
      children_count,
    });

    const root = node(0, null, "fixture", 360, true, 3);
    const rootChildren = [
      node(1, 0, "sub", 210, true, 2),
      node(2, 0, "a.txt", 100, false, 0),
      node(3, 0, "b.log", 50, false, 0),
    ];
    const subChildren = [
      node(4, 1, "c.txt", 200, false, 0),
      node(5, 1, "d.bin", 10, false, 0),
    ];
    const extensionStats = [
      { extension: "txt", total_size: 300, count: 2 },
      { extension: "log", total_size: 50, count: 1 },
      { extension: "bin", total_size: 10, count: 1 },
    ];
    const topFiles = [
      node(4, 1, "c.txt", 200, false, 0),
      node(2, 0, "a.txt", 100, false, 0),
      node(3, 0, "b.log", 50, false, 0),
      node(5, 1, "d.bin", 10, false, 0),
    ];

    const internals = {
      invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
        switch (cmd) {
          case "scan_start":
            return null;
          case "scan_status":
            return false;
          case "index_node":
            return root;
          case "index_children": {
            const nodeId = (args.nodeId as number | null) ?? null;
            const offset = (args.offset as number) ?? 0;
            const limit = (args.limit as number) ?? 100;
            const all =
              nodeId === null || nodeId === 0
                ? rootChildren
                : nodeId === 1
                  ? subChildren
                  : [];
            return all.slice(offset, offset + limit);
          }
          case "index_extension_stats":
            return extensionStats;
          case "index_top_files": {
            const limit = (args.limit as number) ?? 100;
            return topFiles.slice(0, limit);
          }
          default:
            return null;
        }
      },
    };
    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ =
      internals;
  });
});

test("scan renders tree percents, extension panel and top files", async ({ page }) => {
  await page.goto("/");
  await page.getByPlaceholder(/Path to scan/).fill("/fixture");
  await page.getByRole("button", { name: "Scan" }).click();

  // Tree: sub is 210 of the 360-byte root = 58.3%.
  const subRow = page.locator(".tree-list li", { hasText: "sub" });
  await expect(subRow).toContainText("58.3%");
  await expect(subRow).toContainText("210 B");

  // Extensions: txt is 300 of 360 = 83.3%.
  const extPanel = page.locator(".extension-panel");
  await expect(extPanel).toContainText("txt");
  await expect(extPanel).toContainText("83.3%");

  // Top files: c.txt first, 200 bytes.
  const topPanel = page.locator(".top-files-panel");
  await expect(topPanel.locator("li").first()).toContainText("c.txt");
  await expect(topPanel.locator("li").first()).toContainText("200 B");
});
