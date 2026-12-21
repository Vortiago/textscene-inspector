import type { Object3D } from 'three';
import { createExternalStore } from '@textscene/utils/externalStore';
import { perObject } from '@textscene/utils/perObject';
import { parentPathOf, pathUnder } from '../../../utils/nodePath';
import type { GlbObjectEntry } from './glbHierarchy';
import { indexGlbPaths, type GlbFrame } from './glbPathLookup';

type GlbNode = { rootPath: string } & (
  { kind: 'node'; object: Object3D } | { kind: GlbFrame['kind']; frame: GlbFrame }
);

export function glbScenePath(rootPath: string, path: string) {
  return pathUnder(rootPath, path);
}

export function glbPaths(
  rootPath: string,
  entries: readonly GlbObjectEntry[],
  rows: readonly { path: string }[] = []
) {
  const { nodes, frames } = indexGlbPaths(entries);
  return {
    rows: rows.length ? new Set(rows.map((row) => row.path)) : undefined,
    nodes,
    frames,
    scenePath: (path: string) => glbScenePath(rootPath, path),
  };
}

type Tables = ReturnType<typeof glbPaths>;

export class GlbRegistry {
  private readonly roots = new Map<string, Tables>();
  readonly version = createExternalStore(0);

  register(rootPath: string, tables: Tables) {
    this.roots.set(rootPath, tables);
    this.version.set(this.version.get() + 1);
    return () => {
      if (this.roots.get(rootPath) !== tables) return false;
      this.roots.delete(rootPath);
      this.version.set(this.version.get() + 1);
      return true;
    };
  }

  rootOf(path: string): string | null {
    if (!this.roots.size) return null;
    for (let at = parentPathOf(path); at !== null; at = parentPathOf(at)) {
      if (this.roots.has(at)) return at;
    }
    return null;
  }

  isRow(rootPath: string, path: string) {
    return this.roots.get(rootPath)!.rows?.has(path.slice(rootPath.length + 1)) ?? false;
  }

  glbNodeAt(path: string, rootPath = this.rootOf(path)): GlbNode | null {
    if (rootPath === null) return null;
    const tables = this.roots.get(rootPath)!;
    const relative = path.slice(rootPath.length + 1);
    const frame = tables.frames.get(relative);
    if (frame) return { rootPath, kind: frame.kind, frame };
    const node = tables.nodes.get(relative);
    return node ? { rootPath, kind: 'node', object: node.object } : null;
  }
}

/** @canonical The mounted GLB roots of a view, shared with non-React path readers */
export const glbRegistryOf = perObject((_objects: ReadonlyMap<string, Object3D>) => new GlbRegistry());
