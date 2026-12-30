import type { ComponentProps, ComponentType } from 'react';
import { extend } from '@react-three/fiber';
import * as THREE from 'three';
import { node2dPartsMatrixInto } from './node2dTransform.js';
import type { CanvasStepUserData } from './snappedCanvasTransform.js';

/** A Node2D's group: its matrix is Godot's float transform of its F-conjugated parts (`node_2d.cpp:136`). */
class Node2DGroupObject extends THREE.Group {
  /** Godot's `skew`, which no Euler rotation and scale can hold. */
  skew = 0;

  /** Written only by `updateMatrix`, so its trigonometry runs only when a part changes. */
  private readonly composed = { rotation: NaN, skew: NaN, sx: NaN, sy: NaN, x: NaN, y: NaN, z: NaN };

  override copy(source: this, recursive?: boolean): this {
    super.copy(source, recursive);
    this.skew = source.skew;
    return this;
  }

  override updateMatrix(): void {
    // three's own sets the flag on every call, and `updateWorldMatrix` reads it.
    this.matrixWorldNeedsUpdate = true;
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

/** An element, not a `<primitive>`, so R3F sets `position`, `rotation`, `scale` and `skew` on it. */
const Node2DGroupElement = extend(Node2DGroupObject);

type Node2DGroupElementProps = Omit<ComponentProps<typeof Node2DGroupElement>, 'userData'> & {
  // Required, so that no item misses its rounding in `snappedCanvasTransformInto`.
  userData: CanvasStepUserData;
};

export const Node2DGroup = Node2DGroupElement as ComponentType<Node2DGroupElementProps>;
