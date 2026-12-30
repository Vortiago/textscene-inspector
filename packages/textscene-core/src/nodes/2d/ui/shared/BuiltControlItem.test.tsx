import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { CANVAS_ITEM_USER_DATA } from '../../../../r3f/snappedCanvasTransform';
import { BuiltControlItem } from './BuiltControlItem';

async function itemAt(snapToPixels: boolean) {
  const renderer = await ReactThreeTestRenderer.create(
    <BuiltControlItem name="_bar" position={{ x: 10.5, y: 20.4 }} renderOrder={7} snapToPixels={snapToPixels}>
      <mesh />
    </BuiltControlItem>
  );
  return renderer.scene.children[0]!.instance;
}

describe('BuiltControlItem', () => {
  it('rounds its position, halves up (control.cpp:731-734)', async () => {
    expect((await itemAt(true)).position.toArray()).toEqual([11, -20, 0]);
  });

  it('keeps its position in a project that does not snap its Controls', async () => {
    expect((await itemAt(false)).position.toArray()).toEqual([10.5, -20.4, 0]);
  });

  it('is a canvas item of its own, with its name and its draw order', async () => {
    const item = await itemAt(true);
    expect(item.userData).toBe(CANVAS_ITEM_USER_DATA);
    expect(item).toMatchObject({ name: '_bar', renderOrder: 7 });
  });
});
