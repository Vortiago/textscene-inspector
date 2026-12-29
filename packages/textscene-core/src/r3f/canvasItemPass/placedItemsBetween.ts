import {
  multiplyTransform2D,
  TRANSFORM2D_IDENTITY,
  type Transform2DColumns,
} from '../../godot/math/transform2d';
import type { CanvasItemPassResult } from './canvasItemPass';

/** A canvas item of a skipped chain, which moves the items below it. */
export interface PlacedItem {
  readonly local: Transform2DColumns;
  readonly ySortEnabled: boolean;
}

/**
 * The items from below `above`, or the chain start, to `itemParent`, less the Controls the caller solves.
 *
 * @canonical The items a chain of the live tree hands an item drawn away from it
 */
export function placedItemsBetween(
  results: ReadonlyMap<string, CanvasItemPassResult>,
  above: string | null,
  itemParent: string
): readonly PlacedItem[] {
  const innermostFirst: PlacedItem[] = [];
  let path: string | null = itemParent;
  while (path !== null && path !== above) {
    const item = results.get(path);
    if (!item) break;
    const { local, ySortEnabled } = item.fields;
    if (local) innermostFirst.push({ local, ySortEnabled });
    path = item.parent;
  }
  return innermostFirst.reverse();
}

/**
 * The transform of the innermost of `items`, outermost first, where no viewport rounds them.
 *
 * @canonical The product of a chain of placed canvas items
 */
export function placementOfItems(items: readonly PlacedItem[]): Transform2DColumns {
  return items.reduce((above, { local }) => multiplyTransform2D(above, local), TRANSFORM2D_IDENTITY);
}
