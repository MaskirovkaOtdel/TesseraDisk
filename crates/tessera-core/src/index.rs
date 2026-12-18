//! Arena index: the single source of truth for a scan.
//!
//! All views (tree, treemap, extension stats, top files) derive from this
//! index. Nodes are stored in a flat `Vec`; a node's children always have a
//! higher index than the node itself, which makes bottom-up aggregation a
//! single reverse pass.

use std::collections::HashMap;

/// Sentinel parent id for the root node (no parent).
pub const NO_PARENT: u32 = u32::MAX;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Node {
    /// Index of the parent node, or `NO_PARENT` for the root.
    pub parent: u32,
    /// File or directory name (not a full path).
    pub name: String,
    /// Logical size in bytes. For directories this is the aggregate of all
    /// descendants after [`Index::compute_aggregates`] has run.
    pub size_logical: u64,
    /// Allocated size in bytes (same aggregation rule as `size_logical`).
    pub size_allocated: u64,
    /// Modification time in seconds since the Unix epoch.
    /// 0 when the filesystem did not provide one.
    pub mtime_unix: i64,
    pub is_dir: bool,
    pub children_count: u32,
}

/// One tile of a treemap view over a directory's direct children.
/// `node_id` is `None` only for the synthetic "Other" tile that
/// aggregates the children cut off by the tile cap.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TreemapTile {
    pub node_id: Option<u32>,
    pub name: String,
    pub size_logical: u64,
    pub size_allocated: u64,
    pub is_dir: bool,
    pub children_count: u32,
}

#[derive(Debug, Default)]
pub struct Index {
    pub nodes: Vec<Node>,
    /// Non-fatal problems seen during the scan (unreadable entries etc.).
    /// Collected instead of aborting the scan.
    pub errors: Vec<String>,
}

impl Index {
    pub fn new() -> Self {
        Self::default()
    }

    /// Append a node. `parent` must already exist (or be `NO_PARENT` for the
    /// root), which preserves the parent-index < child-index invariant.
    /// Returns the new node's id.
    pub fn add_node(
        &mut self,
        parent: u32,
        name: impl Into<String>,
        size_logical: u64,
        size_allocated: u64,
        mtime_unix: i64,
        is_dir: bool,
    ) -> u32 {
        let id = self.nodes.len() as u32;
        if parent != NO_PARENT {
            self.nodes[parent as usize].children_count += 1;
        }
        self.nodes.push(Node {
            parent,
            name: name.into(),
            size_logical,
            size_allocated,
            mtime_unix,
            is_dir,
            children_count: 0,
        });
        id
    }

    pub fn root_id(&self) -> Option<u32> {
        if self.nodes.is_empty() {
            None
        } else {
            Some(0)
        }
    }

    pub fn node(&self, id: u32) -> Option<&Node> {
        self.nodes.get(id as usize)
    }

    /// Bottom-up aggregation: every directory's size becomes the sum of its
    /// whole subtree. Directory nodes must be created with size 0; file sizes
    /// are taken as given. Runs in O(n) thanks to the arena invariant.
    pub fn compute_aggregates(&mut self) {
        for i in (0..self.nodes.len()).rev() {
            let parent = self.nodes[i].parent;
            if parent != NO_PARENT {
                let logical = self.nodes[i].size_logical;
                let allocated = self.nodes[i].size_allocated;
                let p = &mut self.nodes[parent as usize];
                p.size_logical += logical;
                p.size_allocated += allocated;
            }
        }
    }

    /// Ids of the direct children of `node_id`, sorted by logical size
    /// descending (ties broken by name for determinism).
    pub fn children_of(&self, node_id: u32) -> Vec<u32> {
        let mut ids: Vec<u32> = self
            .nodes
            .iter()
            .enumerate()
            .filter(|(_, n)| n.parent == node_id)
            .map(|(i, _)| i as u32)
            .collect();
        ids.sort_by(|&a, &b| {
            let (na, nb) = (&self.nodes[a as usize], &self.nodes[b as usize]);
            nb.size_logical
                .cmp(&na.size_logical)
                .then_with(|| na.name.cmp(&nb.name))
        });
        ids
    }

    /// Ids of the largest files (directories excluded), size descending.
    pub fn top_files(&self, limit: usize) -> Vec<u32> {
        let mut ids: Vec<u32> = self
            .nodes
            .iter()
            .enumerate()
            .filter(|(_, n)| !n.is_dir)
            .map(|(i, _)| i as u32)
            .collect();
        ids.sort_by(|&a, &b| {
            let (na, nb) = (&self.nodes[a as usize], &self.nodes[b as usize]);
            nb.size_logical
                .cmp(&na.size_logical)
                .then_with(|| na.name.cmp(&nb.name))
        });
        ids.truncate(limit);
        ids
    }

    /// Tiles for a treemap of `node_id`'s direct children, largest first.
    /// Zero-size children are dropped (they would have no area). When the
    /// remaining count exceeds `max_tiles`, the top `max_tiles - 1` are
    /// returned plus one synthetic tile (node_id `None`, name
    /// "Other (N items)") summing the rest, so tile sizes always add up
    /// to the directory total.
    pub fn treemap_tiles(&self, node_id: u32, max_tiles: usize) -> Vec<TreemapTile> {
        if max_tiles == 0 {
            return Vec::new();
        }
        let ids: Vec<u32> = self
            .children_of(node_id)
            .into_iter()
            .filter(|&id| self.nodes[id as usize].size_logical > 0)
            .collect();
        let to_tile = |id: u32| {
            let n = &self.nodes[id as usize];
            TreemapTile {
                node_id: Some(id),
                name: n.name.clone(),
                size_logical: n.size_logical,
                size_allocated: n.size_allocated,
                is_dir: n.is_dir,
                children_count: n.children_count,
            }
        };
        if ids.len() <= max_tiles {
            return ids.into_iter().map(to_tile).collect();
        }
        let mut tiles: Vec<TreemapTile> =
            ids.iter().take(max_tiles - 1).copied().map(to_tile).collect();
        let rest = &ids[max_tiles - 1..];
        tiles.push(TreemapTile {
            node_id: None,
            name: format!("Other ({} items)", rest.len()),
            size_logical: rest.iter().map(|&id| self.nodes[id as usize].size_logical).sum(),
            size_allocated: rest
                .iter()
                .map(|&id| self.nodes[id as usize].size_allocated)
                .sum(),
            is_dir: false,
            children_count: rest.len() as u32,
        });
        tiles
    }

    /// `(extension, total_logical_size, file_count)` over all files, sorted
    /// by total size descending. Files without an extension are grouped
    /// under an empty extension string.
    pub fn extension_stats(&self) -> Vec<(String, u64, u64)> {
        let mut map: HashMap<String, (u64, u64)> = HashMap::new();
        for n in self.nodes.iter().filter(|n| !n.is_dir) {
            let ext = extension_of(&n.name);
            let entry = map.entry(ext).or_default();
            entry.0 += n.size_logical;
            entry.1 += 1;
        }
        let mut out: Vec<(String, u64, u64)> =
            map.into_iter().map(|(e, (s, c))| (e, s, c)).collect();
        out.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        out
    }
}

/// Lowercased extension without the dot; empty string when there is none.
/// A leading-dot name like `.gitignore` counts as extensionless.
pub fn extension_of(name: &str) -> String {
    match name.rfind('.') {
        Some(0) | None => String::new(),
        Some(i) => name[i + 1..].to_lowercase(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_index() -> Index {
        // root/
        //   a.txt 100
        //   b.log 50
        //   sub/
        //     c.txt 200
        //     d.bin 10
        let mut idx = Index::new();
        let root = idx.add_node(NO_PARENT, "root", 0, 0, 0, true);
        idx.add_node(root, "a.txt", 100, 100, 1_700_000_000, false);
        idx.add_node(root, "b.log", 50, 50, 0, false);
        let sub = idx.add_node(root, "sub", 0, 0, 0, true);
        idx.add_node(sub, "c.txt", 200, 200, 0, false);
        idx.add_node(sub, "d.bin", 10, 10, 0, false);
        idx.compute_aggregates();
        idx
    }

    #[test]
    fn aggregates_roll_up_bottom_up() {
        let idx = sample_index();
        let root = idx.node(0).unwrap();
        assert_eq!(root.size_logical, 360);
        let sub = idx
            .nodes
            .iter()
            .find(|n| n.name == "sub")
            .expect("sub exists");
        assert_eq!(sub.size_logical, 210);
        assert_eq!(root.children_count, 3);
    }

    #[test]
    fn mtime_is_stored_on_nodes() {
        let idx = sample_index();
        let a = idx
            .nodes
            .iter()
            .find(|n| n.name == "a.txt")
            .expect("a.txt exists");
        assert_eq!(a.mtime_unix, 1_700_000_000);
        let b = idx
            .nodes
            .iter()
            .find(|n| n.name == "b.log")
            .expect("b.log exists");
        assert_eq!(b.mtime_unix, 0);
    }

    #[test]
    fn children_sorted_by_size_desc() {
        let idx = sample_index();
        let names: Vec<&str> = idx
            .children_of(0)
            .iter()
            .map(|&id| idx.node(id).unwrap().name.as_str())
            .collect();
        assert_eq!(names, vec!["sub", "a.txt", "b.log"]);
    }

    #[test]
    fn top_files_excludes_dirs_and_limits() {
        let idx = sample_index();
        let top = idx.top_files(2);
        let names: Vec<&str> = top
            .iter()
            .map(|&id| idx.node(id).unwrap().name.as_str())
            .collect();
        assert_eq!(names, vec!["c.txt", "a.txt"]);
    }

    #[test]
    fn treemap_tiles_under_cap_returns_all_nonzero() {
        let idx = sample_index();
        let tiles = idx.treemap_tiles(0, 10);
        let names: Vec<&str> = tiles.iter().map(|t| t.name.as_str()).collect();
        assert_eq!(names, vec!["sub", "a.txt", "b.log"]);
        assert!(tiles.iter().all(|t| t.node_id.is_some()));
        let sum: u64 = tiles.iter().map(|t| t.size_logical).sum();
        assert_eq!(sum, 360);
    }

    #[test]
    fn treemap_tiles_cap_adds_other_with_rest_sum() {
        // root with 6 files sized 60, 50, 40, 30, 20, 10 (total 210).
        let mut idx = Index::new();
        let root = idx.add_node(NO_PARENT, "root", 0, 0, 0, true);
        for (i, size) in [60u64, 50, 40, 30, 20, 10].iter().enumerate() {
            idx.add_node(root, format!("f{i}.dat"), *size, *size, 0, false);
        }
        idx.compute_aggregates();

        let tiles = idx.treemap_tiles(root, 3);
        assert_eq!(tiles.len(), 3);
        assert_eq!(tiles[0].size_logical, 60);
        assert_eq!(tiles[1].size_logical, 50);
        let other = &tiles[2];
        assert_eq!(other.node_id, None);
        assert_eq!(other.name, "Other (4 items)");
        assert_eq!(other.size_logical, 40 + 30 + 20 + 10);
        assert_eq!(other.size_allocated, 100);
        assert_eq!(other.children_count, 4);
        assert!(!other.is_dir);
        let sum: u64 = tiles.iter().map(|t| t.size_logical).sum();
        assert_eq!(sum, 210);
    }

    #[test]
    fn treemap_tiles_drops_zero_size_children() {
        let mut idx = Index::new();
        let root = idx.add_node(NO_PARENT, "root", 0, 0, 0, true);
        idx.add_node(root, "empty.txt", 0, 0, 0, false);
        idx.add_node(root, "real.txt", 42, 42, 0, false);
        idx.compute_aggregates();
        let tiles = idx.treemap_tiles(root, 10);
        assert_eq!(tiles.len(), 1);
        assert_eq!(tiles[0].name, "real.txt");
    }

    #[test]
    fn treemap_tiles_100k_nodes_capped_at_200() {
        // Synthetic index built with add_node only: root plus 100k file
        // children with sizes 1..=100000.
        let mut idx = Index::new();
        let root = idx.add_node(NO_PARENT, "root", 0, 0, 0, true);
        let mut total: u64 = 0;
        for i in 1..=100_000u64 {
            idx.add_node(root, format!("file-{i}.dat"), i, i, 0, false);
            total += i;
        }
        idx.compute_aggregates();
        assert_eq!(idx.node(root).unwrap().size_logical, total);

        let tiles = idx.treemap_tiles(root, 200);
        assert_eq!(tiles.len(), 200);
        let sum: u64 = tiles.iter().map(|t| t.size_logical).sum();
        assert_eq!(sum, total);
        let other = tiles.last().unwrap();
        assert_eq!(other.node_id, None);
        assert_eq!(other.name, "Other (99801 items)");
        // Largest child comes first.
        assert_eq!(tiles[0].size_logical, 100_000);
    }

    #[test]
    fn extension_stats_aggregates() {
        let idx = sample_index();
        let stats = idx.extension_stats();
        assert_eq!(stats[0], ("txt".to_string(), 300, 2));
        assert_eq!(stats[1], ("log".to_string(), 50, 1));
        assert_eq!(stats[2], ("bin".to_string(), 10, 1));
    }
}
