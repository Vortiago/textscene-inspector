import * as THREE from 'three';
import { glslShapeOf, isScalarShape, isSixteenBit, laneCountOf } from './glslTypes.js';

/** The value a uniform of `type` holds before the caller writes one: zero, as an unwritten GPU buffer. */
export function initialValue(type: string): unknown {
  const shape = glslShapeOf(type);
  if (!shape || isSixteenBit(shape.scalar))
    throw new Error(`expected a uniform of a value type the emitter writes, got ${type}`);
  const zero = shape.scalar === 'bool' ? false : 0;
  if (isScalarShape(shape)) return zero;
  if (shape.columns === 1) return VECTORS[shape.rows]!();
  const matrix = MATRICES[shape.columns];
  if (!matrix || shape.rows !== shape.columns)
    throw new Error(`expected a square matrix uniform of 2 to 4 columns, got ${type}`);
  return matrix().fromArray(new Array(laneCountOf(shape)).fill(0));
}

/** The three.js vector of each component count, which three binds as a vector of the uniform's type. */
export const VECTORS: Readonly<Record<number, () => unknown>> = {
  2: () => new THREE.Vector2(),
  3: () => new THREE.Vector3(),
  4: () => new THREE.Vector4(),
};

const MATRICES: Readonly<Record<number, () => THREE.Matrix2 | THREE.Matrix3 | THREE.Matrix4>> = {
  2: () => new THREE.Matrix2(),
  3: () => new THREE.Matrix3(),
  4: () => new THREE.Matrix4(),
};
