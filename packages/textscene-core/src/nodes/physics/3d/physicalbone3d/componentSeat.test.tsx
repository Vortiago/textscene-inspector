import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { objectAt, sceneRoot } from '../../../../r3f/testing/animationPlayback';
import type { BoneSample } from '../../../3d/skeleton3d/poseSample';
import { animatedPose } from '../../../3d/testing/animatedPose.testkit';
import { renderBonePoseScene } from '../../../3d/testing/bonePoseScene.testkit';
import '../../../../r3f/nodes/index';

/** A skeleton at (1, 2, 3) whose bone b0 poses at (0, 1.5, 0), and a body stored at (9, 9, 9). */
function boneScene(simulatorType: string, simulatorProperties = '', bodyProperties = ''): string {
  return `[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Skeleton3D" type="Skeleton3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 2, 3)
bones/0/name = "b0"
bones/0/rest = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0)
bones/0/position = Vector3(0, 1.5, 0)
[node name="Simulator" type="${simulatorType}" parent="Skeleton3D"]
${simulatorProperties}[node name="Body" type="PhysicalBone3D" parent="Skeleton3D/Simulator"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 9, 9, 9)
bone_name = "b0"
${bodyProperties}[node name="Shape" type="Node3D" parent="Skeleton3D/Simulator/Body"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0.1)
`;
}

/** The body group of `content` once its loads settle, with world matrices updated. */
async function renderBody(content: string) {
  const { renderer, pushPose } = await renderBonePoseScene(content);
  const root = sceneRoot(renderer);
  root.updateMatrixWorld(true);
  const push = (pose: BoneSample | null) => pushPose('Root/Skeleton3D', pose);
  return { body: objectAt(root, 'Body') as THREE.Group, shape: objectAt(root, 'Shape'), push };
}

function expectPosition(object: THREE.Object3D, x: number, y: number, z: number): void {
  expect(object.position.x).toBeCloseTo(x, 5);
  expect(object.position.y).toBeCloseTo(y, 5);
  expect(object.position.z).toBeCloseTo(z, 5);
}

describe('<PhysicalBone3D> seat', () => {
  it('stands at its bone pose in place of the stored transform', async () => {
    const { body } = await renderBody(boneScene('PhysicalBoneSimulator3D'));
    expectPosition(body, 0, 1.5, 0);
  });

  it('carries its children with the seat', async () => {
    const { shape } = await renderBody(boneScene('PhysicalBoneSimulator3D'));
    expect(shape.matrixWorld.elements.slice(12, 15)).toEqual([
      expect.closeTo(1, 5),
      expect.closeTo(3.5, 5),
      expect.closeTo(3.1, 5),
    ]);
  });

  it('collapses its children to a point under a body offset with no basis', async () => {
    const offset = 'body_offset = Transform3D(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)\n';
    const { shape } = await renderBody(boneScene('PhysicalBoneSimulator3D', '', offset));
    expect(shape.matrixWorld.elements.slice(0, 11)).toEqual(Array(11).fill(0));
  });

  it('keeps the stored transform under a parent that is no simulator', async () => {
    const { body } = await renderBody(boneScene('Node3D'));
    expectPosition(body, 9, 9, 9);
  });

  it('follows the clip a player pushes on the skeleton, and rests when it releases', async () => {
    const { body, push } = await renderBody(boneScene('PhysicalBoneSimulator3D'));
    const pose = animatedPose('b0', { position: { x: 0, y: 3, z: 0 } });

    await push(pose);
    expectPosition(body, 0, 3, 0);

    await push(null);
    expectPosition(body, 0, 1.5, 0);
  });

  // The relay's push comes after the entry seat, and an inactive simulator resets nothing.
  it('stands where a relay pushes it while the simulator is inactive', async () => {
    const relay = `[node name="Relay" type="RemoteTransform3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 7, 0, 0)
remote_path = NodePath("../Skeleton3D/Simulator/Body")
`;
    const { body } = await renderBody(boneScene('PhysicalBoneSimulator3D', 'active = false\n') + relay);
    expectPosition(body, 6, -2, -3);
  });

  it('holds its entry seat under a clip while the simulator is inactive', async () => {
    const { body, push } = await renderBody(boneScene('PhysicalBoneSimulator3D', 'active = false\n'));
    const pose = animatedPose('b0', { position: { x: 0, y: 3, z: 0 } });

    await push(pose);
    expectPosition(body, 0, 1.5, 0);
  });
});
