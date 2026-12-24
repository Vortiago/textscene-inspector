import {
  useCallback,
  useMemo,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';
import * as logger from '@textscene/utils/logger';
import type { Scene } from '@textscene/renderer';
import { useExpandedPaths, useExpandedRowActions } from '../TscnPreviewShell/expandedRows.js';
import { useSelectPath, useSelectedPath } from '../TscnPreviewShell/previewSelection.js';
import { useSceneRead } from '@textscene/utils/sceneRead';
import { ROOT_VISIBILITY, TreeNode } from './TreeNode.js';
import { rowsOf, treeReadOf, type TreeRow } from './treeRows.js';
import { useRowVisibility } from './rowVisibility.js';
import styles from './SceneTreeViewer.module.css';

/**
 * `data-node-path` lives on the outer `.node` wrapper, not the treeitem: a
 * copy on the treeitem breaks every `[data-node-path="X"]` query that
 * expects one match per row.
 */
function rowPathFor(row: HTMLElement): string | null {
  return row.closest<HTMLElement>('[data-node-path]')?.dataset.nodePath ?? null;
}

export interface SceneTreeViewerProps {
  scene: Scene;
  /** Fired when a row is double-clicked, with its live path and name, so the host can jump to the source. */
  onNodeReveal?: (path: string, name: string) => void;
  onOpenSubScene?: (scenePath: string) => void;
}

function hasParsedNodes(scene: Scene): boolean {
  const { sceneGraph } = scene.parse();
  return (sceneGraph?.scenes.get(sceneGraph.rootScene)?.nodes.length ?? 0) > 0;
}

export function SceneTreeViewer({ scene, onNodeReveal, onOpenSubScene }: SceneTreeViewerProps) {
  // The parse, not the live tree: an instanced root seats only once its sub-scene loads.
  const hasNodes = useSyncExternalStore(scene.subscribe, () => hasParsedNodes(scene));
  const expandedPaths = useExpandedPaths();
  const expandedRows = useExpandedRowActions();
  const selectedNodePath = useSelectedPath();
  const selectPath = useSelectPath();
  const read = useSceneRead(scene, treeReadOf);
  const root = read && 'root' in read ? read.root : null;
  const visibility = useRowVisibility(scene, root);
  // The eye calls `set_visible` on the node (scene_tree_editor.cpp:241-247).
  const setVisible = useCallback((row: TreeRow, visible: boolean) => {
    row.node.set('visible', visible).then(
      (isWritten) => isWritten || logger.warn(`[SceneTreeViewer] ${row.path} refused visible`),
      (error: unknown) => logger.warn(`[SceneTreeViewer] the eye did not write ${row.path}`, error)
    );
  }, []);

  const [searchTerm, setSearchTerm] = useState('');
  const listedRows = useMemo(() => rowsOf(root), [root]);
  const rowsByPath = useMemo(() => new Map(listedRows.map((row) => [row.path, row])), [listedRows]);

  const term = searchTerm.trim().toLowerCase();

  // `matchingPaths` holds every match and its ancestors, and null means no search.
  const matchingPaths = useMemo<ReadonlySet<string> | null>(() => {
    if (!term) return null;
    const found = new Set<string>();
    for (const { name, type, path, ancestorPaths } of listedRows) {
      if (!name.toLowerCase().includes(term) && !type.toLowerCase().includes(term)) continue;
      found.add(path);
      ancestorPaths.forEach((ancestor) => found.add(ancestor));
    }
    return found;
  }, [term, listedRows]);

  const matches = useCallback(
    (path: string): boolean => matchingPaths === null || matchingPaths.has(path),
    [matchingPaths]
  );

  const handleExpandAll = useCallback(() => {
    expandedRows.set(new Set(listedRows.map((row) => row.path)));
  }, [listedRows, expandedRows]);

  const handleSearchChange = useCallback((e: ChangeEvent<HTMLInputElement>) => {
    setSearchTerm(e.target.value);
  }, []);

  // The WAI-ARIA APG Tree View keyboard pattern, delegated from the container.
  // Arrow keys move focus and selection together, since the app has no
  // focused-but-unselected state, so the roving tab stop follows the selection.
  const handleTreeKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      const currentRow = (e.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]');
      if (!currentRow) return;

      const allRows = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]'));
      const index = allRows.indexOf(currentRow);
      if (index === -1) return;

      const focusAndSelect = (row: HTMLElement | null | undefined) => {
        if (!row) return;
        row.focus();
        const path = rowPathFor(row);
        if (path) selectPath(rowsByPath.get(path)?.nodePath ?? path);
      };

      switch (e.key) {
        case 'ArrowDown':
          e.preventDefault();
          focusAndSelect(allRows[index + 1]);
          break;
        case 'ArrowUp':
          e.preventDefault();
          focusAndSelect(allRows[index - 1]);
          break;
        case 'ArrowRight': {
          e.preventDefault();
          const expanded = currentRow.getAttribute('aria-expanded');
          if (expanded === 'false') {
            const path = rowPathFor(currentRow);
            if (path) expandedRows.toggle(path);
          } else if (expanded === 'true') {
            focusAndSelect(allRows[index + 1]);
          }
          break;
        }
        case 'ArrowLeft': {
          e.preventDefault();
          const expanded = currentRow.getAttribute('aria-expanded');
          const path = rowPathFor(currentRow);
          if (expanded === 'true') {
            if (path) expandedRows.toggle(path);
          } else if (path) {
            // The parent is the nearest ancestor row, not TreeNode's DOM nesting.
            const parentPath = rowsByPath.get(path)?.ancestorPaths.at(-1);
            if (parentPath) {
              focusAndSelect(allRows.find((row) => rowPathFor(row) === parentPath));
            }
          }
          break;
        }
        case 'Home':
          e.preventDefault();
          focusAndSelect(allRows[0]);
          break;
        case 'End':
          e.preventDefault();
          focusAndSelect(allRows[allRows.length - 1]);
          break;
        default:
          break;
      }
    },
    [selectPath, expandedRows, rowsByPath]
  );

  // The selected row is the tab stop only while it renders. Otherwise the root row is, or Tab skips the tree.
  const selectedRow = selectedNodePath === null ? undefined : rowsByPath.get(selectedNodePath);
  const selectedRowRendered =
    selectedRow !== undefined &&
    matches(selectedRow.path) &&
    selectedRow.ancestorPaths.every((path) => expandedPaths.has(path));

  if (read && 'failure' in read) {
    return (
      <div className={styles.root}>
        <div className={styles.empty}>The scene tree did not read: {read.failure}</div>
      </div>
    );
  }
  if (hasNodes && !root) {
    return (
      <div className={styles.root}>
        <div className={styles.empty}>Loading scene…</div>
      </div>
    );
  }

  const shownRoot = root && matches(root.path) ? root : null;

  return (
    <div className={styles.root}>
      <div className={styles.toolbar}>
        <input
          type="search"
          className={styles.search}
          placeholder="Search nodes…"
          value={searchTerm}
          onChange={handleSearchChange}
          aria-label="Search nodes"
        />
        <button
          type="button"
          className={`${styles.controlBtn} ${styles.iconBtn}`}
          onClick={handleExpandAll}
          aria-label="Expand all"
          title="Expand all"
        >
          <span aria-hidden="true">⊞</span>
        </button>
        <button
          type="button"
          className={`${styles.controlBtn} ${styles.iconBtn}`}
          onClick={expandedRows.clear}
          aria-label="Collapse all"
          title="Collapse all"
        >
          <span aria-hidden="true">⊟</span>
        </button>
      </div>

      <div className={styles.tree} role="tree" aria-label="Scene tree" onKeyDown={handleTreeKeyDown}>
        {!root ? (
          <div className={styles.empty}>No nodes to display</div>
        ) : !shownRoot ? (
          <div className={styles.empty}>No nodes match &ldquo;{searchTerm}&rdquo;</div>
        ) : (
          <TreeNode
            row={shownRoot}
            depth={0}
            parentVisibility={ROOT_VISIBILITY}
            visibility={visibility}
            onToggleVisibility={setVisible}
            onNodeReveal={onNodeReveal}
            onOpenSubScene={onOpenSubScene}
            matches={matches}
            isDefaultFocusable={!selectedRowRendered}
          />
        )}
      </div>
    </div>
  );
}
