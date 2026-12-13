import { sameEntries } from '../../../utils/sameEntries';
import { sameData } from '../../../utils/sameData';
import type * as THREE from 'three';
import { sameTransform3D, type Transform3D } from '../../../godot/math/transform3d';
import type { BoneAttachment3DProperties } from '../../../nodes/3d/skeleton/boneattachment3d/types';
import { seatBoneAttachments } from '../../../nodes/3d/skeleton/boneattachment3d/boneAttachmentSeats';
import type { Skeleton3DProperties } from '../../../nodes/3d/skeleton3d/types';
import type { Bone } from '../../../nodes/3d/skeleton3d/skeletonPose';
import { projectTreeSettings } from '../../../parser/projectSettingsParser';
import type { TscnNode } from '../../../parser/types';
import { importedBoneTables } from '../../../resources/formats/glb/godotNodes';
import { snapshotOver, type ResourceSnapshot } from '../../../resources/reading';
import { joinPath } from '../../../utils/nodePath';
import { NOTHING_CACHED } from '../../cacheSources';
import { keptPerLivePath } from '../../keptPerLivePath';
import { posedSkeletonOf } from '../../../nodes/3d/skeleton3d/skeletonBindings';
import { liveNodePatches, sceneAttachments } from '../../liveNodePatches';
import { liveScenePassResults, type LiveScenePass } from '../../liveScenePass';
import { LiveTree } from '../../liveSceneTree';
import { flattenGlbObjects } from './glbHierarchy';
import { glbFrames } from './glbPathLookup';
import { displayPath, glbPoseNodes, poseTree } from './glbPoseTree';

interface RigPose {
  bones: readonly Bone[];
  showRestOnly: boolean;
}

export interface GlbFrameSeats {
  poses: Map<string, RigPose>;
  seats: Map<string, { bone: number; local: Transform3D; topLevel?: boolean }>;
}

function readSeats(
  tree: LiveTree,
  snapshot: ResourceSnapshot,
  root: THREE.Object3D,
  path: string
): GlbFrameSeats {
  const poses: GlbFrameSeats['poses'] = new Map();
  const seats: GlbFrameSeats['seats'] = new Map();
  const bindings = sceneAttachments(tree, snapshot);
  const patches = liveScenePassResults(liveNodePatches, tree, snapshot);
  const riders = liveScenePassResults(seatBoneAttachments, tree, snapshot);
  const projected = poseTree(tree);
  for (const frame of glbFrames(flattenGlbObjects(root))) {
    const key = joinPath(path, frame.path);
    const node = projected.at(key)?.step.node;
    if (!node) continue;
    if (frame.kind === 'skeleton') {
      const rig = node.properties as Skeleton3DProperties;
      const driven = bindings.poses.get(key);
      if (driven || rig.poseOverrides)
        poses.set(frame.path, { bones: driven?.drawnBones ?? rig.bones, showRestOnly: rig.showRestOnly });
    } else {
      const props = node.properties as BoneAttachment3DProperties;
      const captured = (patches.get(key) ?? bindings.updates?.seats.get(key))?.transform as
        Transform3D | undefined;
      if (!props.top_level && !props.bindingOverrides && !captured) continue;
      const rider = riders.get(key);
      const binding = bindings.bindings.get(key)!;
      const local = rider?.localUnder(null) ?? captured ?? props.transform!;
      if (props.top_level) {
        seats.set(frame.path, { bone: -1, local, topLevel: true });
        continue;
      }
      let bone = binding.external ? -1 : (rider?.bone ?? -1);
      // Riding the joint is exact only until a later relay supplies a different
      // local. In that case mount under the skeleton, even for an unedited rider.
      if (captured && bone >= 0 && binding.skeleton) {
        const posed = posedSkeletonOf(binding.skeleton, projected, patches, bindings);
        if (!sameTransform3D(local, posed.globalPose(bone))) bone = -1;
      }
      seats.set(frame.path, { bone, local });
    }
  }
  return { poses, seats };
}

const keepSeats = keptPerLivePath<GlbFrameSeats>(
  (a, b) => sameEntries(a.seats, b.seats, sameData) && sameEntries(a.poses, b.poses, sameData)
);
export const glbFrameSeats: LiveScenePass<GlbFrameSeats> = (tree, snapshot) => {
  const results = new Map<string, GlbFrameSeats>();
  const projected = poseTree(tree);
  projected.fold<void, void>(undefined, ({ step, path }, _, descend) => {
    const root = step.groups.find((group) => group.glb)?.glb;
    if (root && importedBoneTables(root))
      results.set(
        displayPath(projected, path),
        keepSeats(step.node, path, readSeats(tree, snapshot, root, path))
      );
    descend();
  });
  return results;
};

// A detached clone has no instancing scene, so only paths within the GLB resolve.
export function standaloneSeats(root: THREE.Object3D, overrides: readonly TscnNode[]) {
  const children = glbPoseNodes(root, overrides);
  const name = root.name || root.type;
  const tree = new LiveTree([{ type: 'Node3D', name, properties: {}, rawProperties: {}, children }], {
    sceneCache: NOTHING_CACHED,
    project: projectTreeSettings(null),
    internalResources: [],
    externalResources: [],
  });
  return readSeats(tree, snapshotOver(NOTHING_CACHED), root, name);
}
