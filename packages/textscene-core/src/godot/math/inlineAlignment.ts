/** The `INLINE_ALIGNMENT_*_TO` image points of `InlineAlignment`, baseline left out (`math_defs.h:94-98`). */
export const INLINE_ALIGNMENT_IMAGE_TO = { top: 0b0000, center: 0b0001, bottom: 0b0010 } as const;

/** The `INLINE_ALIGNMENT_TO_*` text points of `InlineAlignment` (`math_defs.h:101-105`). */
export const INLINE_ALIGNMENT_TO_TEXT = {
  top: 0b0000,
  center: 0b0100,
  baseline: 0b1000,
  bottom: 0b1100,
} as const;

/** `INLINE_ALIGNMENT_IMAGE_MASK` (`math_defs.h:98`). */
export const INLINE_ALIGNMENT_IMAGE_MASK = 0b0011;

/** `INLINE_ALIGNMENT_TEXT_MASK` (`math_defs.h:105`). */
export const INLINE_ALIGNMENT_TEXT_MASK = 0b1100;
