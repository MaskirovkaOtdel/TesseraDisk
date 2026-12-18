import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { formatBytes, formatPercent } from "./lib/format";
import { extensionRows, topFileRows } from "./lib/views";
import { hitTest, layoutTiles, type Rect } from "./lib/treemap";
import "./App.css";

interface NodeDto {
  id: number;
  parent: number | null;
  name: string;
  size_logical: number;
  size_allocated: number;
  mtime_unix: number;
  is_dir: boolean;
  children_count: number;
}

interface ExtensionStatDto {
  extension: string;
  total_size: number;
  count: number;
}

interface TreemapTileDto {
  node_id: number | null;
  name: string;
  size_logical: number;
  size_allocated: number;
  is_dir: boolean;
  children_count: number;
}

const PAGE_SIZE = 100;
const TOP_FILES_LIMIT = 100;
const TREEMAP_MAX_TILES = 200;

/** Deterministic tile fill: directories in a blue family, files in a
 *  teal family, the synthetic Other tile gray; shade varies by name. */
function tileColor(tile: TreemapTileDto): string {
  if (tile.node_id === null) return "#94a3b8";
  let hash = 0;
  for (let i = 0; i < tile.name.length; i++) {
    hash = (hash * 31 + tile.name.charCodeAt(i)) >>> 0;
  }
  const lightness = 42 + (hash % 18);
  return tile.is_dir
    ? `hsl(212 65% ${lightness}%)`
    : `hsl(160 45% ${lightness}%)`;
}

// All scan state lives in Rust. React holds only UI state: the root path
// being typed, the navigation crumbs, the current children page, and the
// shaped rows for the extension and top-files panels.
function App() {
  const [rootPath, setRootPath] = useState("");
  const [scanning, setScanning] = useState(false);
  const [status, setStatus] = useState<string>("");
  const [currentNode, setCurrentNode] = useState<number | null>(null);
  const [crumbs, setCrumbs] = useState<NodeDto[]>([]);
  const [children, setChildren] = useState<NodeDto[]>([]);
  const [page, setPage] = useState(0);
  const [rootNode, setRootNode] = useState<NodeDto | null>(null);
  const [extStats, setExtStats] = useState<ExtensionStatDto[]>([]);
  const [topFiles, setTopFiles] = useState<NodeDto[]>([]);
  const [tiles, setTiles] = useState<TreemapTileDto[]>([]);
  const [hover, setHover] = useState<{ index: number; x: number; y: number } | null>(
    null,
  );
  const pollRef = useRef<number | undefined>(undefined);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rectsRef = useRef<Rect[]>([]);

  const loadChildren = useCallback(async (nodeId: number | null, pageNum: number) => {
    const rows = await invoke<NodeDto[]>("index_children", {
      nodeId,
      offset: pageNum * PAGE_SIZE,
      limit: PAGE_SIZE,
    });
    setChildren(rows);
  }, []);

  // After a scan completes, pull the root DTO (for totals), the extension
  // breakdown and the top-files list - all sliced queries, never the
  // whole index.
  const loadScanSummary = useCallback(async () => {
    const [root, stats, top] = await Promise.all([
      invoke<NodeDto | null>("index_node", { nodeId: null }),
      invoke<ExtensionStatDto[]>("index_extension_stats"),
      invoke<NodeDto[]>("index_top_files", { limit: TOP_FILES_LIMIT }),
    ]);
    setRootNode(root);
    setExtStats(stats);
    setTopFiles(top);
  }, []);

  const loadTreemap = useCallback(async (nodeId: number | null) => {
    const rows =
      (await invoke<TreemapTileDto[]>("index_treemap", {
        nodeId,
        maxTiles: TREEMAP_MAX_TILES,
      })) ?? [];
    setTiles(rows);
    setHover(null);
  }, []);

  async function startScan() {
    if (!rootPath.trim()) return;
    setStatus("Scanning...");
    setScanning(true);
    setChildren([]);
    setCrumbs([]);
    setCurrentNode(null);
    setPage(0);
    setRootNode(null);
    setExtStats([]);
    setTopFiles([]);
    setTiles([]);
    setHover(null);
    try {
      await invoke("scan_start", { root: rootPath.trim() });
    } catch (e) {
      setStatus(String(e));
      setScanning(false);
      return;
    }
    pollRef.current = window.setInterval(async () => {
      const running = await invoke<boolean>("scan_status");
      if (!running) {
        window.clearInterval(pollRef.current);
        setScanning(false);
        setStatus("Scan complete");
        await loadScanSummary();
        await loadChildren(null, 0);
        await loadTreemap(null);
      }
    }, 400);
  }

  useEffect(() => {
    return () => window.clearInterval(pollRef.current);
  }, []);

  async function openDir(node: NodeDto) {
    setCurrentNode(node.id);
    setCrumbs((c) => [...c, node]);
    setPage(0);
    await loadChildren(node.id, 0);
    await loadTreemap(node.id);
  }

  async function goUp() {
    const next = crumbs.slice(0, -1);
    setCrumbs(next);
    const target = next.length > 0 ? next[next.length - 1].id : null;
    setCurrentNode(target);
    setPage(0);
    await loadChildren(target, 0);
    await loadTreemap(target);
  }

  async function changePage(next: number) {
    setPage(next);
    await loadChildren(currentNode, next);
  }

  // Draw the treemap on the canvas at devicePixelRatio resolution.
  // Layout happens in CSS pixels; the context is scaled once per draw.
  const drawTreemap = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cssWidth = canvas.clientWidth;
    const cssHeight = canvas.clientHeight;
    if (cssWidth <= 0 || cssHeight <= 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(cssWidth * dpr);
    canvas.height = Math.round(cssHeight * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssWidth, cssHeight);

    const rects = layoutTiles(
      tiles.map((t) => ({ size: t.size_logical })),
      0,
      0,
      cssWidth,
      cssHeight,
    );
    rectsRef.current = rects;

    tiles.forEach((tile, i) => {
      const r = rects[i];
      if (!r || r.width <= 0 || r.height <= 0) return;
      const gap = r.width > 2 && r.height > 2 ? 1 : 0;
      ctx.fillStyle = tileColor(tile);
      ctx.fillRect(r.x + gap, r.y + gap, r.width - gap * 2, r.height - gap * 2);
      if (hover?.index === i) {
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2;
        ctx.strokeRect(r.x + 1, r.y + 1, r.width - 2, r.height - 2);
      }
      if (r.width >= 60 && r.height >= 14) {
        ctx.fillStyle = "#ffffff";
        ctx.font = "12px system-ui, sans-serif";
        ctx.textBaseline = "top";
        let label = tile.name;
        while (
          label.length > 1 &&
          ctx.measureText(label).width > r.width - 8
        ) {
          label = `${label.slice(0, -2)}…`;
        }
        ctx.fillText(label, r.x + 4, r.y + 3);
        if (r.height >= 30) {
          ctx.font = "11px system-ui, sans-serif";
          ctx.fillText(formatBytes(tile.size_logical), r.x + 4, r.y + 17);
        }
      }
    });
  }, [tiles, hover]);

  useEffect(() => {
    drawTreemap();
    window.addEventListener("resize", drawTreemap);
    return () => window.removeEventListener("resize", drawTreemap);
  }, [drawTreemap]);

  function canvasPoint(e: React.MouseEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function onTreemapMove(e: React.MouseEvent<HTMLCanvasElement>) {
    const { x, y } = canvasPoint(e);
    const index = hitTest(rectsRef.current, x, y);
    if (index < 0) {
      if (hover !== null) setHover(null);
    } else if (hover?.index !== index || hover.x !== x || hover.y !== y) {
      setHover({ index, x, y });
    }
  }

  function onTreemapClick(e: React.MouseEvent<HTMLCanvasElement>) {
    const { x, y } = canvasPoint(e);
    const index = hitTest(rectsRef.current, x, y);
    if (index < 0) return;
    const tile = tiles[index];
    if (!tile || !tile.is_dir || tile.node_id === null) return;
    // Same navigation path as the tree: build the crumb DTO from the
    // tile (its page of tree children may not be loaded).
    void openDir({
      id: tile.node_id,
      parent: currentNode,
      name: tile.name,
      size_logical: tile.size_logical,
      size_allocated: tile.size_allocated,
      mtime_unix: 0,
      is_dir: true,
      children_count: tile.children_count,
    });
  }

  // The directory whose children are listed: the deepest crumb, or the
  // scan root at the top level. Tree row percentages are shares of it.
  const currentDir = crumbs.length > 0 ? crumbs[crumbs.length - 1] : rootNode;
  const parentTotal = currentDir?.size_logical ?? 0;
  const rootTotal = rootNode?.size_logical ?? 0;
  const extRows = extensionRows(extStats, rootTotal);
  const fileRows = topFileRows(topFiles, rootTotal);
  const hoverTile = hover ? tiles[hover.index] : undefined;

  return (
    <main className="app">
      <header className="toolbar">
        <h1>TesseraDisk</h1>
        <input
          className="root-input"
          value={rootPath}
          onChange={(e) => setRootPath(e.currentTarget.value)}
          placeholder="Path to scan, e.g. C:\ or /home/you"
          disabled={scanning}
        />
        <button onClick={startScan} disabled={scanning || !rootPath.trim()}>
          Scan
        </button>
        <span className="status">{status}</span>
      </header>

      <section className="content">
        <div className="tree-panel">
          <div className="crumbs">
            <button onClick={goUp} disabled={crumbs.length === 0}>
              Up
            </button>
            <span>{crumbs.map((c) => c.name).join(" / ") || "Root"}</span>
          </div>
          <ul className="tree-list">
            {children.map((n) => (
              <li key={n.id} className={n.is_dir ? "dir" : "file"}>
                <button
                  className="node-name"
                  onClick={() => n.is_dir && openDir(n)}
                  disabled={!n.is_dir}
                >
                  {n.is_dir ? "📁" : "📄"} {n.name}
                </button>
                <span className="node-percent">
                  {formatPercent(n.size_logical, parentTotal)}
                </span>
                <span className="node-size">{formatBytes(n.size_logical)}</span>
              </li>
            ))}
          </ul>
          <div className="pager">
            <button onClick={() => changePage(page - 1)} disabled={page === 0}>
              Prev
            </button>
            <span>Page {page + 1}</span>
            <button
              onClick={() => changePage(page + 1)}
              disabled={children.length < PAGE_SIZE}
            >
              Next
            </button>
          </div>
        </div>

        <div className="right-panel">
          <div className="treemap-panel">
            {/* Squarified treemap drawn on canvas from the capped tile
                list (index_treemap) - never DOM tiles, never the whole
                index. Clicking a directory tile drills into it. */}
            <canvas
              className="treemap-canvas"
              ref={canvasRef}
              onMouseMove={onTreemapMove}
              onMouseLeave={() => setHover(null)}
              onClick={onTreemapClick}
            />
            {hover && hoverTile && (
              <div
                className="treemap-tooltip"
                style={{ left: hover.x + 14, top: hover.y + 14 }}
              >
                <strong>{hoverTile.name}</strong>
                <br />
                {formatBytes(hoverTile.size_logical)} ·{" "}
                {formatPercent(hoverTile.size_logical, parentTotal)}
              </div>
            )}
          </div>

          <div className="panels">
            <section className="panel extension-panel">
              <h2>Extensions</h2>
              <ul className="panel-list">
                {extRows.map((r) => (
                  <li key={r.extension}>
                    <span className="panel-label">{r.label}</span>
                    <span className="panel-meta">
                      {r.count} files · {r.percent}
                    </span>
                    <span className="panel-size">{formatBytes(r.total_size)}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="panel top-files-panel">
              <h2>Top files</h2>
              <ul className="panel-list">
                {fileRows.map((r, i) => (
                  <li key={`${r.name}-${i}`}>
                    <span className="panel-label">{r.name}</span>
                    <span className="panel-meta">{r.percent}</span>
                    <span className="panel-size">{formatBytes(r.size_logical)}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </section>
    </main>
  );
}

export default App;
