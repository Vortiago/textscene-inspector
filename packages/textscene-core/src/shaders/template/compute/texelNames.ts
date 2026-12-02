/** A pass whose fragment at a texel runs the invocation whose own texel it is (ADR-0100). */
export interface TexelTarget {
  readonly kind: 'texel';
  /** The images the target holds, one a lane when they are `r32ui`, else the one image. */
  readonly images: readonly string[];
  readonly format: string;
  readonly layout: 'atlas' | 'layers';
  /** A load or atomic reads the images before the pass, so the host binds a copy apart from the target. */
  readonly readsItself: boolean;
}

/** The texel a texel pass draws, an `ivec3` the emitter gives from the fragment and its layer. */
export const COMPUTE_OWN_TEXEL = 'compute_own_texel';

/** The invocations of the dispatch in each axis, rounded up to whole groups as Godot dispatches them. */
export const COMPUTE_DISPATCH = 'compute_dispatch';

/** The variable a texel pass's `main` leaves the texel's value in. */
export const COMPUTE_TEXEL_VALUE = 'compute_texel_value';

/** The size of every image of a texel pass, and the layers an atlas row holds. */
export const COMPUTE_IMAGE_SIZE = 'compute_image_size';
export const COMPUTE_LAYERS_ACROSS = 'compute_layers_across';

/** The texture that holds target `index`'s images as they stand before the pass. */
export const computeBeforeName = (index: number) => `compute_before_${index}`;
