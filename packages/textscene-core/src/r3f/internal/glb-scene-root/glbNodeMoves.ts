import type { Transform3D } from '../../../godot/math/transform3d';
import { relativeTo } from '../../../utils/nodePath';
import { sameData } from '../../../utils/sameData';
import { sameEntries } from '../../../utils/sameEntries';
import { keptPerLivePath } from '../../keptPerLivePath';
import { liveCarriedTargets, liveDrawnPatches } from '../../liveNodePatches';
import { liveScenePassResults, type LiveScenePass } from '../../liveScenePass';
import { headedLinkOf, type LiveLink, type LiveTree } from '../../liveSceneTree';

/** What the relays of the scene do to one node of an import. */
export interface GlbNodeMove {
  /** The local a relay gives the node, or undefined where a bone still has to move first. */
  local: Transform3D | undefined;
  /** Whether a relay on a bone names the node, or that bone moves it as a visual or the child of one. */
  isCarried: boolean;
}

/** By the path of the node below the GLB root. */
export type GlbNodeMoves = ReadonlyMap<string, GlbNodeMove>;

export const NO_MOVES: GlbNodeMoves = new Map();

/** The GLB root above the imported node at `path`, or undefined for a node no import builds. */
function glbRootOf(tree: LiveTree, path: string): LiveLink | undefined {
  const link = tree.at(path);
  return link?.raw.importedAs && headedLinkOf(tree, link);
}

const keepMoves = keptPerLivePath<GlbNodeMoves>((a, b) => sameEntries(a, b, sameData));

/** The moved nodes of each GLB, by the live path of its root. */
export const glbNodeMoves: LiveScenePass<GlbNodeMoves> = (tree, snapshot) => {
  const patches = liveScenePassResults(liveDrawnPatches, tree, snapshot);
  const carried = liveCarriedTargets(tree, snapshot);
  const moves = new Map<LiveLink, Map<string, GlbNodeMove>>();
  for (const path of new Set([...patches.keys(), ...carried])) {
    const root = glbRootOf(tree, path);
    if (!root) continue;
    let below = moves.get(root);
    if (!below) moves.set(root, (below = new Map()));
    below.set(relativeTo(root.path, path)!, {
      local: patches.get(path)?.transform as Transform3D | undefined,
      isCarried: carried.has(path),
    });
  }
  return new Map(Array.from(moves, ([{ path, raw }, below]) => [path, keepMoves(raw, path, below)]));
};
