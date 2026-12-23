import type { Object3D } from 'three';
import { createExternalStore } from '@textscene/utils/externalStore';
import { perObject } from '@textscene/utils/perObject';
import { parentPathOf, pathUnder } from '../../../utils/nodePath';
import type { SelectionContextValue } from '../../contexts/SelectionContext';
import { isNodeRow, type glbRows } from './glbHierarchy';

type Rows = ReturnType<typeof glbRows>;
type Row = Rows[number];

export class GlbRegistry {
  private readonly roots = new Map<string, { rows: ReadonlyMap<string, Row>; clear: () => void }>();
  readonly version = createExternalStore(0);

  register(rootPath: string, rows: Rows, selection?: SelectionContextValue) {
    this.roots.get(rootPath)?.clear();
    const byPath = new Map(rows.map((row) => [row.path, row]));
    for (const row of rows) {
      if (!selection || !isNodeRow(row)) continue;
      // Picking a skinned mesh names the mesh even when its holder highlights it too.
      const register =
        row.kind === 'node' && row.object !== row.entry.object
          ? selection.registerUnpickableNodeObject
          : selection.registerNodeObject;
      register(pathUnder(rootPath, row.path), row.object);
    }
    const clear = () => {
      if (!selection) return;
      for (const row of rows) {
        const path = pathUnder(rootPath, row.path);
        if (selection.nodeObjectMap.get(path) === row.object) selection.unregisterNodeObject(path);
      }
    };
    this.roots.set(rootPath, { rows: byPath, clear });
    this.version.set(this.version.get() + 1);
    return () => {
      if (this.roots.get(rootPath)?.rows !== byPath) return;
      clear();
      this.roots.delete(rootPath);
      this.version.set(this.version.get() + 1);
    };
  }

  /** The object a transform track moves. Null for an attachment, which follows its bone, and for no node. */
  transformTarget(path: string, objects: ReadonlyMap<string, Object3D>) {
    const row = this.rowAt(path, objects);
    return row ? row.transform : row;
  }

  /** The object that draws the imported node at `path`, null where a GLB holds no node there. */
  drawnObject(path: string, objects: ReadonlyMap<string, Object3D>) {
    const row = this.rowAt(path, objects);
    if (!row) return row;
    return isNodeRow(row) ? row.object : null;
  }

  // A miss can descend through a typed child wrapper, never through an imported row or root.
  private rowAt(path: string, objects: ReadonlyMap<string, Object3D>): Row | null | undefined {
    if (!this.roots.size) return undefined;
    let wrapper = objects.has(path) ? path : null;
    let shadowed = false;
    for (let at = parentPathOf(path); at !== null; at = parentPathOf(at)) {
      const root = this.roots.get(at);
      if (!root) {
        if (wrapper === null && objects.has(at)) wrapper = at;
        continue;
      }
      const row = root.rows.get(path.slice(at.length + 1));
      if (row) return shadowed ? null : row;
      if (wrapper === null || root.rows.has(wrapper.slice(at.length + 1))) return null;
      shadowed = true;
    }
    return undefined;
  }
}

/** @canonical The mounted GLB roots of a view, shared with non-React path readers */
export const glbRegistryOf = perObject((_objects: ReadonlyMap<string, Object3D>) => new GlbRegistry());
