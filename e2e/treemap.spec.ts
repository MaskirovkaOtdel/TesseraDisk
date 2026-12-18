import { expect, test } from "@playwright/test";

// Canvas treemap (slice S3) against a mocked Tauri IPC layer.
//
// Same 360-byte fixture as e2e/views.spec.ts: root "fixture" with
// children sub (210, dir), a.txt (100) and b.log (50). The treemap
// command returns those children as tiles; sub's tiles are c.txt (200)
// and d.bin (10).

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
    const tile = (
      node_id: number | null,
      name: string,
      size: number,
      is_dir: boolean,
      children_count: number,
    ) => ({
      node_id,
      name,
      size_logical: size,
      size_allocated: size,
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
    const rootTiles = [
      tile(1, "sub", 210, true, 2),
      tile(2, "a.txt", 100, false, 0),
      tile(3, "b.log", 50, false, 0),
    ];
    const subTiles = [
      tile(4, "c.txt", 200, false, 0),
      tile(5, "d.bin", 10, false, 0),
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
          case "index_treemap": {
            const nodeId = (args.nodeId as number | null) ?? null;
            return nodeId === null || nodeId === 0 ? rootTiles : subTiles;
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

test("treemap canvas renders tiles and shows a hover tooltip", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByPlaceholder(/Path to scan/).fill("/fixture");
  await page.getByRole("button", { name: "Scan" }).click();

  // Wait until the scan has rendered (tree shows the root children).
  await expect(
    page.locator(".tree-list li", { hasText: "sub" }),
  ).toContainText("58.3%");

  // The canvas has actually been painted: a blank canvas compresses to
  // a tiny data URL, drawn tiles do not.
  const canvas = page.locator(".treemap-canvas");
  await expect(canvas).toBeVisible();
  const dataUrlLength = await canvas.evaluate(
    (el) => (el as HTMLCanvasElement).toDataURL().length,
  );
  expect(dataUrlLength).toBeGreaterThan(1000);

  // Hovering the canvas center shows a tooltip naming a fixture tile.
  const box = await canvas.boundingBox();
  if (!box) throw new Error("treemap canvas has no bounding box");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const tooltip = page.locator(".treemap-tooltip");
  await expect(tooltip).toBeVisible();
  await expect(tooltip).toContainText(/sub|a\.txt|b\.log/);
});
