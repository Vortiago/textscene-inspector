/**
 * <PathFollow3D> places its group at the sampled curve point, falls back to the
 * authored transform when no curve is in scope, and draws a previewer-only handle while selected.
 */
import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import type { TscnNode } from '../../../parser/types';
import { PathFollow3D } from './Component';
import { parsePathFollow3D } from './parser';
import { Path3DCurveProvider } from '../../../r3f/contexts/Path3DCurveContext';
import { type Curve3DData } from '../../../resources/curves/curve3d';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { GizmoScene } from '../../../r3f/testing/GizmoScene';

// Straight curve along +X, (0,0,0) → (10,0,0), length 10.
const NO_HANDLE = { x: 0, y: 0, z: 0 };
const STRAIGHT: Curve3DData = {
  bakeInterval: 0.2,
  tilts: [],
  upVectorEnabled: true,
  points: [
    { in: NO_HANDLE, out: NO_HANDLE, position: { x: 0, y: 0, z: 0 } },
    { in: NO_HANDLE, out: NO_HANDLE, position: { x: 10, y: 0, z: 0 } },
  ],
};

function followNode(name = 'MyFollow', props: Record<string, string> = {}): TscnNode {
  return {
    rawProperties: {},
    name,
    type: 'PathFollow3D',
    children: [],
    properties: parsePathFollow3D({ type: 'node', attributes: { type: 'PathFollow3D', name } }, props),
  };
}

async function render(
  sampler: Curve3DData | null,
  props: Record<string, string>,
  selectedPath: string | null = null,
  showGizmos = true
) {
  return ReactThreeTestRenderer.create(
    <NodePathProvider path="Path">
      <Path3DCurveProvider value={sampler}>
        <GizmoScene
          nodePath="Path/MyFollow"
          selectedPath={selectedPath ? `Path/${selectedPath}` : null}
          showGizmos={showGizmos}
        >
          <PathFollow3D node={followNode('MyFollow', props)} />
        </GizmoScene>
      </Path3DCurveProvider>
    </NodePathProvider>
  );
}

function namedGroup(renderer: Awaited<ReturnType<typeof render>>): THREE.Object3D | undefined {
  return renderer.scene
    .findAllByType('Group')
    .map((g) => g.instance as THREE.Object3D)
    .find((o) => o.name === 'MyFollow');
}

describe('<PathFollow3D>', () => {
  it('places the group at the curve midpoint for progress = half the length', async () => {
    const renderer = await render(STRAIGHT, { progress: '5' });
    const group = namedGroup(renderer)!;
    expect(group.position.x).toBeCloseTo(5, 3);
    expect(group.position.y).toBeCloseTo(0, 3);
    expect(group.position.z).toBeCloseTo(0, 3);
  });

  it('ignores progress_ratio, which a scene file cannot deliver to the node', async () => {
    // `set_progress_ratio` needs the Path3D parent bound, which happens on
    // enter-tree, after the loader has applied properties (path_3d.cpp:503).
    // A ratio of 1.0 on a 10 m curve would be the far end. Godot loads 0.
    const renderer = await render(STRAIGHT, { progress_ratio: '1.0' });
    expect(namedGroup(renderer)!.position.x).toBeCloseTo(0, 3);
  });

  it('clamps rather than wrapping a progress past the end, whatever loop says', async () => {
    // The sampler clamps (curve.cpp:2024) and nothing wraps a scene-loaded
    // progress, so 15 on a 10 m curve is the end, not 5 in from the start.
    const renderer = await render(STRAIGHT, { progress: '15', loop: 'true' });
    expect(namedGroup(renderer)!.position.x).toBeCloseTo(10, 3);
  });

  it('uses absolute progress', async () => {
    const renderer = await render(STRAIGHT, { progress: '2.5' });
    expect(namedGroup(renderer)!.position.x).toBeCloseTo(2.5, 3);
  });

  it('applies v_offset along the up axis in NONE rotation mode', async () => {
    const renderer = await render(STRAIGHT, {
      progress: '5',
      rotation_mode: '0',
      v_offset: '3',
    });
    const group = namedGroup(renderer)!;
    expect(group.position.x).toBeCloseTo(5, 3);
    expect(group.position.y).toBeCloseTo(3, 3);
  });

  it('falls back to the authored Node3D transform when no curve is in scope', async () => {
    const renderer = await render(null, {
      transform: 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 7, 8, 9)',
    });
    const group = namedGroup(renderer)!;
    expect(group.position.x).toBeCloseTo(7, 3);
    expect(group.position.y).toBeCloseTo(8, 3);
    expect(group.position.z).toBeCloseTo(9, 3);
  });

  it('hides the follow handle unless selected', async () => {
    const hidden = await render(STRAIGHT, { progress: '5' }, null);
    expect(hidden.scene.findAllByType('LineSegments')).toHaveLength(0);
    const shown = await render(STRAIGHT, { progress: '5' }, 'MyFollow');
    expect(shown.scene.findAllByType('LineSegments')).toHaveLength(1);
  });

  it('hides the follow handle with the Gizmos toggle off, selected', async () => {
    const off = await render(STRAIGHT, { progress: '5' }, 'MyFollow', false);
    expect(off.scene.findAllByType('LineSegments')).toHaveLength(0);
  });

  it('places its group on the curve the same with the Gizmos toggle on and off', async () => {
    const on = namedGroup(await render(STRAIGHT, { progress: '5' }, 'MyFollow'))!;
    const off = namedGroup(await render(STRAIGHT, { progress: '5' }, 'MyFollow', false))!;
    expect([off.position.toArray(), off.quaternion.toArray()]).toEqual([
      on.position.toArray(),
      on.quaternion.toArray(),
    ]);
    expect(off.position.x).toBeCloseTo(5, 3);
  });
});
