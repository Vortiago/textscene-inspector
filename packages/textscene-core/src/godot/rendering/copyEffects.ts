/** `compute_list_dispatch_threads` rounds each side up to whole groups of `copy.glsl`. */
export const COPY_EFFECTS_GROUP_SIZE = 8;

/** `COPY_FLAG_SANITIZE_INF_NAN` (`copy.glsl:20`). */
export const COPY_FLAG_SANITIZE_INF_NAN = 1 << 9;
