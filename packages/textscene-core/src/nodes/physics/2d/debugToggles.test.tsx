import { describe, expect, it, vi } from 'vitest';
import { subResource } from '../../../testing/subResource';
import { debugMeshesOf, type DebugNode } from './shared/debugDrawing.testkit';
import '../../../parser/TscnParser';
import '../../../r3f/nodes';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const SHAPE = subResource('RectangleShape2D', 'Shape', { size: 'Vector2(40, 40)' });
const TRIANGLE = 'PackedVector2Array(0, 0, 20, 0, 0, 20)';

const COLLISION_NODES: DebugNode[] = [
  { type: 'CollisionShape2D', properties: { shape: 'SubResource("Shape")' }, resources: [SHAPE] },
  { type: 'CollisionPolygon2D', properties: { polygon: TRIANGLE } },
];
const EDITOR_NODES: DebugNode[] = [
  { type: 'RayCast2D' },
  { type: 'ShapeCast2D', properties: { shape: 'SubResource("Shape")' }, resources: [SHAPE] },
  { type: 'PinJoint2D' },
  { type: 'GrooveJoint2D' },
  { type: 'DampedSpringJoint2D' },
];

describe.each([...COLLISION_NODES, ...EDITOR_NODES])('the debug drawing of a $type', (node) => {
  it('draws with Collisions on and Gizmos off', async () => {
    expect(await debugMeshesOf(node, { collisions: true, gizmos: false })).not.toHaveLength(0);
  });

  it('draws nothing with both off', async () => {
    expect(await debugMeshesOf(node, { collisions: false, gizmos: false })).toHaveLength(0);
  });

  it('draws once with both on', async () => {
    const withCollisions = await debugMeshesOf(node, { collisions: true, gizmos: false });
    const withBoth = await debugMeshesOf(node, { collisions: true, gizmos: true });

    expect(withBoth).toHaveLength(withCollisions.length);
  });
});

it.each(EDITOR_NODES)('a $type draws with Gizmos on and Collisions off', async (node) => {
  expect(await debugMeshesOf(node, { collisions: false, gizmos: true })).not.toHaveLength(0);
});

it.each(COLLISION_NODES)('a $type does not follow the Gizmos toggle', async (node) => {
  expect(await debugMeshesOf(node, { collisions: false, gizmos: true })).toHaveLength(0);
});
