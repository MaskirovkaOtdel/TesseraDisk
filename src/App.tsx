import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { formatBytes, formatPercent } from "./lib/format";
import { extensionRows, topFileRows } from "./lib/views";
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

const PAGE_SIZE = 100;
const TOP_FILES_LIMIT = 100;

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
  const pollRef = useRef<number | undefined>(undefined);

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
  }

  async function goUp() {
    const next = crumbs.slice(0, -1);
    setCrumbs(next);
    const target = next.length > 0 ? next[next.length - 1].id : null;
    setCurrentNode(target);
    setPage(0);
    await loadChildren(target, 0);
  }

  async function changePage(next: number) {
    setPage(next);
    await loadChildren(currentNode, next);
  }

  // The directory whose children are listed: the deepest crumb, or the
  // scan root at the top level. Tree row percentages are shares of it.
  const currentDir = crumbs.length > 0 ? crumbs[crumbs.length - 1] : rootNode;
  const parentTotal = currentDir?.size_logical ?? 0;
  const rootTotal = rootNode?.size_logical ?? 0;
  const extRows = extensionRows(extStats, rootTotal);
  const fileRows = topFileRows(topFiles, rootTotal);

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
            {/* Treemap lands in slice S3: squarified layout drawn on canvas,
                data paged from the Rust index - never DOM tiles. */}
            <canvas className="treemap-canvas" width={640} height={420} />
            <p className="treemap-placeholder">Treemap - S3</p>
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
