import ReactThreeTestRenderer from '@react-three/test-renderer';
import type * as THREE from 'three';
import { describe, expect, it, onTestFinished } from 'vitest';
import { parsedNode } from '../../../parser/testing/parserKit';
import {
  describeGizmoToggle,
  describeSelectionBox,
  type GizmoNodeCase,
} from '../../../r3f/testing/gizmoContract';
import { GizmoScene } from '../../../r3f/testing/GizmoScene';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { RootMotionView } from './Component';
import '.';

async function mount(
  properties: Record<string, string>,
  { selectedPath = null as string | null, showGizmos = true } = {}
) {
  const renderer = await ReactThreeTestRenderer.create(
    <GizmoScene nodePath="View" selectedPath={selectedPath} showGizmos={showGizmos}>
      <RootMotionView node={parsedNode({ type: 'RootMotionView', name: 'View' }, properties)}>
        <group name="Child" />
      </RootMotionView>
    </GizmoScene>
  );
  onTestFinished(() => renderer.unmount());
  await settleLoads();
  return renderer;
}

const viewCase: GizmoNodeCase = {
  nodePath: 'View',
  drawnFor: 'every-node',
  mount: (place) => mount({ radius: '4.0' }, place),
};
describeGizmoToggle('<RootMotionView>', viewCase);
describeSelectionBox('<RootMotionView>', viewCase, { min: [-4, 0, -4], max: [4, 0.001, 4] });

async function drawnGrid(properties: Record<string, string> = {}) {
  const renderer = await mount(properties);
  return renderer.scene.findByType('LineSegments').instance as THREE.LineSegments;
}

describe('<RootMotionView>', () => {
  it('draws the grid of its radius and cell size', async () => {
    const { geometry } = await drawnGrid({ radius: '2.0' });

    expect(geometry.getAttribute('position').count).toBe(144);
  });

  it('blends with the scene behind it and writes no depth', async () => {
    const { transparent, depthTest, depthWrite } = (await drawnGrid()).material as THREE.Material;

    expect({ transparent, depthTest, depthWrite }).toEqual({
      transparent: true,
      depthTest: true,
      depthWrite: false,
    });
  });

  it('draws on the render layers of its node', async () => {
    expect((await drawnGrid({ layers: '4' })).userData.godotLayers).toBe(4);
  });

  it('draws nothing for a radius of zero (edge case)', async () => {
    const renderer = await mount({ radius: '0.0' });

    expect(renderer.scene.findAllByType('LineSegments')).toEqual([]);
  });

  it('places its children with the Gizmos toggle off', async () => {
    const renderer = await mount({}, { showGizmos: false });

    expect(renderer.scene.findAllByProps({ name: 'Child' })).toHaveLength(1);
  });
});
