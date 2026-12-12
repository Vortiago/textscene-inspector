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
  const { itemSize } = attribute;
  const interleaved = attribute as THREE.InterleavedBufferAttribute;
  const isInterleaved = interleaved.isInterleavedBufferAttribute;
  const lanes = isInterleaved ? interleaved.data.array : (attribute as THREE.BufferAttribute).array;
  const stride = isInterleaved ? interleaved.data.stride : itemSize;
  const offset = isInterleaved ? interleaved.offset : 0;
  const values = new (lanes.constructor as new (length: number) => THREE.TypedArray)(
    vertices.length * itemSize
  );
  for (let at = 0; at < vertices.length; at++)
    for (let lane = 0; lane < itemSize; lane++)
      values[at * itemSize + lane] = lanes[vertices[at]! * stride + offset + lane]!;
  return values;
}
