import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { formatBytes } from "./lib/format";
import "./App.css";

interface NodeDto {
  id: number;
  parent: number | null;
  name: string;
  size_logical: number;
  size_allocated: number;
  is_dir: boolean;
  children_count: number;
}

const PAGE_SIZE = 100;

// All scan state lives in Rust. React holds only UI state: the root path
// being typed, the selected node, and the current children page.
function App() {
  const [rootPath, setRootPath] = useState("");
  const [scanning, setScanning] = useState(false);
  const [status, setStatus] = useState<string>("");
  const [currentNode, setCurrentNode] = useState<number | null>(null);
  const [crumbs, setCrumbs] = useState<NodeDto[]>([]);
  const [children, setChildren] = useState<NodeDto[]>([]);
  const [page, setPage] = useState(0);
  const pollRef = useRef<number | undefined>(undefined);

  const loadChildren = useCallback(async (nodeId: number | null, pageNum: number) => {
    const rows = await invoke<NodeDto[]>("index_children", {
      nodeId,
      offset: pageNum * PAGE_SIZE,
      limit: PAGE_SIZE,
    });
    setChildren(rows);
  }, []);

  async function startScan() {
    if (!rootPath.trim()) return;
    setStatus("Scanning...");
    setScanning(true);
    setChildren([]);
    setCrumbs([]);
    setCurrentNode(null);
    setPage(0);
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

        <div className="treemap-panel">
          {/* Treemap lands in slice S3: squarified layout drawn on canvas,
              data paged from the Rust index - never DOM tiles. */}
          <canvas className="treemap-canvas" width={640} height={420} />
          <p className="treemap-placeholder">Treemap - S3</p>
        </div>
      </section>
    </main>
  );
}

export default App;
