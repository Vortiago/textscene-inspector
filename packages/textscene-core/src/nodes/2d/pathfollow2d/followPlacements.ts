import type { LiveLink } from '../../../r3f/liveSceneTree.js';
import { NO_PATCHES, type NodePatch } from '../../../r3f/nodePatch.js';
import { nodeReference, type ResourceSnapshot } from '../../../resources/reading';
import { CURVE_2D } from '../../../resources/curves/curve2d';
import { path2DSampler } from '../path2d/sampler.js';
import type { Path2DProperties } from '../path2d/types.js';
import { followPose } from './followPose.js';
import type { PathFollow2DProperties } from './types.js';

/** The pose each PathFollow2D takes on its parent Path2D's curve, as a patch by live path. */
export function followPlacements2D(
  followers: ReadonlyMap<LiveLink, readonly LiveLink[]>,
  snapshot: ResourceSnapshot
) {
  const placements = new Map<string, NodePatch>();
  for (const [parent, children] of followers) {
    const { curve } = parent.step.node.properties as Path2DProperties;
    const points = snapshot.read(nodeReference(curve, parent.step.scope), CURVE_2D).value;
    const sampler = points ? path2DSampler(points) : null;
    for (const follow of children) {
      const pose = followPose(sampler, follow.step.node.properties as PathFollow2DProperties);
      if (pose) placements.set(follow.path, { position: pose.position, rotation: pose.rotation });
    }
  }
  return placements.size ? placements : NO_PATCHES;
}
