/** `coeffs` is `vec4[7][5][6]`, or `vec4[7][5][3][24]` with high quality (`octmap_filter.glsl:57-62`). */
export const OCTMAP_FILTER_COEFFICIENT_LEVELS = 7;

/** `dest_octmap0` to `dest_octmap5`: layers 1 to 6 of a sky (`octmap_filter.glsl:34-39`). */
export const OCTMAP_FILTER_IMAGES = 6;

/** Each image's width in invocations, halved for each mip without arrays (`octmap_filter.glsl:53`). */
export const OCTMAP_FILTER_BASE_RESOLUTION = 320;
