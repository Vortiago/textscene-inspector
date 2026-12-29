import type { Transform2DColumns } from '../../../../godot/math/transform2d';
import { placementOfItems, type PlacedItem } from '../../../canvasItemPass/placedItemsBetween';

/** The transform `items` put back together, outermost first. */
export function composedPlacement(items: readonly PlacedItem[] | null): Transform2DColumns {
  if (!items) throw new Error('expected a skipped chain, got none');
  return placementOfItems(items);
}

/** A skipped chain of one unsorted item at `local`. */
export function skippedPast(local: Transform2DColumns): readonly PlacedItem[] {
  return [{ local, ySortEnabled: false }];
}
