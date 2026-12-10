/** A pass whose fragment at a texel runs the invocation whose own texel it is (ADR-0103). */
export interface TexelTarget {
  readonly kind: 'texel';
  /** The `r32ui` images the target holds as the lanes of one texel. */
  readonly images: readonly string[];
}

/** The texel a texel pass draws, an `ivec3` the emitter gives from the fragment's atlas tile. */
export const COMPUTE_OWN_TEXEL = 'compute_own_texel';

/** The invocations of the dispatch in each axis, rounded up to whole groups as Godot dispatches them. */
export const COMPUTE_DISPATCH = 'compute_dispatch';

/** The variable a texel pass's `main` leaves the texel's value in. */
export const COMPUTE_TEXEL_VALUE = 'compute_texel_value';

/** The size of every image of a texel pass. */
export const COMPUTE_IMAGE_SIZE = 'compute_image_size';

/** The layers an atlas row holds. */
export const COMPUTE_LAYERS_ACROSS = 'compute_layers_across';

/** The texture that holds the target's images as they stand before the pass, which the host binds apart. */
export const COMPUTE_BEFORE = 'compute_before';

/** The texture of a texel pass's images as lanes, which a later pass of the same images reads. */
export const COMPUTE_LANE_IMAGES = 'compute_lane_images';
