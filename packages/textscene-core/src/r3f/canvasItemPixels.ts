import { extend } from '@react-three/fiber';
import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { copyTransform2DInto, mutableTransform2D, type MutableTransform2D } from '../godot/math/transform2d';
import {
  canvasObjectOf,
  canvasTransformInto,
  multiplyByLocal,
  threeMatrixFromTransform2DInto,
} from './node2dTransform';
import { snappedCanvasTransformInto } from './snappedCanvasTransform';

/** Written only by `writeSnappedWorld`: where each item that snaps was last placed in its canvas. */
const snappedPlaceOf = perObject((_pixels: CanvasItemPixelsObject) => mutableTransform2D());

/** What an item draws itself. The item keeps its fraction: a light, an occluder and a camera read it. */
class CanvasItemPixelsObject extends THREE.Object3D {
  /** `snap_2d_transforms_to_pixel` of the viewport the item draws in. */
  snapsToPixel = false;

  override updateMatrixWorld(force?: boolean): void {
    this.matrixWorldAutoUpdate = !this.snapsToPixel;
    if (this.snapsToPixel) this.writeSnappedWorld();
    super.updateMatrixWorld(force || this.snapsToPixel);
  }

  override updateWorldMatrix(updateParents: boolean, updateChildren: boolean, force?: boolean): void {
    this.matrixWorldAutoUpdate = !this.snapsToPixel;
    if (updateParents) this.parent?.updateWorldMatrix(true, false);
    if (this.snapsToPixel) this.writeSnappedWorld();
    super.updateWorldMatrix(false, updateChildren, force || this.snapsToPixel);
  }

  /** @perFrame */
  private writeSnappedWorld(): void {
    threeMatrixFromTransform2DInto(
      this.matrixWorld,
      snappedCanvasTransformInto(snappedPlaceOf(this), this),
      0
    );
    const canvas = canvasObjectOf(this);
    if (canvas) this.matrixWorld.premultiply(canvas.matrixWorld);
  }
}

/** An Object3D, not a group: three takes a group's `renderOrder` as the draw key. */
export const CanvasItemPixels = extend(CanvasItemPixelsObject);

/**
 * The transform Godot draws `object` with in its canvas, snapped where its viewport snaps it.
 * @perFrame
 */
export function drawnCanvasTransformInto(
  out: MutableTransform2D,
  object: THREE.Object3D
): MutableTransform2D {
  const pixels = pixelsAbove(object);
  if (!pixels?.snapsToPixel) return canvasTransformInto(out, object);
  copyTransform2DInto(out, snappedPlaceOf(pixels));
  return multiplyByLocalsBelow(out, pixels, object);
}

/** @perFrame */
function pixelsAbove(object: THREE.Object3D): CanvasItemPixelsObject | null {
  for (let above = object.parent; above; above = above.parent) {
    if (above instanceof CanvasItemPixelsObject) return above;
  }
  return null;
}

/** @perFrame */
function multiplyByLocalsBelow(
  out: MutableTransform2D,
  pixels: CanvasItemPixelsObject,
  object: THREE.Object3D
): MutableTransform2D {
  if (object === pixels) return out;
  return multiplyByLocal(multiplyByLocalsBelow(out, pixels, object.parent!), object);
}
