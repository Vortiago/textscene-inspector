import { expect } from 'vitest';
import { TscnParser } from '../../../../parser/TscnParser';
import { liveTreeOf, type LiveTree } from '../../../../r3f/liveSceneTree';
import { contextOver, runPass } from '../../../../r3f/liveSceneTree.testkit';
import { liveNodePatches } from '../../../../r3f/liveNodePatches';
import type { Transform3D } from '../../../../godot/math/transform3d';
import './index';
import '../../../3d/skeleton3d/index';
import '../../../3d/skeleton/physicalbonesimulator3d/index';
import '../../../3d/skeleton/physicalbonesimulator3d/index.r3f';
import '../../../3d/skeleton/copytransformmodifier3d/index';
import '../../../3d/skeleton/copytransformmodifier3d/index.r3f';
import '../../../3d/skeleton/boneattachment3d/index';
import '../../../3d/skeleton/boneattachment3d/index.r3f';
import '../../../3d/remotetransform3d/index';

/** The live path of the body that `scene` builds. */
export const BODY = 'Root/Skeleton3D/Simulator/Body';

/** Binds the body to b1, a quarter turn about Z at (0.5, 2.5, 0) under the simulator. */
export const B1 = 'bone_name = "b1"\n';

/** b0 posed off its rest at (0, 1.5, 0), and b1 a quarter turn about Z under it, global at (0.5, 2.5, 0). */
export const BONES = `bones/0/name = "b0"
bones/0/rest = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0)
bones/0/position = Vector3(0, 1.5, 0)
bones/1/name = "b1"
bones/1/parent = 0
bones/1/rest = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0.5, 1, 0)
bones/1/position = Vector3(0.5, 1, 0)
bones/1/rotation = Quaternion(0, 0, 0.7071068, 0.7071068)
`;

/** A stored transform no case seats on, so a case that keeps it reads it back. */
export const STORED = 'transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 9, 9, 9)\n';

/** Copies b1's rotation onto b0, so b1 composes at (-1, 2, 0) with a half turn about Z. */
export const COPY = `[node name="Copy" type="CopyTransformModifier3D" parent="Skeleton3D"]
setting_count = 1
settings/0/apply_bone_name = "b0"
settings/0/reference_bone_name = "b1"
settings/0/copy = 2
settings/0/relative = false
`;

/** An override_pose attachment, which draws the skeleton through an attachment frame. */
export const DRIVER = `[node name="Driver" type="BoneAttachment3D" parent="Skeleton3D"]
bone_idx = 0
override_pose = true
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 3, 0, 0)
`;

export interface SceneParts {
  skeleton?: string;
  simulator?: string;
  simulatorType?: string;
  holder?: string;
  bone?: string;
  parent?: string;
  modifier?: string;
  laterModifier?: string;
  sibling?: string;
}

/** A skeleton at (1, 2, 3) with a simulator, and a PhysicalBone3D `Body` under `parent`. */
export function scene({
  skeleton = 'transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 2, 3)\n',
  simulator = '',
  simulatorType = 'PhysicalBoneSimulator3D',
  holder = 'Skeleton3D',
  bone = '',
  parent = 'Skeleton3D/Simulator',
  modifier = '',
  laterModifier = '',
  sibling = '',
}: SceneParts): string {
  return `[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Skeleton3D" type="Skeleton3D" parent="."]
${skeleton}${BONES}${modifier}[node name="Simulator" type="${simulatorType}" parent="${holder}"]
${simulator}[node name="Body" type="PhysicalBone3D" parent="${parent}"]
${STORED}${bone}${laterModifier}${sibling}`;
}

/** The live tree of `content`, a scene file. */
export function treeOf(content: string): LiveTree {
  const main = new TscnParser().parse(content);
  return liveTreeOf(main.nodes, contextOver(main, {}));
}

/** The transform the patches give the node at `path`, where a body that no clip moves stands. */
export function placedLocalOf(parts: SceneParts, path = BODY): Transform3D | undefined {
  return runPass(liveNodePatches, treeOf(scene(parts))).get(path)?.transform as Transform3D | undefined;
}

/** A basis by its rows, as `Transform3D` stores it. */
export type Rows = readonly [readonly number[], readonly number[], readonly number[]];
export const IDENTITY: Rows = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
export const QUARTER_Z: Rows = [
  [0, -1, 0],
  [1, 0, 0],
  [0, 0, 1],
];
export const HALF_Z: Rows = [
  [-1, 0, 0],
  [0, -1, 0],
  [0, 0, 1],
];

export function expectTransform(actual: Transform3D, [x, y, z]: Rows, origin: readonly number[]): void {
  const read = (v: { x: number; y: number; z: number }) => [v.x, v.y, v.z];
  const flat = [
    ...read(actual.basis_x),
    ...read(actual.basis_y),
    ...read(actual.basis_z),
    ...read(actual.origin),
  ];
  [...x, ...y, ...z, ...origin].forEach((value, i) => expect(flat[i]).toBeCloseTo(value, 5));
}

/** Expects the transform the patches give the node at `path`. */
export function expectPlaced(parts: SceneParts, rows: Rows, origin: readonly number[], path = BODY): void {
  const local = placedLocalOf(parts, path);
  expect(local).toBeDefined();
  expectTransform(local!, rows, origin);
}
