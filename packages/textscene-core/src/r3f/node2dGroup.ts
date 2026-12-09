import { extend } from '@react-three/fiber';
import * as THREE from 'three';
import { node2dPartsMatrixInto } from './node2dTransform.js';

/**
 * The three group of a Node2D. Its matrix is Godot's float `Transform2D` of its parts
 * (`transform_2d.h:249`, `node_2d.cpp:135-137`), not three's double compose, so every reader of
 * `matrixWorld` agrees with Godot to the last bit. `rotation.z` and `position.y` hold the parts
 * conjugated by F, as `node2dGroupProps` writes them and an animation track drives them.
 */
export class Node2DGroupObject extends THREE.Group {
  /** Godot's `skew`, which no Euler rotation and scale can hold. */
  skew = 0;

  /** Written only by `updateMatrix`, so the trigonometry runs only when a part changes. */
  private readonly composed = { rotation: NaN, skew: NaN, sx: NaN, sy: NaN, x: NaN, y: NaN, z: NaN };

  override updateMatrix(): void {
    if (this.isComposed()) return;
    const { rotation, position, scale, skew } = this;
    const c = this.composed;
    c.rotation = rotation.z;
    c.skew = skew;
    c.sx = scale.x;
    c.sy = scale.y;
    c.x = position.x;
    c.y = position.y;
    c.z = position.z;
    node2dPartsMatrixInto(this.matrix, position, rotation.z, scale, skew);
    this.matrixWorldNeedsUpdate = true;
  }

  private isComposed(): boolean {
    const c = this.composed;
    return (
      c.rotation === this.rotation.z &&
      c.skew === this.skew &&
      c.sx === this.scale.x &&
      c.sy === this.scale.y &&
      c.x === this.position.x &&
      c.y === this.position.y &&
      c.z === this.position.z
    );
  }
}

/** An element, not a `<primitive>`: R3F builds it, so it takes `position`, `rotation`, `scale` and `skew` props. */
export const Node2DGroup = extend(Node2DGroupObject);
