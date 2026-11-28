import {
  affineInverseTransform3D,
  identityTransform3D,
  relativeTransform3D,
} from '../../../../godot/math/transform3d.js';
import { liveGlobalTransform3D } from '../../../../r3f/liveGlobalTransform.js';
import type { LiveLink, LiveTree } from '../../../../r3f/liveSceneTree.js';
import { layeredPatches, patchedNode, type NodePatch, type NodePatches } from '../../../../r3f/nodePatch.js';
import { replayTransformFlushes } from '../../../../godot/scene/transformFlushes.js';
import { externalBoneSeat, seatParent } from './attachmentSeatSpace.js';
import type { Node3DProperties } from '../../../base/node3d/types.js';
import type { BonePoses } from '../../skeleton3d/skeletonPose.js';
import { modifiersOf } from '../../skeleton3d/sceneModifiers.js';
import type { AttachmentBinding } from './attachmentBindings.js';
import type { LoadedSkeletonPose } from './loadedSkeletonPose.js';

export function writeAttachmentPoses(
  tree: LiveTree,
  patches: NodePatches,
  bindings: ReadonlyMap<string, AttachmentBinding>,
  rigAt: (skeleton: LiveLink) => LoadedSkeletonPose,
  driven: ReadonlySet<string>,
  externalDriver: boolean
): NodePatches {
  const seats = new Map<string, NodePatch>();
  const placed = layeredPatches(patches, seats);
  const globalAt = (path: string) => liveGlobalTransform3D(tree, path, placed) ?? identityTransform3D();
  const writes: (() => void)[] = [];
  const riders: (() => void)[] = [];
  const modified = new Map<string, BonePoses>();
  for (const [path, binding] of bindings) {
    const { skeleton, external, heldLocal } = binding;
    if (!externalDriver && (!skeleton || !driven.has(skeleton.path))) continue;
    if (heldLocal) seats.set(path, { transform: heldLocal });
    if (!skeleton) continue;
    const rig = rigAt(skeleton);
    const bone = typeof binding.bone === 'string' ? rig.findBone(binding.bone) : binding.bone;
    if (rig.nameAt(bone) === undefined) continue;
    const node = patchedNode(tree.at(path)!.step.node, placed.get(path));
    const properties = node.properties as Node3DProperties;
    if (binding.overridePose) {
      const write = () => {
        const global = external
          ? relativeTransform3D(globalAt(path), globalAt(skeleton.path))
          : (properties.transform ?? identityTransform3D());
        rig.setGlobalPose(bone, global);
      };
      write();
      writes.push(write);
    } else {
      const ride = (poses: BonePoses) => {
        let local = poses.globalPose(bone);
        if (external) {
          const parent = seatParent(path, properties.top_level);
          const parentInverse = parent ? affineInverseTransform3D(globalAt(parent)) : null;
          local = externalBoneSeat(local, globalAt(skeleton.path), parentInverse).local;
        }
        seats.set(path, { transform: local });
      };
      ride(rig.poses);
      riders.push(() => {
        let poses = modified.get(skeleton.path);
        if (!poses) {
          poses = rig.afterModifiers(modifiersOf(skeleton, tree, placed).edits);
          modified.set(skeleton.path, poses);
        }
        ride(poses);
      });
    }
  }
  if (externalDriver) {
    for (const ride of riders) ride();
    modified.clear();
  }
  replayTransformFlushes(writes, 1, (write) => write());
  for (const ride of riders) ride();
  return seats;
}
