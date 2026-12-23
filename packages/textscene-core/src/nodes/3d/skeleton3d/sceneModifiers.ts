import type { TscnNode } from '../../../parser/types.js';
import { identityTransform3D, sameTransform3D, type Transform3D } from '../../../godot/math/transform3d.js';
import { poseModifierOf } from '../../../r3f/nodeComponentRegistrations.js';
import type { LiveLink, LiveTree } from '../../../r3f/liveSceneTree.js';
import { liveGlobalTransform3D } from '../../../r3f/liveGlobalTransform.js';
import { resolveRelativePath } from '../../../godot/string/nodePath.js';
import { uniquePathsOfLiteral } from '../../../r3f/nodePathUniqueNames.js';
import type { PatchLookup } from '../../../r3f/nodePatch.js';
import { warnOnce } from '../../../utils/warnOnce.js';
import { liveClassOf } from '../../../resources/liveNode.js';
import type { Skeleton3DProperties } from './types.js';
import type { PoseModifierReader } from './poseModifier.js';
import { animationPass, type AnimatedPose, type PoseModifier } from './skeletonPose.js';

interface NodeRead {
  modifierPath: string;
  target: string;
  global: Transform3D | null;
}

function nodeReadOf(reads: readonly NodeRead[], modifierPath: string, target: string): NodeRead | undefined {
  return reads.find((read) => read.modifierPath === modifierPath && read.target === target);
}

export interface Modifiers {
  edits: PoseModifier[];
  /** Every modifier node in pass order, with the skeleton standing for its own simulator. */
  nodes: TscnNode[];
  /** The nodes of `nodes` whose reader gives an edit, in pass order. */
  editingNodes: TscnNode[];
  /** Whether any modifier may write the pose, active or not: it holds a BoneAttachment3D write back. */
  hasPoseWriter: boolean;
  skeletonGlobal: Transform3D | null;
  reads: NodeRead[];
}

/** The bone tracks applied to this live skeleton, with its authored scale and warning scope. */
export function boneTrackModifier(skeleton: LiveLink, pose: AnimatedPose, warnings: object): PoseModifier {
  const { motionScale } = skeleton.step.node.properties as Skeleton3DProperties;
  return animationPass(pose.bones, motionScale, (name) =>
    warnOnce(
      warnings,
      name,
      `[AnimationPlayer] the Skeleton3D at ${skeleton.path} has no bone "${name}", so its track binds nothing`
    )
  );
}

interface ModifierNode {
  link: LiveLink;
  reader: PoseModifierReader;
}

export function modifierNodesOf(skeleton: LiveLink, tree: LiveTree): ModifierNode[] {
  const children: ModifierNode[] = [];
  let holdsBody = false;
  tree.fold<void, void>(
    undefined,
    (link) => {
      const reader = poseModifierOf(link.step.node.type);
      if (reader) children.push({ link, reader });
      else holdsBody ||= liveClassOf(link.step.node) === 'PhysicalBone3D';
    },
    skeleton
  );
  if (holdsBody) children.push({ link: skeleton, reader: readOwnSimulator });
  return children;
}

const OWN_SIMULATOR: PoseModifier = { influence: 1, readsOnly: true, edit() {} };
/** `Skeleton3D::setup_simulator`, `skeleton_3d.cpp:274-285`, `skeleton_3d.cpp:1369-1375` */
const readOwnSimulator: PoseModifierReader = (skeleton) =>
  (skeleton.properties as Skeleton3DProperties).animatePhysicalBones ? OWN_SIMULATOR : null;
readOwnSimulator.readsOnly = true;

/** @canonical The pose modifiers of a live Skeleton3D and the transforms they read */
export function modifiersOf(
  skeleton: LiveLink,
  tree: LiveTree,
  placed: PatchLookup,
  children = modifierNodesOf(skeleton, tree),
  knownReads: readonly NodeRead[] = []
): Modifiers {
  const reads = knownReads.map(({ modifierPath, target }) => ({
    modifierPath,
    target,
    global: referenceNodeGlobal(tree, placed, modifierPath, target),
  }));
  const modifiers: Modifiers = {
    edits: [],
    nodes: [],
    editingNodes: [],
    hasPoseWriter: false,
    skeletonGlobal: null,
    reads,
  };
  for (const {
    link: { step, path: modifierPath },
    reader,
  } of children) {
    let skeletonGlobal = identityTransform3D();
    if (!reader.readsOnly) {
      modifiers.hasPoseWriter = true;
      skeletonGlobal = modifiers.skeletonGlobal ??=
        liveGlobalTransform3D(tree, skeleton.path, placed) ?? identityTransform3D();
    }
    const edit = reader(step.node, {
      skeletonGlobal,
      nodeGlobal: (target) => {
        const earlier = nodeReadOf(modifiers.reads, modifierPath, target);
        if (earlier) return earlier.global;
        const global = referenceNodeGlobal(tree, placed, modifierPath, target);
        modifiers.reads.push({ modifierPath, target, global });
        return global;
      },
    });
    modifiers.nodes.push(step.node);
    if (!edit) continue;
    if (edit.play) edit.source = { path: modifierPath, properties: step.node.properties };
    modifiers.edits.push(edit);
    modifiers.editingNodes.push(step.node);
  }
  return modifiers;
}

export function readsHold(
  previous: Modifiers,
  current: Modifiers,
  tree: LiveTree,
  placed: PatchLookup
): boolean {
  if (previous === current) return true;
  return (
    sameWorld(previous.skeletonGlobal, current.skeletonGlobal) &&
    previous.reads.every((read) => {
      const sampled = nodeReadOf(current.reads, read.modifierPath, read.target);
      return sameWorld(
        read.global,
        sampled ? sampled.global : referenceNodeGlobal(tree, placed, read.modifierPath, read.target)
      );
    })
  );
}

/** @canonical Walk a modifier's decoded NodePath, including self, through the live tree. */
export function resolveModifierTarget(modifierPath: string, target: string, tree: LiveTree): string | null {
  if (!target) return null;
  return resolveRelativePath(modifierPath, target, uniquePathsOfLiteral(target, modifierPath, tree), {
    depth: 1,
    exists: (path) => !!tree.at(path),
  });
}

function referenceNodeGlobal(
  tree: LiveTree,
  placed: PatchLookup,
  modifierPath: string,
  target: string
): Transform3D | null {
  const resolved = resolveModifierTarget(modifierPath, target, tree);
  return resolved === null ? null : liveGlobalTransform3D(tree, resolved, placed);
}

function sameWorld(a: Transform3D | null, b: Transform3D | null): boolean {
  return a === b || (a !== null && b !== null && sameTransform3D(a, b));
}
