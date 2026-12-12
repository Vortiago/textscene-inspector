import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { groupRectCommand } from './groupRectCommand';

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

describe('groupRectCommand', () => {
  it("is the fitted world box in the item's pixels, y down", () => {
    const command = groupRectCommand(box(110, -60, 150, -20), itemAt([100, -10]));

    expect(command).toMatchObject({ kind: 'rect', region: { rect: { x: 10, y: 10, w: 40, h: 40 } } });
  });

  it("undoes the item's scale, as Godot's affine inverse does", () => {
    const command = groupRectCommand(box(0, -40, 80, 0), itemAt([0, 0], [2, 4]));

    expect(command).toMatchObject({ region: { rect: { x: 0, y: 0, w: 40, h: 10 } } });
  });

  it('draws white over no texture region, as the rect Godot adds (`renderer_canvas_cull.cpp:231-234`)', () => {
    const command = groupRectCommand(box(0, -1, 1, 0), itemAt([0, 0]));

    expect(command).toMatchObject({
      modulate: { r: 1, g: 1, b: 1, a: 1 },
      region: { source: { x: 0, y: 0, w: 0, h: 0 }, clipUv: false },
    });
  });
});
