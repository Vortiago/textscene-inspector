import { sameTransform3D, type Transform3D } from '../../../godot/math/transform3d.js';
import { keptPerLivePath } from '../../../r3f/keptPerLivePath.js';
import { sameElements } from '../../../utils/sameElements.js';
import type { PosedSkeleton } from './skeletonBindings.js';
import type { BoneSeat } from './useSeatedGroup.js';

/** A bone seat with what it was made of, beside the properties of its node. */
export interface PlacedSeat extends BoneSeat {
  posed: PosedSkeleton;
  space: readonly Transform3D[];
}

/** @canonical Keep the bone seat a node had at a live path while its skeleton and its space hold */
export const keepSeat = keptPerLivePath<PlacedSeat>(
  (kept, seat) =>
    kept.posePath === seat.posePath &&
    kept.posed === seat.posed &&
    sameElements(kept.space, seat.space, sameTransform3D)
);
