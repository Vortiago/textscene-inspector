import type * as THREE from 'three';

/**
 * The raw lanes `attribute` stores at each of `vertices`: `getComponent` would denormalise them.
 *
 * @canonical The stored values of an attribute at a list of vertices
 * @perFrame
 */
export function storedLanes(
  attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  vertices: ArrayLike<number>
): THREE.TypedArray {
  const lanes = storageOf(attribute);
  const values = new (lanes.constructor as new (length: number) => THREE.TypedArray)(
    vertices.length * attribute.itemSize
  );
  writeStoredLanes(attribute, vertices, values);
  return values;
}

/**
 * Writes the raw lanes `attribute` stores at each of `vertices` into `into`, in place.
 * @perFrame
 */
export function writeStoredLanes(
  attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  vertices: ArrayLike<number>,
  into: THREE.TypedArray
): void {
  const { itemSize } = attribute;
  const interleaved = attribute as THREE.InterleavedBufferAttribute;
  const isInterleaved = interleaved.isInterleavedBufferAttribute === true;
  const lanes = storageOf(attribute);
  const stride = isInterleaved ? interleaved.data.stride : itemSize;
  const offset = isInterleaved ? interleaved.offset : 0;
  for (let at = 0; at < vertices.length; at++)
    for (let lane = 0; lane < itemSize; lane++)
      into[at * itemSize + lane] = lanes[vertices[at]! * stride + offset + lane]!;
}

/** @perFrame */
function storageOf(attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.TypedArray {
  const interleaved = attribute as THREE.InterleavedBufferAttribute;
  return interleaved.isInterleavedBufferAttribute
    ? interleaved.data.array
    : (attribute as THREE.BufferAttribute).array;
}
