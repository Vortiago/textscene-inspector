import ReactThreeTestRenderer from '@react-three/test-renderer';
import type * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { parsedNode } from '../../parser/testing/parserKit';
import { mountedSlots, settleSlots } from '../canvasShader/slotProps.testkit';
import '../../nodes/base/node2d';
import { oneWayArrow } from '../../nodes/physics/2d/shared/oneWayArrow';
import type { ShapePart } from './shapeLayers';
import { ShapePartsNode } from './ShapePartsNode';

vi.mock('../canvasShader/CanvasShaderSlot', async () =>
  (await import('../canvasShader/slotProps.testkit')).recordingSlotModule()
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

const litItemCount = (renderer: Awaited<ReturnType<typeof mounted>>) =>
  renderer.scene.findAll((instance) => instance.instance.userData.litItem === true).length;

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

  it.each([
    ['no parts', null],
    ['parts of no commands', [{ drawing: [], colour: ARROW[0]!.colour }]],
  ])('mounts no lit pixels for %s', async (_case, parts) => {
    const renderer = await mounted(parts);

    expect(litItemCount(renderer)).toBe(0);
    await renderer.update(nodeWith(ARROW));
    expect(litItemCount(renderer)).toBe(1);
  });

  it('releases its geometries once its parts go', async () => {
    const renderer = await mounted(ARROW);
    const onDispose = vi.fn();
    (renderer.scene.findByType('Mesh').instance as THREE.Mesh).geometry.addEventListener(
      'dispose',
      onDispose
    );

    await renderer.update(nodeWith(null));

    expect(onDispose).toHaveBeenCalledTimes(1);
  });
});
