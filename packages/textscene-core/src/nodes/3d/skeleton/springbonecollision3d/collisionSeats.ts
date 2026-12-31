import { perObject } from '@textscene/utils/perObject';
import {
  basisFromQuaternion,
  basisGetRotationQuaternion,
  basisMultiply,
} from '../../../../godot/math/basis.js';
import {
  basisOfTransform3D,
  multiplyTransform3D,
  transform3DOf,
  type Transform3D,
} from '../../../../godot/math/transform3d.js';
import { vector3Add } from '../../../../godot/math/vector.js';
import { descendsFromClass } from '../../../../godot/classdb/classBaseTypes.js';
import type { TscnNode } from '../../../../parser/types.js';
import { quaternionXform } from '../../../../godot/variant/operators/matrices.js';
import { passGlobals } from '../../../../r3f/liveGlobalTransform.js';
import { liveNodePatches, sceneAttachments } from '../../../../r3f/liveNodePatches.js';
import { liveScenePassResults, type LiveScenePass } from '../../../../r3f/liveScenePass.js';
import type { LiveLink, LiveTree } from '../../../../r3f/liveSceneTree.js';
import { layeredPatches, NO_PATCHES, type NodePatch, type NodePatches } from '../../../../r3f/nodePatch.js';
import { parentPathOf } from '../../../../utils/nodePath.js';
import { isSkeleton3D } from '../../skeleton3d/isSkeleton3D.js';
import { keepSeat, withSeatsLaid, type PlacedSeat } from '../../skeleton3d/placedSeat.js';
import { passPosedSkeletons } from '../../skeleton3d/skeletonBindings.js';
import type { BoneSeat } from '../../skeleton3d/useSeatedGroup.js';
import { attachmentBindings } from '../boneattachment3d/attachmentBindings.js';
import { boneOf } from '../shared/boneOf.js';
import { globalPoseAtModifier } from '../shared/poseAtModifier.js';
import type { SkeletonModifier3DProperties } from '../skeletonmodifier3d/types.js';
import type { SpringBoneCollision3DProperties } from './types.js';

type AttachmentBindings = ReturnType<typeof attachmentBindings>;

export const seatSpringBoneCollisions: LiveScenePass<BoneSeat> = (tree, snapshot) => {
  const placed = liveScenePassResults(liveNodePatches, tree, snapshot);
  const seats = new Map<string, BoneSeat>();
  for (const [link, seat] of seatsOver(tree, placed, () => sceneAttachments(tree, snapshot)))
    seats.set(link.path, keepSeat(link.step.node, link.path, seat));
  return seats;
};

/** `placed` with each collider on its seat, over any relay write, as a node beneath it reads it. */
export const withCollisionSeats = (
  tree: LiveTree,
  placed: NodePatches,
  attachments: () => AttachmentBindings = () => attachmentBindings(tree, placed, placed)
): NodePatches => withSeatsLaid(placed, seatsOver(tree, placed, attachments));

/** `SpringBoneSimulator3D::_process_collisions`, `spring_bone_simulator_3d.cpp:1502-1514` */
function seatsOver(
  tree: LiveTree,
  placed: NodePatches,
  attachments: () => AttachmentBindings
): Map<LiveLink, PlacedSeat> {
  const seats = new Map<LiveLink, PlacedSeat>();
  const colliders = simulatedCollidersOf(tree);
  if (colliders.length === 0) return seats;
  const bindings = attachments();
  const laid = new Map<string, NodePatch>();
  const seated = layeredPatches(placed, laid);
  const globals = passGlobals(tree, layeredPatches(bindings.updates?.seats ?? NO_PATCHES, seated));
  const posedOf = passPosedSkeletons(tree, seated, () => bindings);
  for (const { link, simulator, skeleton } of colliders) {
    const properties = link.step.node.properties as SpringBoneCollision3DProperties;
    const posed = posedOf(skeleton);
    const bone = boneOf(posed.posesUnder(null), properties.boneName, properties.bone);
    if (bone < 0) continue;
    const skeletonGlobal = globals.globalAt(skeleton.path);
    const parentInverse = properties.top_level ? null : globals.inverseGlobalAt(simulator.path);
    const seat: PlacedSeat = {
      posePath: skeleton.path,
      posed,
      space: parentInverse ? [skeletonGlobal, parentInverse] : [skeletonGlobal],
      localUnder: (pose) => {
        const bonePose = globalPoseAtModifier(posed.posesUnder(pose), simulator.step.node, bone);
        const global = offsetFrom(multiplyTransform3D(skeletonGlobal, bonePose), properties);
        return parentInverse ? multiplyTransform3D(parentInverse, global) : global;
      },
    };
    laid.set(link.path, { ...placed.get(link.path), transform: seat.localUnder(null) });
    seats.set(link, seat);
  }
  return seats;
}

interface Simulation {
  simulator: LiveLink;
  skeleton: LiveLink;
}

const simulatedCollidersOf = perObject((tree: LiveTree) => {
  const colliders: (Simulation & { link: LiveLink })[] = [];
  tree.fold<Simulation | null, void>(null, (link, simulation, descend) => {
    if (simulation && namesBone(link.step.node)) colliders.push({ link, ...simulation });
    descend(simulationOf(link, tree));
  });
  return colliders;
});

function namesBone({ type, properties }: TscnNode): boolean {
  if (!descendsFromClass(type, 'SpringBoneCollision3D')) return false;
  const { boneName, bone } = properties as SpringBoneCollision3DProperties;
  return boneName !== '' || bone >= 0;
}

/** What `link` simulates its direct children on, or null for any node but an active simulator. */
function simulationOf(link: LiveLink, tree: LiveTree): Simulation | null {
  const { node } = link.step;
  if (node.type !== 'SpringBoneSimulator3D') return null;
  if (!(node.properties as SkeletonModifier3DProperties).active) return null;
  const parentPath = parentPathOf(link.path);
  const parent = parentPath ? tree.at(parentPath) : null;
  return parent && isSkeleton3D(parent.step) ? { simulator: link, skeleton: parent } : null;
}

/** `SpringBoneCollision3D::sync_pose`, `spring_bone_collision_3d.cpp:140-151` */
function offsetFrom(bone: Transform3D, offsets: SpringBoneCollision3DProperties): Transform3D {
  const basis = basisOfTransform3D(bone);
  const offset = quaternionXform(basisGetRotationQuaternion(basis), offsets.positionOffset);
  return transform3DOf(
    basisMultiply(basis, basisFromQuaternion(offsets.rotationOffset)),
    vector3Add(bone.origin, offset)
  );
}
