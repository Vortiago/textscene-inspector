import { expect, it, vi } from 'vitest';
import { debugMeshesOf } from '../shared/debugDrawing.testkit';
import '.';
import './index.r3f';

vi.mock('../../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

it('<PinJoint2D> draws its two bars as one mesh of two quads', async () => {
  const meshes = await debugMeshesOf({ type: 'PinJoint2D' }, { gizmos: true });

  expect(meshes.map(({ arrays }) => arrays.points.length)).toEqual([2 * 4]);
});
