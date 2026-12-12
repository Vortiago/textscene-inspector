import type { GltfNodeName } from '../../../godot/import/gltfImportNames.js';
import { gltfNodeTransform } from '../../../godot/import/importerBasis.js';
import { decomposeTransform3D } from '../../../godot/math/transform3d.js';
import type { Bone } from '../../../nodes/3d/skeleton3d/skeletonPose.js';

/** @canonical The bone table of an imported glTF Skeleton3D */
export function gltfBoneTable(nodes: readonly GltfNodeName[], joints: readonly number[]): Bone[] {
  const slots = new Map(joints.map((joint, index) => [joint, index]));
  return joints.map((joint) => {
    // skin_tool.cpp:630-646
    const { name, parent, transform } = nodes[joint]!.bone!;
    const rest = gltfNodeTransform(transform);
    return {
      name,
      parent: slots.get(parent) ?? -1,
      rest,
      enabled: true,
      position: rest.origin,
      ...decomposeTransform3D(rest),
    };
  });
}
