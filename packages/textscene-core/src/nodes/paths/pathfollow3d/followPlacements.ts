import type { LiveLink } from '../../../r3f/liveSceneTree.js';
import { NO_PATCHES, type NodePatch } from '../../../r3f/nodePatch.js';
import { nodeReference, type ResourceSnapshot } from '../../../resources/reading';
import { CURVE_3D } from '../../../resources/curves/curve3d/decode.js';
import { bakedCurve } from '../../../resources/curves/curve3d/bakedCurve.js';
import type { Path3DProperties } from '../path3d/types.js';
import { computeFollowTransform } from './followTransform.js';
import type { PathFollow3DProperties } from './types.js';

export function followPlacements(
  followers: ReadonlyMap<LiveLink, readonly LiveLink[]>,
  snapshot: ResourceSnapshot
) {
  const placements = new Map<string, NodePatch>();
  for (const [parent, children] of followers) {
    const { curve } = parent.step.node.properties as Path3DProperties;
    const held = snapshot.read(nodeReference(curve, parent.step.scope), CURVE_3D).value;
    if (!held) continue;
    const baked = bakedCurve(held);
    for (const follow of children) {
      const pose = computeFollowTransform(baked, follow.step.node.properties as PathFollow3DProperties);
      if (pose) placements.set(follow.path, { transform: pose.transform, curvePlaced: true });
    }
  }
  return placements.size ? placements : NO_PATCHES;
}
