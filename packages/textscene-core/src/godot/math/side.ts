/** `Side` (math_defs.h:115): the four edges of a rectangle, in the order a margin array keeps them. */
export const Side = { LEFT: 0, TOP: 1, RIGHT: 2, BOTTOM: 3 } as const;

/** The suffix of a Control's `anchor_` and `offset_` properties, indexed by `Side`. */
export const SIDE_NAMES = ['left', 'top', 'right', 'bottom'] as const;
