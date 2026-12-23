import { useCallback, useMemo } from 'react';
import {
  affineInverseTransform3D,
  multiplyTransform3D,
  transform3DXform,
  type Transform3D,
} from '../../../../godot/math/transform3d';
import { PhysicalBoneJointType as Joint } from '../../../../godot/scene/physicsBody';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { useNodePath } from '../../../../r3f/contexts/NodePathContext';
import { PluginGizmo } from '../../../../r3f/gizmo/PluginGizmo';
import { useDrawnWorldTransforms } from '../../../../r3f/gizmo/useDrawnWorldTransforms';
import { poseTree } from '../../../../r3f/internal/glb-scene-root/glbPoseTree';
import { liveTreeOf } from '../../../../r3f/liveSceneTree';
import { useLiveTreeSelection, type SharedLiveTree } from '../../../../r3f/useLiveSceneTree';
import { joinPath } from '../../../../utils/nodePath';
import { sameElements } from '../../../../utils/sameElements';
import type { Skeleton3DProperties } from '../../../3d/skeleton3d/types';
import { useLiveScenePass } from '../../../../r3f/liveScenePass';
import { node3dGroupSpread } from '../../../../r3f/nodeTransform';
import { useSeatedGroup } from '../../../3d/skeleton3d/useSeatedGroup';
import { JointGizmoLines } from '../joint3d/JointGizmoLines';
import {
  coneTwistBodySegments,
  coneTwistLocalSegments,
  FULL_CIRCLE_LIMITS,
  hingeBodySegments,
  hingeJointSegments,
  pinJointSegments,
  sixDofBodySegments,
  sixDofJointSegments,
  sliderBodySegments,
  sliderJointSegments,
} from '../joint3d/jointGizmoDrawer';
import { boneSimulationOf } from './boneSimulation';
import { seatPhysicalBones } from './physicalBoneSeats';
import type { BoneJoint, PhysicalBone3DProperties } from './types';

// physical_bone_simulator_3d.cpp:138-189
function bodyPaths({ roots, ctx }: SharedLiveTree, path: string, name: string): string[] {
  const tree = poseTree(liveTreeOf(roots, ctx));
  const simulation = boneSimulationOf(tree, path);
  if (!simulation) return [];
  const { parent, skeleton } = simulation;
  const { bones } = skeleton.step.node.properties as Skeleton3DProperties;
  const index = bones?.findIndex((bone) => bone.name === name);
  if (index === undefined || index < 0) return [];
  const bound = new Map<string, string>();
  for (const group of parent.step.groups) {
    for (const child of group.children) {
      const node = tree.stepOf(child, group.scope).node;
      if (node.type !== 'PhysicalBone3D') continue;
      const bone = (node.properties as PhysicalBone3DProperties).bone_name;
      if (!bound.has(bone)) bound.set(bone, joinPath(parent.path, child.name));
    }
  }
  const a = bound.get(name);
  if (!a) return [];
  const visited = new Set([index]);
  let ancestor = bones[index]!.parent;
  while (bones[ancestor] && !visited.has(ancestor)) {
    const b = bound.get(bones[ancestor]!.name);
    if (b) return [path, a, b];
    visited.add(ancestor);
    ancestor = bones[ancestor]!.parent;
  }
  return [];
}

// physics_bone_3d_gizmo_plugin.cpp:79-160
function parts(data: BoneJoint, joint: Transform3D, a: Transform3D, b: Transform3D): Float32Array[] {
  switch (data.type) {
    case Joint.PIN:
      return [pinJointSegments()];
    case Joint.CONE: {
      const local = coneTwistLocalSegments(data.swing, data.twist);
      return [coneTwistBodySegments(joint, a, local), coneTwistBodySegments(joint, b, local)];
    }
    case Joint.HINGE: {
      const { lower, upper } = data.enabled ? data : FULL_CIRCLE_LIMITS;
      return [
        hingeJointSegments(),
        hingeBodySegments(joint, a, 'bodyA', lower, upper),
        hingeBodySegments(joint, b, 'bodyB', lower, upper),
      ];
    }
    case Joint.SLIDER:
      return [
        sliderJointSegments(data.linearLower, data.linearUpper),
        sliderBodySegments(joint, a, 'bodyA', data.lower, data.upper),
        sliderBodySegments(joint, b, 'bodyB', data.lower, data.upper),
      ];
    case Joint['6DOF']:
      return [
        sixDofJointSegments(data.axes),
        sixDofBodySegments(joint, a, 'bodyA', data.axes),
        sixDofBodySegments(joint, b, 'bodyB', data.axes),
      ];
    default:
      return [];
  }
}

function segments(properties: PhysicalBone3DProperties, world: Transform3D, a: Transform3D, b: Transform3D) {
  // physical_bone_3d.cpp:933-939
  const offset = {
    ...properties.joint_offset,
    origin: affineInverseTransform3D(properties.body_offset).origin,
  };
  const lists = parts(properties.joint, multiplyTransform3D(world, offset), a, b);
  const out = new Float32Array(lists.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const list of lists) {
    for (let i = 0; i < list.length; i += 3) {
      const p = transform3DXform(offset, { x: list[i]!, y: list[i + 1]!, z: list[i + 2]! });
      out[at++] = p.x;
      out[at++] = p.y;
      out[at++] = p.z;
    }
  }
  return out;
}

function BoneGizmo({ properties }: { properties: PhysicalBone3DProperties }) {
  const path = useNodePath();
  const name = properties.bone_name;
  const resolve = useCallback(
    (tree: SharedLiveTree) => (path ? bodyPaths(tree, path, name) : []),
    [path, name]
  );
  const paths = useLiveTreeSelection(resolve, sameElements);
  const [world, a, b] = useDrawnWorldTransforms(paths ?? []);
  const positions = useMemo(
    () => (world && a && b ? segments(properties, world, a, b) : null),
    [properties, world, a, b]
  );
  return positions && paths?.length ? <JointGizmoLines part="joint" positions={positions} /> : null;
}

/** The body follows its seat while an active simulator binds it, else stands at its patched transform. */
export function PhysicalBone3D({ node, children }: NodeComponentProps) {
  const properties = node.properties as PhysicalBone3DProperties;
  const seat = useLiveScenePass(seatPhysicalBones, useNodePath());
  const { group, parts } = useSeatedGroup(seat, properties.transform);
  return (
    <group ref={group} name={node.name} {...node3dGroupSpread(parts)}>
      {properties.joint.type !== Joint.NONE && (
        <PluginGizmo drawnFor="every-node">
          <BoneGizmo properties={properties} />
        </PluginGizmo>
      )}
      {children}
    </group>
  );
}
