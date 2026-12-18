/**
 * The **Heading facts** about where each `[node]` heading's `parent=` placed it. The tree builder
 * seats what it can, and these name what Godot refuses. Only the linter reads them.
 */

import type { HeadingFacts, IdRecovery, NodeOrigin, RawNode } from '../parser/types.js';
import { emptyParentHeadings, rootDeclaringParent } from '../parser/instantiateRefusal.js';
import {
  isReRooted,
  isSeatedAtOwnPathIn,
  orphanedNodes,
  replacingSiblings,
  type SceneSeating,
} from '../parser/sceneTreeBuilder.js';
import { connectionEndResolver } from '../parser/connectionEnd.js';
import { idTrailEnd } from '../parser/idTrail.js';

type PlacementFacts = Pick<
  HeadingFacts,
  | 'orphanedNodes'
  | 'reRootedNames'
  | 'seatedOrphans'
  | 'displacedNodes'
  | 'replacedSiblings'
  | 'rootWithParent'
  | 'emptyParentHeadings'
  | 'idRecoveries'
  | 'resolveConnectionEnd'
>;

/**
 * The placement facts of one scan: `origins` is every `[node]` heading in scan order, and `seating`
 * the tree built from them.
 */
export function placementFacts(
  origins: readonly NodeOrigin<RawNode>[],
  seating: SceneSeating<RawNode>
): PlacementFacts {
  const orphans = orphanedNodes(origins, seating);
  const outOfTree = replacingSiblings(seating);
  const isInTree = ({ node }: NodeOrigin<RawNode>) => {
    const seat = seating.seated.get(node);
    return seat !== undefined && !outOfTree.has(seat);
  };
  return {
    orphanedNodes: orphans,
    reRootedNames: reRootedNames(orphans, seating),
    seatedOrphans: new Set(orphans.filter(isInTree)),
    displacedNodes: new Set(seating.displaced.keys()),
    replacedSiblings: replacedSiblings(origins, seating),
    rootWithParent: rootDeclaringParent(origins),
    emptyParentHeadings: emptyParentHeadings(origins),
    idRecoveries: idRecoveries(origins, seating),
    resolveConnectionEnd: connectionEndResolver(origins, seating),
  };
}

/**
 * The orphans whose `parent_id_path=` Godot follows to a node (`packed_scene.cpp:161-163`).
 * An orphan the trail does not recover is absent: Godot re-roots it.
 */
function idRecoveries(
  origins: readonly NodeOrigin<RawNode>[],
  seating: SceneSeating<RawNode>
): Map<NodeOrigin<RawNode>, IdRecovery> {
  const { seated, pathOf } = seating;
  const isPlaced = isSeatedAtOwnPathIn(seating);
  const recoveries = new Map<NodeOrigin<RawNode>, IdRecovery>();
  origins.forEach((origin, index) => {
    if (isPlaced(origin)) return;
    const end = idTrailEnd(origins, index, isPlaced);
    if (!end) return;
    const via = origins[end.heading]!;
    recoveries.set(origin, { kind: end.kind, via, viaPath: pathOf.get(seated.get(via.node)!) });
  });
  return recoveries;
}

function replacedSiblings(
  origins: readonly NodeOrigin<RawNode>[],
  { seated, displaced }: SceneSeating<RawNode>
): Map<NodeOrigin<RawNode>, NodeOrigin<RawNode>> {
  const originOf = new Map(origins.map((origin) => [seated.get(origin.node), origin]));
  return new Map([...displaced].map(([earlier, later]) => [originOf.get(earlier)!, originOf.get(later)!]));
}

function reRootedNames(
  orphaned: readonly NodeOrigin<RawNode>[],
  { seated }: SceneSeating<RawNode>
): Map<NodeOrigin<RawNode>, string> {
  const names = new Map<NodeOrigin<RawNode>, string>();
  for (const origin of orphaned) {
    const seat = seated.get(origin.node);
    if (seat && isReRooted(seat)) names.set(origin, seat.name);
  }
  return names;
}
