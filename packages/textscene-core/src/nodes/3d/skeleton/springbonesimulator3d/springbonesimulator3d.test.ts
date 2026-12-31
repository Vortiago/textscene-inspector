import { describe, expect, it } from 'vitest';
import { nodeRegistry } from '../../../../core/NodeRegistry';
import { identityTransform3D } from '../../../../godot/math/transform3d';
import { TscnParser } from '../../../../parser/TscnParser';
import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { Node3D } from '../../../base/node3d/Component';
import { parseSkeletonModifier3D } from '../skeletonmodifier3d/parser';
import './index';
import './index.r3f';

describe('SpringBoneSimulator3D registration', () => {
  it('registers the SkeletonModifier3D parse, which reads active', () => {
    expect(nodeRegistry.getRegistration('SpringBoneSimulator3D')?.parser).toBe(parseSkeletonModifier3D);
  });

  it('reuses the Node3D component so children keep their transform space', () => {
    expect(nodeComponentRegistry.get('SpringBoneSimulator3D')).toBe(Node3D);
  });

  it('registers a base component as a declared gap, so it still reads as not implemented', () => {
    expect(nodeComponentRegistry.renderIntentOf('SpringBoneSimulator3D')).toBe('pending');
  });
});

describe('the place of a SpringBoneSimulator3D in the modifier pass', () => {
  /** The edit of a simulator that writes `active` and holds a child of `childType` with `properties`. */
  function editOf(childType: string, properties = '', active = true) {
    const { nodes } = new TscnParser().parse(`[gd_scene format=3]
[node name="Simulator" type="SpringBoneSimulator3D"]
active = ${active}
[node name="Child" type="${childType}" parent="."]
${properties}`);
    const reader = nodeComponentRegistry.poseModifierOf('SpringBoneSimulator3D')!;
    return reader(nodes[0]!, { skeletonGlobal: identityTransform3D(), nodeGlobal: () => null });
  }

  it.each(['bone_name = "b0"\n', 'bone = 0\n'])('reads the pose for a collider with %j', (properties) => {
    expect(editOf('SpringBoneCollisionSphere3D', properties)?.readsOnly).toBe(true);
  });

  it.each([
    ['a collider on no bone', 'SpringBoneCollisionSphere3D', '', true],
    ['no collider', 'Node3D', '', true],
    ['an inactive simulator', 'SpringBoneCollisionSphere3D', 'bone = 0\n', false],
  ])('reads nothing for %s', (_label, childType, properties, active) => {
    expect(editOf(childType, properties, active)).toBeNull();
  });
});
