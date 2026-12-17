import { warn } from '@textscene/utils/logger';
import type { ResourceKind } from '../../reading';
import { parsePackedVector2Arrays, vector2Elements } from '../../shapes/packedArray';
import type { Vector2 } from '../../../godot/math/vector';

/** The outlines a NavigationPolygon bakes from (navigation_polygon.cpp:121-128), baked or not. */
export const NAVIGATION_POLYGON_OUTLINES: ResourceKind<Vector2[][]> = {
  name: 'NavigationPolygon',
  accepts: (type) => type === 'NavigationPolygon',
  decode: ({ properties }) => {
    const literal = properties.outlines;
    if (!literal) return [];
    try {
      return parsePackedVector2Arrays(literal).map(vector2Elements);
    } catch {
      // The linter reports a malformed literal. A pick must not throw through it.
      warn(`[NavigationPolygon] unreadable outlines: ${literal}`);
      return null;
    }
  },
};
