import { VARIANT_TYPE as T } from '../godot/variant/variantType.js';
import type { VariantValue } from '../godot/variant/variantValue.js';
import { basisOfTransform3D, type Transform3D } from '../godot/math/transform3d.js';
import { storedReal as f } from '../godot/math/real.js';
import type { ResourceSnapshot } from '../resources/reading';
import { seatBoneAttachments } from '../nodes/3d/skeleton/boneattachment3d/boneAttachmentSeats.js';
import { solvedNodePatchesOf } from './liveNodePatches.js';
import { liveScenePassResults } from './liveScenePass.js';
import { poseTree } from './internal/glb-scene-root/glbPoseTree.js';
import type { LiveLink, LiveTree } from './liveSceneTree.js';

type Vector2 = { readonly x: number; readonly y: number };

function transformValue(transform: Transform3D): VariantValue {
  const { x, y, z } = transform.origin;
  return { type: T.TRANSFORM3D, value: [...basisOfTransform3D(transform), x, y, z].map(f) };
}

const PLACED_VALUES: Readonly<Record<string, (patched: never) => VariantValue>> = {
  position: ({ x, y }: Vector2) => ({ type: T.VECTOR2, value: [f(x), f(y)] }),
  scale: ({ x, y }: Vector2) => ({ type: T.VECTOR2, value: [f(x), f(y)] }),
  rotation: (radians: number) => ({ type: T.FLOAT, value: f(radians) }),
  skew: (radians: number) => ({ type: T.FLOAT, value: f(radians) }),
  transform: transformValue,
};

export function placedPropertiesOf(tree: LiveTree, snapshot: ResourceSnapshot) {
  const patches = solvedNodePatchesOf(tree, snapshot);
  return (link: LiveLink, frameClass: string | null, property: string): VariantValue | undefined => {
    const patch = patches.get(link.path);
    if (patch && Object.hasOwn(patch, property) && Object.hasOwn(PLACED_VALUES, property)) {
      return PLACED_VALUES[property]!(patch[property] as never);
    }
    if (property === 'transform' && (frameClass ?? link.step.node.type) === 'BoneAttachment3D') {
      const seat = liveScenePassResults(seatBoneAttachments, tree, snapshot).get(link.path);
      if (seat) return transformValue(seat.localUnder(null));
      // An imported attachment driving the pose has no seat. Its initial transform lives on the pose tree.
      if (frameClass) {
        const transform = poseTree(tree).at(link.path)?.step.node.properties.transform;
        if (transform) return transformValue(transform as Transform3D);
      }
    }
    return undefined;
  };
}
