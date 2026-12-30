import { expect, it, vi } from 'vitest';
import { debugMeshesOf } from '../shared/debugDrawing.testkit';
import '.';
import './index.r3f';

vi.mock('../../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

it('<GrooveJoint2D> draws the frame at its length, then the offset bar at its offset', async () => {
  const [mesh] = await debugMeshesOf(
    { type: 'GrooveJoint2D', properties: { length: '60', initial_offset: '20' } },
    { gizmos: true }
  );

  const ys = mesh!.arrays.points.map(({ y }) => y);
  const [frame, offsetBar] = [ys.slice(0, -4), ys.slice(-4)];
  expect(Math.max(...frame)).toBeCloseTo(61.5, 5); // length 60, plus half the 3 px bar
  expect(Math.min(...offsetBar)).toBeCloseTo(17.5, 5); // offset 20, less half the 5 px bar
  expect(Math.max(...offsetBar)).toBeCloseTo(22.5, 5);
});
