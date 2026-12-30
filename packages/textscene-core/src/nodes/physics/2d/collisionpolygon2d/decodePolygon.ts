import { packedOr } from '../../../../parser/valueParsers.js';
import { NO_FLOATS, parsePackedVector2Array } from '../../../../resources/shapes/packedArray.js';

/** The `polygon` of a CollisionPolygon2D as x, y for each point. */
export function decodePolygon(properties: Readonly<Record<string, string>>): Float32Array {
  return packedOr(properties.polygon, parsePackedVector2Array, NO_FLOATS, 'CollisionPolygon2D polygon');
}
