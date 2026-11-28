import type { TscnNode } from '../../../parser/types.js';
import { identityTransform3D, sameTransform3D, type Transform3D } from '../../../godot/math/transform3d.js';
import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry.js';
import type { LiveLink, LiveTree } from '../../../r3f/liveSceneTree.js';
import { liveGlobalTransform3D } from '../../../r3f/liveGlobalTransform.js';
import { resolveLiteralOnLiveTree } from '../../../r3f/nodePathUniqueNames.js';
import type { NodePatches } from '../../../r3f/nodePatch.js';
import type { PoseModifier } from './skeletonPose.js';

interface NodeRead {
  modifierPath: string;
  target: string;
  global: Transform3D | null;
}

export interface Modifiers {
  edits: PoseModifier[];
  nodes: TscnNode[];
  skeletonGlobal: Transform3D | null;
  reads: NodeRead[];
}

/** @canonical The pose modifiers of a live Skeleton3D and the transforms they read */
export function modifiersOf(skeleton: LiveLink, tree: LiveTree, placed: NodePatches): Modifiers {
  const modifiers: Modifiers = { edits: [], nodes: [], skeletonGlobal: null, reads: [] };
  tree.fold<void, void>(
    undefined,
    ({ step, path: modifierPath }) => {
      const reader = nodeComponentRegistry.poseModifierOf(step.node.type);
      if (!reader) return;
      modifiers.skeletonGlobal ??=
        liveGlobalTransform3D(tree, skeleton.path, placed) ?? identityTransform3D();
      const edit = reader(step.node, {
        skeletonGlobal: modifiers.skeletonGlobal,
        nodeGlobal: (target) => {
          const earlier = modifiers.reads.find(
            (read) => read.modifierPath === modifierPath && read.target === target
          );
          if (earlier) return earlier.global;
          const global = referenceNodeGlobal(tree, placed, modifierPath, target);
          modifiers.reads.push({ modifierPath, target, global });
          return global;
        },
      });
      modifiers.nodes.push(step.node);
      if (edit) modifiers.edits.push(edit);
    },
    skeleton
  );
  return modifiers;
}

export function readsHold(
  previous: Modifiers,
  current: Modifiers,
  tree: LiveTree,
  placed: NodePatches
): boolean {
  return (
    sameWorld(previous.skeletonGlobal, current.skeletonGlobal) &&
    previous.reads.every((read) =>
      sameWorld(read.global, referenceNodeGlobal(tree, placed, read.modifierPath, read.target))
    )
  );
}

function referenceNodeGlobal(
  tree: LiveTree,
  placed: NodePatches,
  modifierPath: string,
  target: string
): Transform3D | null {
  const resolved = resolveLiteralOnLiveTree(modifierPath, target, tree);
  return resolved === null ? null : liveGlobalTransform3D(tree, resolved, placed);
}

function sameWorld(a: Transform3D | null, b: Transform3D | null): boolean {
  return a === b || (a !== null && b !== null && sameTransform3D(a, b));
}
