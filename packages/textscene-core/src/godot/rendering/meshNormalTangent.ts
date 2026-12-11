import { octahedronEncode, octahedronTangentEncode } from '../math/octahedron.js';
import { normalizedVector3, vector3Cross } from '../math/vector.js';
import { UNORM16_MAX, unorm16 } from './unorm16.js';

/**
 * An uncompressed surface's normal and tangent octahedron lanes (`rendering_server.cpp:600-700`).
 * @perFrame
 */
export function encodedNormalTangent(
  normal: readonly number[],
  tangent: readonly number[] = madeUpTangent(normal)
): [number, number, number, number] {
  const encodedNormal = octahedronEncode(normal);
  const encodedTangent = octahedronTangentEncode(tangent, tangent[3]!);
  const tangentY = unorm16(encodedTangent[1]);
  let tangentX = unorm16(encodedTangent[0]);
  // (1, 1) and (0, 1) decode alike, and Godot reads (0, 1) as a compressed surface's lanes.
  if (tangentX === 0 && tangentY === UNORM16_MAX) tangentX = UNORM16_MAX;
  return [unorm16(encodedNormal[0]), unorm16(encodedNormal[1]), tangentX, tangentY];
}

/** Godot's tangent for a surface of normals and no tangents: any one at right angles to the normal. */
export function madeUpTangent(normal: readonly number[]): number[] {
  const x = normal[0]!;
  const y = normal[1]!;
  const z = normal[2]!;
  const unit = normalizedVector3(x, y, z);
  const across = vector3Cross([z, -x, y], unit);
  const tangent = normalizedVector3(across[0], across[1], across[2]);
  return [tangent[0], tangent[1], tangent[2], 1];
}
