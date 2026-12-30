import { perObject } from '@textscene/utils/perObject';
import type { OverridePhase } from '../core/NodeRegistry.js';
import { headingFile, headingLine } from '../parser/overridePropertyWrites.js';
import { getAncestorPaths } from '../utils/nodePath.js';
import type { LiveLink, LiveTree } from './liveSceneTree.js';

/** The heading lines from the main scene down to a write. */
export type LoadOrder = readonly number[];

interface FileInstance {
  root: string;
  order: LoadOrder;
}

/** @canonical Which of two writes Godot runs first as it instantiates a scene */
export function compareLoadOrder(a: LoadOrder, b: LoadOrder): number {
  for (let i = 0; i < Math.min(a.length, b.length); ++i) {
    if (a[i] !== b[i]) return a[i]! - b[i]!;
  }
  // packed_scene.cpp:227-231,261-265,492
  return b.length - a.length;
}

const instancesOf = perObject((tree: LiveTree) =>
  perObject((link: LiveLink) => {
    const files = new Map<symbol, FileInstance>();
    for (const path of [...getAncestorPaths(link.path), link.path]) {
      const instance = tree.at(path);
      if (!instance?.step.instancePath) continue;
      const raw = instance.raw.rawProperties;
      const author = headingFile(raw);
      let order = [...((author && files.get(author)?.order) || []), headingLine(raw)];
      const chain = instance.step.scope.instancedScenePaths ?? [];
      const first = chain.indexOf(instance.step.instancePath);
      if (first < 0) continue;
      for (const file of chain.slice(first)) {
        const root = tree.ctx.sceneCache.getCached(file)?.nodes[0];
        if (!root) continue;
        const id = headingFile(root.rawProperties);
        if (id) files.set(id, { root: path, order });
        order = [...order, headingLine(root.rawProperties)];
      }
    }
    return files;
  })
);

/** @canonical The instance of `file` that holds `link`, or undefined for the main scene */
export function fileInstanceAt(
  link: LiveLink,
  tree: LiveTree,
  file: symbol | undefined
): FileInstance | undefined {
  return file && instancesOf(tree)(link).get(file);
}

/** @canonical When Godot runs the setters of a heading on `link`, for {@link compareLoadOrder} */
export function loadOrderOf(link: LiveLink, tree: LiveTree, { file, line }: OverridePhase): LoadOrder {
  return [...(fileInstanceAt(link, tree, file)?.order ?? []), line ?? Infinity];
}
