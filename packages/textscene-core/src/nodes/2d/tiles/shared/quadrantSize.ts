import { intOr } from '../../../../parser/valueParsers';

// tile_map_layer.cpp:3373,3430 tile_map.cpp:224
/** @canonical The quadrant size a `.tscn` value leaves on a tile node, which refuses a size below 1 */
export function quadrantSizeOr(value: string | undefined, current: number, context: string): number {
  const size = intOr(value, current, context);
  return size >= 1 ? size : current;
}
