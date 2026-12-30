import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { Node3DProperties } from '../../base/node3d/types';
import type { Transform3D } from '../../../godot/math/transform3d';
import type { TscnNode } from '../../../parser/types';
import { Skeleton3D } from './Component';

function makeNode(properties: Node3DProperties): TscnNode {
  return {
    rawProperties: {},
    name: properties.name ?? 'Skeleton3D',
    type: 'Skeleton3D',
    children: [],
    properties,
  };
}

function skeletonNode(): TscnNode {
  return makeNode({ name: 'MySkeleton' });
}

describe('<Skeleton3D>', () => {
  it('renders a named group', async () => {
    const renderer = await ReactThreeTestRenderer.create(<Skeleton3D node={skeletonNode()} />);
    expect(renderer.scene.findByProps({ name: 'MySkeleton' })).toBeDefined();
  });

  it('applies transform origin to position', async () => {
    const idTransform: Transform3D = {
      basis_x: { x: 1, y: 0, z: 0 },
      basis_y: { x: 0, y: 1, z: 0 },
      basis_z: { x: 0, y: 0, z: 1 },
      origin: { x: 2, y: 3, z: 4 },
    };
    const renderer = await ReactThreeTestRenderer.create(
      <Skeleton3D node={makeNode({ name: 'Transformed', transform: idTransform })} />
    );
    const group = renderer.scene.findByProps({ name: 'Transformed' });
    expect(group.instance.position.x).toBe(2);
    expect(group.instance.position.y).toBe(3);
    expect(group.instance.position.z).toBe(4);
  });

  it('seats its children in its group', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <Skeleton3D node={skeletonNode()}>
        <group name="Child" />
      </Skeleton3D>
    );
    const { parent } = renderer.scene.findByProps({ name: 'Child' }).instance;
    expect(parent?.name).toBe('MySkeleton');
  });
});
