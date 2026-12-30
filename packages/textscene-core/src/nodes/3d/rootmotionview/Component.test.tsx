import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { describe, expect, it, onTestFinished } from 'vitest';
import { parsedNode } from '../../../parser/testing/parserKit';
import {
  describeGizmoToggle,
  describeSelectionBox,
  type GizmoNodeCase,
} from '../../../r3f/testing/gizmoContract';
import { frameSceneBounds } from '../../../r3f/editorView/frameSceneBounds';
import { GizmoScene } from '../../../r3f/testing/GizmoScene';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { RootMotionView } from './Component';
import '.';

const AT_100_ON_X = 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 100, 0, 0)';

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
describeSelectionBox(
  '<RootMotionView> of a negative radius',
  { ...viewCase, mount: (place) => mount({ radius: '-4' }, place) },
  { min: [-4, 0, -4], max: [4, 0.001, 4] }
);

async function drawnGrid(properties: Record<string, string> = {}) {
  const renderer = await mount(properties);
  return renderer.scene.findByType('LineSegments').instance as THREE.LineSegments;
}

describe('<RootMotionView>', () => {
  it('draws the grid of its radius and cell size', async () => {
    const { geometry } = await drawnGrid({ radius: '8', cell_size: '2' });

    expect(geometry.getAttribute('position').count).toBe(400);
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

  it('draws nothing for a negative radius (edge case)', async () => {
    const renderer = await mount({ radius: '-2' });

    expect(renderer.scene.findAllByType('LineSegments')).toEqual([]);
  });

  it('places its children with the Gizmos toggle off', async () => {
    const renderer = await mount({ transform: AT_100_ON_X }, { showGizmos: false });
    const child = renderer.scene.findByProps({ name: 'Child' }).instance as THREE.Object3D;

    expect(child.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([100, 0, 0]);
  });

  it('gives the camera its box to frame in a scene with no mesh', async () => {
    const { scene } = await mount({ transform: AT_100_ON_X });
    const controls = { target: new THREE.Vector3() };
    const camera = new THREE.PerspectiveCamera(90);

    frameSceneBounds(scene.instance as unknown as THREE.Scene, camera, controls);

    expect(controls.target.x).toBe(100);
    // Half the 20 units of the default box, times the framing margin of 1.6.
    expect(camera.position.distanceTo(controls.target)).toBeCloseTo(16, 5);
  });
});
