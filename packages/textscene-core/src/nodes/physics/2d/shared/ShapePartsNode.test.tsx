import ReactThreeTestRenderer from '@react-three/test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { parsedNode } from '../../../../parser/testing/parserKit';
import { mountedSlots, settleSlots } from '../../../../r3f/canvasShader/slotProps.testkit';
import '../../../base/node2d';
import { oneWayArrow } from './oneWayArrow';
import type { ShapePart } from './shapeLayers';
import { ShapePartsNode } from './ShapePartsNode';

vi.mock('../../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const NODE = parsedNode({ name: 'X', type: 'Node2D' });
const ARROW: ShapePart[] = [{ drawing: oneWayArrow(2), colour: { r: 1, g: 0, b: 0, a: 1 } }];

const nodeWith = (parts: ShapePart[] | null) => (
  <ShapePartsNode node={NODE} parts={parts}>
    <group name="child" />
  </ShapePartsNode>
);

async function mounted(parts: ShapePart[] | null) {
  const renderer = await ReactThreeTestRenderer.create(nodeWith(parts));
  await settleSlots();
  return renderer;
}

const commandCount = () => mountedSlots().flatMap((slot) => slot.commands).length;

describe('<ShapePartsNode>', () => {
  it('draws its parts and keeps its children', async () => {
    const renderer = await mounted(ARROW);

    expect(commandCount()).toBe(1);
    expect(renderer.scene.findAllByProps({ name: 'child' })).toHaveLength(1);
  });

  it('keeps its children and draws nothing for no parts (edge case)', async () => {
    const renderer = await mounted(null);

    expect(commandCount()).toBe(0);
    expect(renderer.scene.findAllByProps({ name: 'child' })).toHaveLength(1);
  });

  it('stops drawing when its parts go', async () => {
    const renderer = await mounted(ARROW);

    await renderer.update(nodeWith(null));
    await settleSlots();

    expect(commandCount()).toBe(0);
  });
});
