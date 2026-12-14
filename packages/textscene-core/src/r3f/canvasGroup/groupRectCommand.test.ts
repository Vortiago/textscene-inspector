import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { fitGroupRectInto, groupRectCommands } from './groupRectCommand';

/** An item at `position` with `scale`, its world matrix current. */
function itemAt(position: [number, number], scale: [number, number] = [1, 1]): THREE.Object3D {
  const item = new THREE.Object3D();
  item.position.set(position[0], position[1], 0);
  item.scale.set(scale[0], scale[1], 1);
  item.updateMatrixWorld();
  return item;
}

const box = (minX: number, minY: number, maxX: number, maxY: number) =>
  new THREE.Box3(new THREE.Vector3(minX, minY, 0), new THREE.Vector3(maxX, maxY, 0));

describe('fitGroupRectInto', () => {
  it('refits one side in its own storage through edits without changing the other', () => {
    const plain = groupRectCommands();
    const composite = groupRectCommands();
    const item = itemAt([0, 0]);
    const rect = plain[0].region.rect;
    expect(fitGroupRectInto(plain, box(1, -6, 11, -2), item)).toBe(plain);
    expect(rect).toEqual({ x: 1, y: 2, w: 10, h: 4 });
    fitGroupRectInto(composite, box(13, -11, 23, -3), item);
    item.position.set(2, -1, 0);
    item.updateMatrixWorld();
    fitGroupRectInto(plain, box(4, -17, 9, -2), item);
    expect(plain[0].region.rect).toBe(rect);
    expect(rect).toEqual({ x: 2, y: 1, w: 5, h: 15 });
    expect(composite[0].region.rect).toEqual({ x: 13, y: 3, w: 10, h: 8 });
  });

  it("is the fitted world box in the item's pixels, y down", () => {
    const [command] = fitGroupRectInto(groupRectCommands(), box(110, -60, 150, -20), itemAt([100, -10]));

    expect(command).toMatchObject({ kind: 'rect', region: { rect: { x: 10, y: 10, w: 40, h: 40 } } });
  });

  it("undoes the item's scale, as Godot's affine inverse does", () => {
    const [command] = fitGroupRectInto(groupRectCommands(), box(0, -40, 80, 0), itemAt([0, 0], [2, 4]));

    expect(command).toMatchObject({ region: { rect: { x: 0, y: 0, w: 40, h: 10 } } });
  });

  it('draws white over no texture region, as the rect Godot adds (`renderer_canvas_cull.cpp:231-234`)', () => {
    const [command] = fitGroupRectInto(groupRectCommands(), box(0, -1, 1, 0), itemAt([0, 0]));

    expect(command).toMatchObject({
      modulate: { r: 1, g: 1, b: 1, a: 1 },
      region: { source: { x: 0, y: 0, w: 0, h: 0 }, clipUv: false },
    });
  });
});
