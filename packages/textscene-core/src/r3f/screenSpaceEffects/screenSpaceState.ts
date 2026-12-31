/** Which effects the render under way shows. Written only by the screen-space passes around that render. */
export const screenSpaceState = new Float32Array(4);

/** Each flag is 1 while on. `showsReflection` holds `SHOWS_RESOLVED_REFLECTION` for a resolved reflection. */
export const SCREEN_SPACE_STATE = {
  showsReflection: 0,
  showsOcclusion: 1,
  showsIndirectLight: 2,
  /** Set from the start of the render, where the others are set from its first opaque surface. */
  writesNormals: 3,
} as const;
