/**
 * The Skeleton3D scene pass. A MeshInstance3D that names a Skeleton3D through `skeleton` binds to
 * the automatic skin of that skeleton, or to the Skin it sets through `skin`
 * (`MeshInstance3D::_resolve_skeleton_path`, `mesh_instance_3d.cpp:175-199`). The component cannot
 * reach the skeleton, so this pass poses each skeleton once and hands the mesh its skin by its live
 * path. The component reads the Skin resource and asks the skin for it with `withSkin`. It runs on
 * the live stage (ADR-0060), as Godot resolves the path on the live tree, across an instance border too. The SkeletonModifier3D
 * children of the skeleton edit the pose first, in child order, and so do they on the pose that an
 * AnimationPlayer writes to a bone. A BoneAttachment3D seat reads the same posed skeleton, so no
 * reader poses the skeleton again in its own way.
 */

import { isSkeleton3D } from './isSkeleton3D';
import type { BoneSample, SampledSkeleton } from './poseSample.js';
import type { TscnNode } from '../../../parser/types.js';
import type { Transform3D } from '../../../godot/math/transform3d.js';
import { boneTrackModifier, modifiersOf, readsHold, type Modifiers } from './sceneModifiers.js';
import type { LiveLink, LiveTree } from '../../../r3f/liveSceneTree.js';
import { resolveLiteralOnLiveTree } from '../../../r3f/nodePathUniqueNames.js';
import { liveNodePatches, sceneAttachments } from '../../../r3f/liveNodePatches.js';
import { liveScenePassResults } from '../../../r3f/liveScenePass.js';
import type { ResourceSnapshot } from '../../../resources/reading';
import { layeredPatches, type NodePatches, type PatchLookup } from '../../../r3f/nodePatch.js';
import type { SkinBind } from '../../../resources/skin/types.js';
import { sameElements } from '../../../utils/sameElements.js';
import { perObject } from '@textscene/utils/perObject';
import { warnOnce } from '../../../utils/warnOnce.js';
import { sameLoadedPose, type LoadedPose } from '../skeleton/boneattachment3d/loadedSkeletonPose.js';
import type { AttachmentFrame } from '../skeleton/boneattachment3d/attachmentPoseWrites.js';
import { attachmentBindings } from '../skeleton/boneattachment3d/attachmentBindings.js';
import type { MeshInstance3DProperties } from '../meshinstance3d/types.js';
import {
  automaticSkinMatrices,
  BonePoses,
  poseUnder,
  type AnimatedPose,
  type PoseModifier,
  type SkinBinding,
} from './skeletonPose.js';
import type { Skeleton3DProperties } from './types.js';

/** The skin that moves a mesh, in the file pose and under an animation. */
export interface BoundSkin {
  /** The live path of the Skeleton3D, which a bone track of an AnimationPlayer resolves to. */
  skeletonPath: string;
  /** One matrix for each bone, in the pose of the file. */
  matrices: readonly Transform3D[];
  /**
   * The matrices when `pose` replaces the parts of the bone poses that it writes and the modifiers
   * run on the result. The same `pose` answers the same array, so meshes bound to one skeleton share it.
   */
  matricesUnder(pose: BoneSample | null): readonly Transform3D[];
}

/**
 * The automatic skin a Skeleton3D gives the meshes bound to it. A mesh that sets a Skin binds to the
 * same skeleton and takes {@link AutomaticSkin.withSkin}.
 */
export interface AutomaticSkin extends BoundSkin {
  /**
   * The skin the Skin `binds` give on this skeleton: one matrix for each bind, in bind order
   * (`skeleton_3d.cpp:363-403`). A bind that finds no bone binds bone 0 and warns once.
   */
  withSkin(binds: readonly SkinBind[]): BoundSkin;
}

/**
 * The posed skeleton of a Skeleton3D, which every reader of its pose shares: the bone global poses
 * (`get_bone_global_pose`, `skeleton_3d.cpp:566-571`) that a BoneAttachment3D seat composes on, and
 * the automatic skin the meshes bound to it draw with. One set of `BonePoses` takes the modifiers
 * and the bone tracks a clip writes, so the pose is never computed twice in two ways.
 */
export interface PosedSkeleton {
  /** Whether the skeleton runs a modifier pass, which a modifier that only reads the pose also asks for. */
  readonly hasModifiers: boolean;
  posesUnder(pose: BoneSample | null): BonePoses;
  /** `Skeleton3D::find_bone`: the first bone called `name`, else -1. */
  findBone(name: string): number;
  /** `get_bone_global_pose` of `bone` in the file pose, after the modifiers ran. */
  globalPose(bone: number): Transform3D;
  /** `get_bone_global_pose` of `bone` in the file pose, outside a modifier pass. */
  globalPoseBeforeModifiers(bone: number): Transform3D;
  /** `get_bone_global_pose` of `bone` under `pose`, where null poses the file again. */
  globalPoseUnder(bone: number, pose: BoneSample | null): Transform3D;
  /** The local transform sampled when the attachment received skeleton_updated. */
  attachmentLocal(path: string, pose: BoneSample | null): Transform3D | undefined;
  /** The automatic skin over this pose, which a MeshInstance3D bound to the skeleton reads. */
  skin: AutomaticSkin;
}

/**
 * The skin of every MeshInstance3D in `tree` bound to a Skeleton3D, by the mesh's live path. A node
 * that writes no `skeleton` binds nothing, as Godot's default is empty unless the project turns on
 * `default_parent_skeleton_in_mesh_instance_3d` (`mesh_instance_3d.cpp:937`). A path that is empty,
 * absolute, resolves to no node, or names a node that is not a Skeleton3D binds nothing.
 */
export function bindMeshesToSkeletons(
  tree: LiveTree,
  snapshot: ResourceSnapshot
): ReadonlyMap<string, AutomaticSkin> {
  const skins = new Map<string, AutomaticSkin>();
  // Where the nodes stand once a RemoteTransform has moved them, as a modifier reads them.
  const placed = liveScenePassResults(liveNodePatches, tree, snapshot);
  const attachments = () => sceneAttachments(tree, snapshot);
  tree.fold<void, void>(undefined, ({ step, path }, _, descend) => {
    const skin = boundSkinOf(step.node, path, tree, placed, attachments);
    if (skin) skins.set(path, skin);
    descend();
  });
  return skins;
}

/** The posed skeleton of every Skeleton3D in `tree`, by its live path. */
export function posedSkeletons(
  tree: LiveTree,
  snapshot: ResourceSnapshot
): ReadonlyMap<string, PosedSkeleton> {
  const posed = new Map<string, PosedSkeleton>();
  const placed = liveScenePassResults(liveNodePatches, tree, snapshot);
  const attachments = sceneAttachments(tree, snapshot);
  tree.fold<void, void>(undefined, (link, _, descend) => {
    if (isSkeleton3D(link.step)) posed.set(link.path, posedSkeletonOf(link, tree, placed, attachments));
    descend();
  });
  return posed;
}

/** Whether a MeshInstance3D with `properties` can bind a skeleton: it names one. */
export function namesSkeletonToBind(
  properties: MeshInstance3DProperties
): properties is MeshInstance3DProperties & { skeleton: string } {
  return properties.skeleton !== undefined;
}

/** The skin of the node at `path` where it is a MeshInstance3D bound to a Skeleton3D, else undefined. */
function boundSkinOf(
  node: TscnNode,
  path: string,
  tree: LiveTree,
  placed: NodePatches,
  attachments: () => ReturnType<typeof attachmentBindings>
): AutomaticSkin | undefined {
  if (node.type !== 'MeshInstance3D') return undefined;
  const properties = node.properties as MeshInstance3DProperties;
  if (!namesSkeletonToBind(properties)) return undefined;
  const skeletonPath = resolveLiteralOnLiveTree(path, properties.skeleton, tree);
  const skeleton = skeletonPath === null ? null : tree.at(skeletonPath);
  if (!skeleton || !isSkeleton3D(skeleton.step)) return undefined;
  return posedSkeletonOf(skeleton, tree, placed, attachments()).skin;
}

/**
 * One skin for each Skeleton3D node with no modifier child, shared by every mesh bound to it. A
 * load that leaves the node as it is hands back the same skin, so a bound mesh does not draw again.
 */
const automaticSkinOf = perObject((skeleton: TscnNode): readonly Transform3D[] => {
  const { bones, showRestOnly } = skeleton.properties as Skeleton3DProperties;
  return automaticSkinMatrices(bones, showRestOnly);
});

/** What a kept posed skeleton was made of, which a load compares to tell whether it still holds. */
interface KeptPosed {
  loaded: LoadedPose | undefined;
  modifiers: Modifiers;
  sampled?: Modifiers;
  posed: PosedSkeleton;
}

/** Written only by `posedOver`, last used first per live path. Clears when nothing holds the node. */
const keptPoses = perObject(() => new Map<string, readonly KeptPosed[]>());

// The entry seats of the bodies, those of the colliders, the resets of each, and the passes after them.
const VIEWS_PER_LOAD = 5;

/**
 * The posed skeleton of the Skeleton3D at `skeleton`: the file pose, edited by the modifiers below
 * it, which the skin of a bound mesh and a BoneAttachment3D seat both read. A load that leaves the
 * node, the modifier nodes and what they read as they were hands back the same posed skeleton, over
 * which the skin runs the poses it holds.
 */
export const posedSkeletonOf = (
  skeleton: LiveLink,
  tree: LiveTree,
  placed: NodePatches,
  bindings = attachmentBindings(tree, placed)
): PosedSkeleton => posedOver(skeleton, tree, placed, bindings);

function posedOver(
  skeleton: LiveLink,
  tree: LiveTree,
  placed: PatchLookup,
  bindings: ReturnType<typeof attachmentBindings>
): PosedSkeleton {
  const loaded = bindings.poses.get(skeleton.path);
  const frame = bindings.updates?.frames.get(skeleton.path);
  const kept = keptPoses(frame ?? skeleton.step.node);
  const views = kept.get(skeleton.path) ?? [];
  if (frame && views.length) return views[0]!.posed;
  const beforeModifiers = bindings.updates ? layeredPatches(bindings.updates.seats, placed) : placed;
  const sampled = bindings.updates?.sampledModifiers.get(skeleton.path);
  const modifiers =
    frame?.modifiers ?? modifiersOf(skeleton, tree, beforeModifiers, undefined, sampled?.reads);
  const current = { loaded, modifiers, sampled };
  const held = views.find((view) => posesAlike(view, current, tree, beforeModifiers));
  if (held) held.loaded = loaded;
  const used = held ?? {
    ...current,
    posed: makePosed(skeleton, modifiers, sampled ?? modifiers, loaded, frame),
  };
  kept.set(skeleton.path, [used, ...views.filter((view) => view !== held)].slice(0, VIEWS_PER_LOAD));
  return used.posed;
}

/** @canonical The posed skeletons of one seat pass, each posed once over the seats laid by then */
export function passPosedSkeletons(
  tree: LiveTree,
  placed: PatchLookup,
  bindings: () => ReturnType<typeof attachmentBindings>
): (skeleton: LiveLink) => PosedSkeleton {
  const posedByPath = new Map<string, PosedSkeleton>();
  return (skeleton) => {
    const posed = posedByPath.get(skeleton.path) ?? posedOver(skeleton, tree, placed, bindings());
    posedByPath.set(skeleton.path, posed);
    return posed;
  };
}

/** Whether `current` poses the skeleton as `kept` did, over the scene as `placed` leaves it. */
function posesAlike(
  kept: KeptPosed,
  current: Omit<KeptPosed, 'posed'>,
  tree: LiveTree,
  placed: PatchLookup
): boolean {
  return (
    sameLoadedPose(kept.loaded, current.loaded) &&
    sameElements(kept.modifiers.nodes, current.modifiers.nodes) &&
    // An `active` toggle keeps the node list and changes only which nodes edit.
    sameElements(kept.modifiers.editingNodes, current.modifiers.editingNodes) &&
    readsHold(kept.modifiers, current.modifiers, tree, placed) &&
    (kept.sampled === current.sampled ||
      (!!kept.sampled && !!current.sampled && readsHold(kept.sampled, current.sampled, tree, placed)))
  );
}

function makePosed(
  skeleton: LiveLink,
  modifiers: Modifiers,
  fileModifiers: Modifiers,
  loaded: LoadedPose | undefined,
  frame?: AttachmentFrame
): PosedSkeleton {
  const { bones, showRestOnly } = skeleton.step.node.properties as Skeleton3DProperties;
  const poses =
    frame?.drawn ?? new BonePoses(loaded?.bones ?? bones, showRestOnly, undefined, loaded?.globals);
  // A file read between two readers of the same sample must leave that sample intact.
  const file =
    frame?.drawn ?? (writesPose(fileModifiers.edits) ? poseUnder(poses.copy(), fileModifiers.edits) : poses);
  let preparedFor: AnimatedPose | null = null;
  let animated: BonePoses | undefined;
  let sample: SampledSkeleton | undefined;
  // A frame draws its pose after the modifiers, so the pose before them is its own file pose.
  let beforeModifiers: BonePoses | undefined;
  const prepare = (pose: BoneSample | null): BonePoses => {
    if (!pose) return file;
    if ('drawn' in pose) return pose.drawn;
    if (pose !== preparedFor) {
      preparedFor = pose;
      if (frame) {
        sample = frame.sample(frame.applyTracks(pose), new Map(), pose.playback, pose.step);
      } else {
        // A copy, so `poses` keeps the pose before the modifiers that `globalPoseBeforeModifiers` reads.
        animated ??= poses.copy();
        animated.reset();
        boneTrackModifier(skeleton, pose, poses).edit(animated);
        pose.playback.apply(animated, modifiers.edits, pose.step);
      }
    }
    return sample?.drawn ?? animated!;
  };
  return {
    hasModifiers: modifiers.edits.length > 0,
    posesUnder: prepare,
    findBone: (name) => poses.findBone(name),
    globalPose: (bone) => file.globalPose(bone),
    globalPoseBeforeModifiers: (bone) => (beforeModifiers ??= frame?.filePose() ?? poses).globalPose(bone),
    globalPoseUnder: (bone, pose) => prepare(pose).globalPose(bone),
    attachmentLocal: (path, pose) => {
      if (pose && 'drawn' in pose) return pose.locals.get(path);
      if (!frame) return undefined;
      if (pose) {
        prepare(pose);
        return sample?.locals.get(path);
      }
      return frame.seats.get(path)?.transform as Transform3D | undefined;
    },
    skin: makeSkin(skeleton, loaded, file, prepare, fileModifiers.edits),
  };
}

function writesPose(edits: readonly PoseModifier[]): boolean {
  return edits.some((edit) => !edit.readsOnly);
}

/** The automatic skin over `poses`, from the file pose and under each pose a clip writes. */
function makeSkin(
  skeleton: LiveLink,
  loaded: LoadedPose | undefined,
  poses: BonePoses,
  prepare: (pose: BoneSample | null) => BonePoses,
  edits: readonly PoseModifier[]
): AutomaticSkin {
  const skeletonPath = skeleton.path;
  /** The matrices of `bindings` (the automatic ones where undefined) under each pose, kept for the last. */
  const matricesUnderOf = (
    file: readonly Transform3D[],
    bindings?: readonly SkinBinding[]
  ): BoundSkin['matricesUnder'] => {
    let lastPose: BoneSample | null | undefined;
    let lastMatrices: readonly Transform3D[] = [];
    return (pose) => {
      if (pose === lastPose) return lastMatrices;
      lastPose = pose;
      const posed = prepare(pose);
      lastMatrices = pose ? (bindings ? posed.bindMatrices(bindings) : posed.skinMatrices()) : file;
      return lastMatrices;
    };
  };
  /** One skin for each decoded Skin, shared by every mesh that sets it. */
  const skinsOfBinds = new WeakMap<readonly SkinBind[], BoundSkin>();
  const skinOfBinds = (binds: readonly SkinBind[]): BoundSkin => {
    const kept = skinsOfBinds.get(binds);
    if (kept) return kept;
    const bindings = poses.resolveBinds(binds, (message) =>
      warnOnce(binds, message, `[MeshInstance3D] the Skeleton3D at ${skeleton.path}: ${message}`)
    );
    const matrices = poses.bindMatrices(bindings);
    const bound: BoundSkin = {
      skeletonPath,
      matrices,
      matricesUnder: matricesUnderOf(matrices, bindings),
    };
    skinsOfBinds.set(binds, bound);
    return bound;
  };
  const matrices = !writesPose(edits) && !loaded ? automaticSkinOf(skeleton.step.node) : poses.skinMatrices();
  return {
    skeletonPath,
    matrices,
    matricesUnder: matricesUnderOf(matrices),
    withSkin: skinOfBinds,
  };
}
