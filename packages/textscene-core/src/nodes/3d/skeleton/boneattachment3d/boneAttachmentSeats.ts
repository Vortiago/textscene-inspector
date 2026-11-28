/**
 * The BoneAttachment3D scene pass. An attachment rides the global pose of the bone `get_skeleton`
 * reaches (`bone_attachment_3d.cpp:128-142`), with `_check_bind` resolving the index against the
 * bone table (`:113-126`) and `on_skeleton_update` (`:294-322`) composing the seat: the pose for
 * its own under a parented skeleton, or the skeleton's global with the pose where
 * `use_external_skeleton` is set. The posed skeleton is the one the skin pass runs the modifiers
 * and the bone tracks a clip writes on, so the pose is never computed twice in two ways. It runs
 * on the live stage (ADR-0060), across an instance border too. Semantics are Godot 4.6.3, no
 * THREE object in the pass, as the pose model is.
 */

import { externalBoneSeat, seatParent } from './attachmentSeatSpace.js';
import type { Node3DProperties } from '../../../base/node3d/types.js';
import { perObject } from '../../../../utils/perObject.js';
import {
  affineInverseTransform3D,
  identityTransform3D,
  multiplyTransform3D,
  sameTransform3D,
  type Transform3D,
} from '../../../../godot/math/transform3d.js';
import { attachmentBindings } from './attachmentBindings.js';
import type { LiveLink, LiveTree } from '../../../../r3f/liveSceneTree.js';
import { liveGlobalTransform3D } from '../../../../r3f/liveGlobalTransform.js';
import { liveNodePatches, sceneAttachments } from '../../../../r3f/liveNodePatches.js';
import { liveScenePassResults, type LiveScenePass } from '../../../../r3f/liveScenePass.js';
import type { NodePatch, NodePatches } from '../../../../r3f/nodePatch.js';
import { posedSkeletonOf } from '../../skeleton3d/skeletonBindings.js';
import type { BoneSample } from '../../skeleton3d/poseSample.js';
import type { PosedSkeleton } from '../../skeleton3d/skeletonBindings.js';

/** Where a bound BoneAttachment3D stands, which its component takes for its own transform. */
export interface BoneAttachmentSeat {
  /** The live path of the Skeleton3D the attachment rides, which a clip's bone poses reach. */
  skeletonPath: string;
  /** The index of the bone the seat rides, as the file's bone_idx or `find_bone` resolved it. */
  bone: number;
  /** The global transform `on_skeleton_update` composes, with the seated ancestors in place. */
  global: Transform3D;
  /**
   * The local transform of the seat under `pose`, where null poses the file again. A parented
   * attachment takes the bone's global pose for its own (`bone_attachment_3d.cpp:311`); an
   * external one composes its skeleton's global under its parent's global (:305), which stands
   * where the seats before it put themselves.
   */
  localUnder(pose: BoneSample | null): Transform3D;
}

interface PlacedSeat extends BoneAttachmentSeat {
  source?: PosedSkeleton;
}

/**
 * The seat of every BoneAttachment3D of `tree` bound to a bone, by the attachment's live path. An
 * empty `external_skeleton` under a BoneAttachment3D parent takes the parent's external skeleton,
 * and a node that reaches no skeleton or no bone takes no seat: it keeps the transform the file
 * wrote, where Godot's `on_skeleton_update` leaves it too.
 */
export const seatBoneAttachments: LiveScenePass<BoneAttachmentSeat> = (tree, snapshot) => {
  const seats = new Map<string, PlacedSeat>();
  // What each ancestor stands on, held as the property patches the transform walk reads: where a
  // RemoteTransform has moved a node, then each seat of this pass, parents first as the fold runs.
  const patches = liveScenePassResults(liveNodePatches, tree, snapshot);
  const attachments = () => sceneAttachments(tree, snapshot);
  const placed = new Map(patches);
  // The global transform of each asked path, and the inverse of each asked parent: the fold visits
  // a parent before its children, so a path's global is final once first asked.
  const globals = new Map<string, Transform3D>();
  const globalAt = (path: string): Transform3D => {
    const known = globals.get(path);
    if (known) return known;
    const global = liveGlobalTransform3D(tree, path, placed) ?? identityTransform3D();
    globals.set(path, global);
    return global;
  };
  const parentInverses = new Map<string, Transform3D>();
  const parentInverseAt = (parentPath: string): Transform3D => {
    const known = parentInverses.get(parentPath);
    if (known) return known;
    const inverse = affineInverseTransform3D(globalAt(parentPath));
    parentInverses.set(parentPath, inverse);
    return inverse;
  };
  tree.fold<void, void>(undefined, (link, _, descend) => {
    if (link.step.node.type === 'BoneAttachment3D')
      seatOf(link, tree, patches, placed, globalAt, parentInverseAt, seats, attachments());
    descend();
  });
  return seats.size ? keptSeats(tree, seats, attachments()) : seats;
};

/**
 * Written only by `seatBoneAttachments`: the previous seat of each node of the live tree, at each
 * live path, so a load that leaves a node's seat as it was hands back the same seat and its reader
 * does not re-render. The entries clear when nothing holds the node any more.
 */
const previousSeats = perObject(() => new Map<string, PlacedSeat>());

/** `seats`, each one replaced by the seat the node had before where the two hold the same content. */
function keptSeats(
  tree: LiveTree,
  seats: Map<string, PlacedSeat>,
  attachments: ReturnType<typeof attachmentBindings>
): Map<string, PlacedSeat> {
  const frames = attachments.updates?.frames;
  for (const [path, seat] of seats) {
    const node = tree.at(path)?.step.node;
    if (!node) continue;
    const previous = previousSeats(frames?.get(seat.skeletonPath) ?? node);
    const kept = previous.get(path);
    if (
      kept &&
      kept.skeletonPath === seat.skeletonPath &&
      kept.bone === seat.bone &&
      kept.source === seat.source &&
      sameTransform3D(kept.global, seat.global) &&
      sameAsks(kept, seat)
    ) {
      seats.set(path, kept);
    } else {
      previous.set(path, seat);
    }
  }
  return seats;
}

/**
 * Whether a kept seat answers its posed bone the same as `seat` under every pose: the parented arm
 * takes the bone pose for its own, the external one composes it on the skeleton's and the parent's
 * globals, so a changed composition shows in the file pose the file-pose ask reads.
 */
function sameAsks(kept: BoneAttachmentSeat, seat: BoneAttachmentSeat): boolean {
  return sameTransform3D(kept.localUnder(null), seat.localUnder(null));
}

/** Seats the BoneAttachment3D at `link`, or no seat where Godot binds nothing. */
function seatOf(
  link: LiveLink,
  tree: LiveTree,
  patches: NodePatches,
  placed: Map<string, NodePatch>,
  globalAt: (path: string) => Transform3D,
  parentInverseAt: (path: string) => Transform3D,
  seats: Map<string, PlacedSeat>,
  attachments: ReturnType<typeof attachmentBindings>
): void {
  const node = link.step.node;
  const parent = seatParent(link.path, (node.properties as Node3DProperties).top_level);
  const binding = attachments.bindings.get(link.path)!;
  const { bone: selection, skeleton } = binding;
  const posed =
    !binding.overridePose && skeleton && (typeof selection === 'string' || selection >= 0)
      ? posedSkeletonOf(skeleton, tree, patches, attachments)
      : null;
  const bone = typeof selection === 'string' ? (posed?.findBone(selection) ?? -1) : selection;
  if (!skeleton || !posed || bone < 0) {
    if (binding.heldLocal) {
      const local = binding.heldLocal;
      placed.set(link.path, { transform: local });
      seats.set(link.path, {
        skeletonPath: skeleton?.path ?? '',
        bone: -1,
        global: parent ? multiplyTransform3D(globalAt(parent), local) : local,
        localUnder: () => local,
      });
    }
    return;
  }
  const captured = posed.attachmentLocal(link.path, null);
  const pose = posed.globalPose(bone);
  if (!binding.external) {
    // `set_transform(bone_global_pose)` (:311): the pose is the local transform, and the parent
    // that carries it is the skeleton the seat came off.
    const parentGlobal = parent ? globalAt(parent) : identityTransform3D();
    const local = captured ?? pose;
    placed.set(link.path, { transform: local });
    seats.set(link.path, {
      skeletonPath: skeleton.path,
      source: posed,
      bone,
      global: multiplyTransform3D(parentGlobal, local),
      localUnder: (animated) =>
        posed.attachmentLocal(link.path, animated) ?? posed.globalPoseUnder(bone, animated),
    });
    return;
  }
  // `set_global_transform(skeleton_global * bone_global_pose)` (:305), read as a local under the
  // parent the scene puts the node in, seated ancestors in place.
  const skeletonGlobal = globalAt(skeleton.path);
  const parentInverse = parent ? parentInverseAt(parent) : null;
  const seat = externalBoneSeat(pose, skeletonGlobal, parentInverse);
  const local = captured ?? seat.local;
  const global = captured ? (parent ? multiplyTransform3D(globalAt(parent), local) : local) : seat.global;
  placed.set(link.path, { transform: local });
  seats.set(link.path, {
    skeletonPath: skeleton.path,
    source: posed,
    bone,
    global,
    localUnder: (animated) =>
      posed.attachmentLocal(link.path, animated) ??
      externalBoneSeat(posed.globalPoseUnder(bone, animated), skeletonGlobal, parentInverse).local,
  });
}
