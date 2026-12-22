import { liveClassOf } from '../../../../resources/liveNode.js';
import { poseTree } from '../../../../r3f/internal/glb-scene-root/glbPoseTree.js';
import { passGlobals, type PassGlobals } from '../../../../r3f/liveGlobalTransform.js';
import { liveNodePatches, sceneAttachments } from '../../../../r3f/liveNodePatches.js';
import { liveScenePassResults, type LiveScenePass } from '../../../../r3f/liveScenePass.js';
import type { LiveLink, LiveTree } from '../../../../r3f/liveSceneTree.js';
import { keptPerLivePath } from '../../../../r3f/keptPerLivePath.js';
import { layeredPatches, NO_PATCHES } from '../../../../r3f/nodePatch.js';
import {
  identityTransform3D,
  multiplyTransform3D,
  orthonormalizedTransform3D,
  sameTransform3D,
  type Transform3D,
} from '../../../../godot/math/transform3d.js';
import { sameElements } from '../../../../utils/sameElements.js';
import { posedSkeletonOf, type PosedSkeleton } from '../../../3d/skeleton3d/skeletonBindings.js';
import type { BoneSample } from '../../../3d/skeleton3d/poseSample.js';
import type { BoneSeat } from '../../../3d/skeleton3d/useSeatedGroup.js';
import { poseAtSimulator } from '../../../3d/skeleton/physicalbonesimulator3d/simulatorPose.js';
import { boneSimulationOf } from './boneSimulation.js';
import type { PhysicalBone3DProperties } from './types.js';

interface PlacedSeat extends BoneSeat {
  posed: PosedSkeleton;
  space: readonly Transform3D[];
}

/** Each PhysicalBone3D seat by live path (`physical_bone_3d.cpp:96-106`, `:757-760`). */
export const seatPhysicalBones: LiveScenePass<BoneSeat> = (tree, snapshot) => {
  const seats = new Map<string, BoneSeat>();
  const patches = liveScenePassResults(liveNodePatches, tree, snapshot);
  const attachments = sceneAttachments(tree, snapshot);
  tree = poseTree(tree);
  const globals = passGlobals(tree, layeredPatches(attachments.updates?.seats ?? NO_PATCHES, patches));
  const posedByPath = new Map<string, PosedSkeleton>();
  const posedOf = (skeleton: LiveLink): PosedSkeleton => {
    let posed = posedByPath.get(skeleton.path);
    if (!posed)
      posedByPath.set(skeleton.path, (posed = posedSkeletonOf(skeleton, tree, patches, attachments)));
    return posed;
  };
  // A simulator binds the first body of each bone in child order (physical_bone_simulator_3d.cpp:138-145).
  const boundBones = new Set<string>();
  const binds = (parentPath: string, bone: number): boolean => {
    const key = `${parentPath}\0${bone}`;
    if (boundBones.has(key)) return false;
    boundBones.add(key);
    return true;
  };
  tree.fold<void, void>(undefined, (link, _, descend) => {
    if (liveClassOf(link.step.node) === 'PhysicalBone3D') {
      const seat = seatOf(link, tree, globals, posedOf, binds);
      if (seat) seats.set(link.path, keepSeat(link.step.node, link.path, seat));
    }
    descend();
  });
  return seats;
};

const keepSeat = keptPerLivePath<PlacedSeat>(
  (kept, seat) =>
    kept.posePath === seat.posePath &&
    kept.posed === seat.posed &&
    sameElements(kept.space, seat.space, sameTransform3D)
);

function seatOf(
  link: LiveLink,
  tree: LiveTree,
  globals: PassGlobals,
  posedOf: (skeleton: LiveLink) => PosedSkeleton,
  binds: (parentPath: string, bone: number) => boolean
): PlacedSeat | null {
  const simulation = boneSimulationOf(tree, link.path);
  if (!simulation) return null;
  const { parent, skeleton, isActive } = simulation;
  const properties = link.step.node.properties as PhysicalBone3DProperties;
  const posed = posedOf(skeleton);
  const bone = posed.findBone(properties.bone_name);
  const skeletonGlobal = globals.globalAt(skeleton.path);
  const parentInverse = properties.top_level ? null : globals.inverseGlobalAt(parent.path);
  const space = parentInverse
    ? [skeletonGlobal, properties.body_offset, parentInverse]
    : [skeletonGlobal, properties.body_offset];
  const localOn = restSeatOn(skeletonGlobal, properties.body_offset, parentInverse);
  if (bone < 0) {
    const local = localOn(identityTransform3D());
    return { posePath: null, posed, space, localUnder: () => local };
  }
  // Under a Skeleton3D, the slot is the skeleton's own simulator, the last modifier, so the final pose.
  const atSlot = (pose: BoneSample | null) =>
    poseAtSimulator(posed.posesUnder(pose), parent.step.node).globalPose(bone);
  // physical_bone_simulator_3d.cpp:366-380 resets only a bound body, so an unbound one holds its entry seat.
  const isBound = binds(parent.path, bone);
  const follows = isActive && isBound;
  const entry = localOn(follows ? atSlot(null) : posed.globalPoseBeforeModifiers(bone));
  return {
    posePath: follows ? skeleton.path : null,
    posed,
    space,
    localUnder: (pose) => (pose && follows ? localOn(atSlot(pose)) : entry),
  };
}

/** `reset_to_rest_position` for a bone at `boneGlobal`, a global transform where `parentInverse` is null. */
function restSeatOn(
  skeletonGlobal: Transform3D,
  bodyOffset: Transform3D,
  parentInverse: Transform3D | null
): (boneGlobal: Transform3D) => Transform3D {
  return (boneGlobal) => {
    const global = orthonormalizedTransform3D(
      multiplyTransform3D(multiplyTransform3D(skeletonGlobal, boneGlobal), bodyOffset)
    );
    return parentInverse ? multiplyTransform3D(parentInverse, global) : global;
  };
}
