/** `ARRAY_FORMAT_VERTEX` (`rendering_server.h:313`): a position per vertex. */
export const ARRAY_FORMAT_VERTEX = 1 << 0;

/** `ARRAY_FORMAT_NORMAL` (`rendering_server.h:314`): an octahedral normal per vertex. */
export const ARRAY_FORMAT_NORMAL = 1 << 1;

/** `ARRAY_FORMAT_TANGENT` (`rendering_server.h:315`): an octahedral tangent per vertex. */
export const ARRAY_FORMAT_TANGENT = 1 << 2;

/** `ARRAY_FORMAT_COLOR` (`rendering_server.h:316`): an RGBA8 vertex colour per vertex. */
export const ARRAY_FORMAT_COLOR = 1 << 3;

/** `ARRAY_FORMAT_TEX_UV` (`rendering_server.h:317`): a UV per vertex. */
export const ARRAY_FORMAT_TEX_UV = 1 << 4;

/** `ARRAY_FORMAT_TEX_UV2` (`rendering_server.h:318`): a second UV per vertex. */
export const ARRAY_FORMAT_TEX_UV2 = 1 << 5;

/** `ARRAY_FORMAT_BONES` (`rendering_server.h:323`): RGBA16UI bone indices in `skin_data`. */
export const ARRAY_FORMAT_BONES = 1 << 10;

/** `ARRAY_FORMAT_WEIGHTS` (`rendering_server.h:324`): RGBA16UNORM weights beside the indices. */
export const ARRAY_FORMAT_WEIGHTS = 1 << 11;

/** Positions are 2×float32, not 3 (`rendering_server.h:339`). */
export const ARRAY_FLAG_USE_2D_VERTICES = 1 << 25;

/** Eight indices and eight weights per vertex, not four (`rendering_server.h:341`). */
export const ARRAY_FLAG_USE_8_BONE_WEIGHTS = 1 << 27;

/** Attributes are quantised (`rendering_server.h:345`). */
export const ARRAY_FLAG_COMPRESS_ATTRIBUTES = 1 << 29;
