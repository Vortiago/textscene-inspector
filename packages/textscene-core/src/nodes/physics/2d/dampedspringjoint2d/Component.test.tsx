import { expect, it, vi } from 'vitest';
import { debugMeshesOf } from '../shared/debugDrawing.testkit';
import '.';
import './index.r3f';

vi.mock('../../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

it('<DampedSpringJoint2D> draws its far bar at the authored length', async () => {
  const [mesh] = await debugMeshesOf(
    { type: 'DampedSpringJoint2D', properties: { length: '80' } },
    { gizmos: true }
  );

  const ys = mesh!.arrays.points.map(({ y }) => y);
  expect(Math.max(...ys)).toBe(81.5); // length 80, plus half the 3 px bar
});
