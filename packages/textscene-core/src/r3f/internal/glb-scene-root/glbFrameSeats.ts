import { sameEntries } from '../../../utils/sameEntries';
import { sameData } from '../../../utils/sameData';
import type * as THREE from 'three';
import type { Transform3D } from '../../../godot/math/transform3d';
import type { BoneAttachment3DProperties } from '../../../nodes/3d/skeleton/boneattachment3d/types';
import {
  seatBoneAttachments,
  type BoneAttachmentSeat,
} from '../../../nodes/3d/skeleton/boneattachment3d/boneAttachmentSeats';
import type { Skeleton3DProperties } from '../../../nodes/3d/skeleton3d/types';
import type { Bone } from '../../../nodes/3d/skeleton3d/skeletonPose';
import { projectTreeSettings } from '../../../parser/projectSettingsParser';
import type { TscnNode } from '../../../parser/types';
import { importedBoneTables } from '../../../resources/formats/glb/godotNodes';
import { snapshotOver, type ResourceSnapshot } from '../../../resources/reading';
import { pathUnder } from '../../../utils/nodePath';
import { indexGlbPaths } from './glbPathLookup';
import { NOTHING_CACHED } from '../../cacheSources';
import { keptPerLivePath } from '../../keptPerLivePath';
import { liveNodePatches, sceneAttachments } from '../../liveNodePatches';
import { liveScenePassResults, type LiveScenePass } from '../../liveScenePass';
import { LiveTree } from '../../liveSceneTree';
import { flattenGlbObjects } from './glbHierarchy';
import { glbPoseNodes, poseTree } from './glbPoseTree';

interface RigPose {
  bones: readonly Bone[];
  showRestOnly: boolean;
}

interface FrameSeat {
  bone: number;
  local: Transform3D;
  topLevel?: boolean;
  rider?: BoneAttachmentSeat;
}

export interface GlbFrameSeats {
  poses: ReadonlyMap<string, RigPose>;
  seats: ReadonlyMap<string, FrameSeat>;
}

const EMPTY_SEATS: GlbFrameSeats = { poses: new Map(), seats: new Map() };

function readSeats(
  tree: LiveTree,
  snapshot: ResourceSnapshot,
  root: THREE.Object3D,
  path: string
): GlbFrameSeats {
  const poses = new Map<string, RigPose>();
  const seats = new Map<string, FrameSeat>();
  const bindings = sceneAttachments(tree, snapshot);
  const patches = liveScenePassResults(liveNodePatches, tree, snapshot);
  const riders = liveScenePassResults(seatBoneAttachments, tree, snapshot);
  const projected = poseTree(tree);
  const tables = indexGlbPaths(flattenGlbObjects(root));
  for (const frame of tables.frames.values()) {
    const key = pathUnder(path, frame.path);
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
      const binding = bindings.bindings.get(key);
      if (!binding) continue;
      const local = rider?.localUnder(null) ?? captured ?? props.transform!;
      // Only attachments that ride a joint directly inherit its animated transform.
      const relayed = bindings.updates?.relays?.placed.has(key);
      const detached = props.top_level || binding.external || relayed;
      const bone = detached ? -1 : (rider?.bone ?? -1);
      seats.set(frame.path, { bone, local, topLevel: props.top_level, rider: detached ? rider : undefined });
    }
  }
  return poses.size || seats.size ? { poses, seats } : EMPTY_SEATS;
}

const keepSeats = keptPerLivePath<GlbFrameSeats>(
  (a, b) => sameEntries(a.seats, b.seats, sameData) && sameEntries(a.poses, b.poses, sameData)
);
export const glbFrameSeats: LiveScenePass<GlbFrameSeats> = (tree, snapshot) => {
  const results = new Map<string, GlbFrameSeats>();
  const projected = poseTree(tree);
  // Rebuilding a projected step replaces its node even when the instance and its pose are unchanged.
  projected.fold<void, void>(undefined, ({ raw, step, path }, _, descend) => {
    const root = step.groups.find((group) => group.glb)?.glb;
    if (root && importedBoneTables(root))
      results.set(path, keepSeats(raw, path, readSeats(tree, snapshot, root, path)));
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
