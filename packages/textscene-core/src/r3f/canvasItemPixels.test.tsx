import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { mutableTransform2D } from '../godot/math/transform2d';
import { CanvasItemPixels, drawnCanvasTransformInto } from './canvasItemPixels';
import { CANVAS_ITEM_USER_DATA } from './snappedCanvasTransform';

/** An item at (10.4, 20.6) that draws one mesh and holds a light. */
async function litItem(snapsToPixel: boolean) {
  const { scene } = await ReactThreeTestRenderer.create(
    <group position={[10.4, -20.6, 0]} userData={CANVAS_ITEM_USER_DATA}>
      <CanvasItemPixels snapsToPixel={snapsToPixel}>
        <mesh name="Pixels" matrixAutoUpdate={false} />
      </CanvasItemPixels>
      <object3D name="Light" position={[1, 0, 0]} />
    </group>
  );
  const root = scene.instance as unknown as THREE.Scene;
  root.updateMatrixWorld();
  return { root, of: (name: string) => root.getObjectByName(name)! };
}

const worldOf = (object: THREE.Object3D) => {
  const { x, y } = new THREE.Vector3().setFromMatrixPosition(object.matrixWorld);
  return [x, y];
};

describe('CanvasItemPixels', () => {
  it('draws its item on a whole pixel, and leaves a light under the item where it is', async () => {
    const { of } = await litItem(true);

    expect(worldOf(of('Pixels'))).toEqual([10, -21]);
    expect(worldOf(of('Light'))).toEqual([expect.closeTo(11.4), expect.closeTo(-20.6)]);
  });

  it('keeps the fraction where the viewport does not snap', async () => {
    const { of } = await litItem(false);

    expect(worldOf(of('Pixels'))).toEqual([expect.closeTo(10.4), expect.closeTo(-20.6)]);
  });

  it('moves with its item on each update, whichever way three walks', async () => {
    const { root, of } = await litItem(true);
    root.children[0]!.position.x = 30.7;

    root.updateMatrixWorld();
    expect(worldOf(of('Pixels'))[0]).toBe(31);

    root.children[0]!.position.x = 40.2;
    const drawn = of('Pixels').parent!;
    drawn.updateWorldMatrix(true, false);
    expect(worldOf(drawn)[0]).toBe(40);
  });
});

describe('drawnCanvasTransformInto', () => {
  it('gives the snapped transform to a drawing of an item that snaps', async () => {
    const { of } = await litItem(true);
    expect(drawnCanvasTransformInto(mutableTransform2D(), of('Pixels'))).toMatchObject({ tx: 10, ty: 21 });
  });

  it('reads the place its item was drawn at, and walks no chain again', async () => {
    const { root, of } = await litItem(true);
    root.children[0]!.matrix.setPosition(30, 0, 0);

    expect(drawnCanvasTransformInto(mutableTransform2D(), of('Pixels'))).toMatchObject({ tx: 10, ty: 21 });
  });

  it('adds the offset of a drawing inside its item', async () => {
    const { of } = await litItem(true);
    const offset = new THREE.Object3D();
    offset.matrix.setPosition(0.25, -0.5, 0);
    const drawing = new THREE.Object3D();
    drawing.matrix.makeScale(2, 1, 1);
    of('Pixels').parent!.add(offset.add(drawing));

    expect(drawnCanvasTransformInto(mutableTransform2D(), drawing)).toMatchObject({
      a: 2,
      tx: 10.25,
      ty: 21.5,
    });
  });

  it('gives the fraction to a drawing in a viewport that does not snap', async () => {
    const { of } = await litItem(false);
    const { tx, ty } = drawnCanvasTransformInto(mutableTransform2D(), of('Pixels'));
    expect([tx, ty]).toEqual([expect.closeTo(10.4, 4), expect.closeTo(20.6, 4)]);
  });

  it('gives the fraction to a light, which draws no pixels of its own', async () => {
    const { of } = await litItem(true);
    expect(drawnCanvasTransformInto(mutableTransform2D(), of('Light')).tx).toBeCloseTo(11.4, 4);
  });
});
