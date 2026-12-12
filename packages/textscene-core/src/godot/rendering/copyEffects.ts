/** `compute_list_dispatch_threads` rounds each side up to whole groups of `copy.glsl`. */
export const COPY_EFFECTS_GROUP_SIZE = 8;

/** The weights of `copy.glsl`'s plain gaussian: the centre, then each step out (`copy.glsl:119`). */
export const COPY_GAUSSIAN_KERNEL = [0.214607, 0.189879, 0.131514, 0.071303];

/** `COPY_FLAG_SANITIZE_INF_NAN` (`copy.glsl:20`). */
export const COPY_FLAG_SANITIZE_INF_NAN = 1 << 9;
