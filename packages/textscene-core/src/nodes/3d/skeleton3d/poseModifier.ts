/**
 * What a SkeletonModifier3D type hands the Skeleton3D pass: a reader from its node to the pose edit
 * it makes, and the view of the scene around the skeleton that the edit may read.
 */

import type { Transform3D } from '../../../godot/math/transform3d.js';
import type { TscnNode } from '../../../parser/types.js';
import type { SkeletonModifier3DProperties } from '../skeleton/skeletonmodifier3d/types.js';
import type { BonePoses, PoseModifier } from './skeletonPose.js';

/** The scene a modifier reads besides the bones: node transforms in the global space of the scene. */
export interface ModifierWorld {
  /** The global transform of the Skeleton3D (`get_global_transform_interpolated`). */
  skeletonGlobal: Transform3D;
  /**
   * The global transform of the Node3D that `path` names from the modifier (`get_node_or_null`), or
   * null where the path names no node or a node that is not a Node3D.
   */
  nodeGlobal: (path: string) => Transform3D | null;
}

/**
 * The pose edit of a modifier node, or null where it makes none: a modifier that is not active, or
 * a type with no effect without a tracker.
 */
export interface PoseModifierReader {
  (node: TscnNode, world: ModifierWorld): PoseModifier | null;
  nodeTargets?(node: TscnNode): readonly string[];
  /** Its edit, active or not, writes no pose, so its node holds no write of a BoneAttachment3D back. */
  readsOnly?: true;
}

/** The reader of a type with no effect on the pose: Godot gives it no edit to run. */
export const noPoseEdit: PoseModifierReader = () => null;

type ModifierWithSettings = SkeletonModifier3DProperties & { settings: unknown[] };

/** @canonical Declare a setting's node paths for relay scheduling and sample them together during the edit */
export function readerWithTargets<P extends ModifierWithSettings>(
  targetsOf: (setting: P['settings'][number]) => readonly string[],
  editPose: (
    properties: P,
    poses: BonePoses,
    skeleton: Transform3D,
    sample: (setting: P['settings'][number]) => (Transform3D | null)[]
  ) => void
): PoseModifierReader {
  const reader: PoseModifierReader = (node, world) => {
    const properties = node.properties as P;
    if (!properties.active) return null;
    return {
      influence: properties.influence,
      edit(poses) {
        editPose(properties, poses, world.skeletonGlobal, (setting) => {
          const targets = targetsOf(setting);
          return targets.every(Boolean)
            ? targets.map((target) => world.nodeGlobal(target))
            : targets.map(() => null);
        });
      },
    };
  };
  reader.nodeTargets = (node) => {
    const { active, settings } = node.properties as P;
    // Relay timing depends on every declared target, even when the edit skips an incomplete setting.
    return active ? settings.flatMap(targetsOf).filter(Boolean) : [];
  };
  return reader;
}
