import {
  affineInverseTransform3D,
  identityTransform3D,
  multiplyTransform3D,
} from '../../../../godot/math/transform3d.js';
import { liveGlobalTransform3D } from '../../../../r3f/liveGlobalTransform.js';
import type { LiveLink, LiveTree } from '../../../../r3f/liveSceneTree.js';
import { patchedNode, type NodePatches } from '../../../../r3f/nodePatch.js';
import { parentPathOf } from '../../../../utils/nodePath.js';
import type { Node3DProperties } from '../../../base/node3d/types.js';
import type { BonePoses } from '../../skeleton3d/skeletonPose.js';
import { modifiersOf } from '../../skeleton3d/sceneModifiers.js';
import type { AttachmentBinding } from './attachmentBindings.js';
import type { LoadedSkeletonPose } from './loadedSkeletonPose.js';

export function writeAttachmentPoses(
  tree: LiveTree,
  patches: NodePatches,
  bindings: ReadonlyMap<string, AttachmentBinding>,
  rigAt: (skeleton: LiveLink) => LoadedSkeletonPose
): void {
  const placed = new Map(patches);
  const globalAt = (path: string) => liveGlobalTransform3D(tree, path, placed) ?? identityTransform3D();
  const writes: (() => void)[] = [];
  const riders: (() => void)[] = [];
  const modified = new Map<string, BonePoses>();
  const externalDriver = Array.from(bindings.values()).some(
    (binding) => binding.overridePose && binding.external
  );
  for (const [path, binding] of bindings) {
    if (!binding.overridePose && !externalDriver) continue;
    const { skeleton, external, heldLocal } = binding;
    if (heldLocal) placed.set(path, { transform: heldLocal });
    if (!skeleton) continue;
    const rig = rigAt(skeleton);
    const bone = typeof binding.bone === 'string' ? rig.findBone(binding.bone) : binding.bone;
    if (rig.nameAt(bone) === undefined) continue;
    const node = patchedNode(tree.at(path)!.step.node, placed.get(path));
    const properties = node.properties as Node3DProperties;
    if (binding.overridePose) {
      const write = () => {
        const global = external
          ? multiplyTransform3D(affineInverseTransform3D(globalAt(skeleton.path)), globalAt(path))
          : (properties.transform ?? identityTransform3D());
        rig.setGlobalPose(bone, global);
      };
      write();
      writes.push(write);
    } else {
      const ride = (poses: BonePoses) => {
        let local = poses.globalPose(bone);
        if (external) {
          const parent = parentPathOf(path);
          const world = multiplyTransform3D(globalAt(skeleton.path), local);
          local =
            parent && !properties.top_level
              ? multiplyTransform3D(affineInverseTransform3D(globalAt(parent)), world)
              : world;
        }
        placed.set(path, { transform: local });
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
  for (const ride of riders) ride();
  // node_3d.cpp:79-82,171; self_list.h:45-60; scene_tree.cpp:198-202
  for (let i = writes.length - 1; i >= 0; i--) writes[i]!();
}
