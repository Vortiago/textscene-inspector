import { it, expect } from 'vitest';
import { TscnParser } from '../../../../../parser/TscnParser';
import { liveTreeOf } from '../../../../../r3f/liveSceneTree';
import { contextOver } from '../../../../../r3f/liveSceneTree.testkit';
import { modifiersOf } from '../../../skeleton3d/sceneModifiers';
import { BonePoses, poseUnder } from '../../../skeleton3d/skeletonPose';
import type { Skeleton3DProperties } from '../../../skeleton3d/types';
import '../../aimmodifier3d/index.r3f';
import '../../converttransformmodifier3d/index.r3f';
import '../../copytransformmodifier3d/index.r3f';
import '../../twoboneik3d/index.r3f';
import { checkRotations, modifierPoses } from './modifierPoses';

it.each(modifierPoses)('$scene $variant matches Godot', (sample) => {
  const scene = new TscnParser().parse(sample.source);
  const tree = liveTreeOf(scene.nodes, contextOver(scene, {}));
  const rig = tree.at('Root/Skeleton3D')!;
  const { bones, showRestOnly } = rig.step.node.properties as Skeleton3DProperties;
  const { edits } = modifiersOf(rig, tree, new Map());
  const pose = poseUnder(new BonePoses(bones, showRestOnly), edits);
  checkRotations(
    sample,
    Object.fromEntries(
      bones.map(({ name }, index) => {
        const { x, y, z, w } = pose.poseRotation(index);
        return [name, [x, y, z, w] as [number, number, number, number]];
      })
    )
  );
});

it('identifies a changed rotation', () => {
  const sample = modifierPoses[0]!;
  expect(() => checkRotations(sample, { b3: [0, 0, 0, 1] })).toThrow(
    /unit-aim-modifier-3d-ribbon\.tscn .*b3\.z.*0.*-0\.90181/
  );
});

it('accepts the opposite quaternion for the same rotation', () => {
  checkRotations(modifierPoses[0]!, { b3: [0, 0, 0.90181, -0.432133] });
});
