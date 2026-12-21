import type { Object3D } from 'three';
import { createExternalStore } from '@textscene/utils/externalStore';
import { perObject } from '@textscene/utils/perObject';
import { parentPathOf, pathUnder } from '../../../utils/nodePath';
import type { SelectionContextValue } from '../../contexts/SelectionContext';
import type { glbRows } from './glbHierarchy';

type Rows = ReturnType<typeof glbRows>;

export class GlbRegistry {
  private readonly roots = new Map<string, { targets: Map<string, Object3D | null>; clear: () => void }>();
  readonly version = createExternalStore(0);

  register(rootPath: string, rows: Rows, selection?: SelectionContextValue) {
    this.roots.get(rootPath)?.clear();
    const targets = new Map<string, Object3D | null>();
    for (const row of rows) {
      targets.set(row.path, row.transform);
      if (!selection) continue;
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
    this.roots.set(rootPath, { targets, clear });
    this.version.set(this.version.get() + 1);
    return () => {
      if (this.roots.get(rootPath)?.targets !== targets) return;
      clear();
      this.roots.delete(rootPath);
      this.version.set(this.version.get() + 1);
    };
  }

  // A miss can descend through a typed child wrapper, never through an imported row or root.
  transformTarget(path: string, objects: ReadonlyMap<string, Object3D>) {
    if (!this.roots.size) return undefined;
    let wrapper = objects.has(path) ? path : null;
    let shadowed = false;
    for (let at = parentPathOf(path); at !== null; at = parentPathOf(at)) {
      const root = this.roots.get(at);
      if (!root) {
        if (wrapper === null && objects.has(at)) wrapper = at;
        continue;
      }
      const target = root.targets.get(path.slice(at.length + 1));
      if (target !== undefined) return shadowed ? null : target;
      if (wrapper === null || root.targets.has(wrapper.slice(at.length + 1))) return null;
      shadowed = true;
    }
    return undefined;
  }
}

/** @canonical The mounted GLB roots of a view, shared with non-React path readers */
export const glbRegistryOf = perObject((_objects: ReadonlyMap<string, Object3D>) => new GlbRegistry());
