/** `sizeof(InstanceData)` (`renderer_canvas_render_rd.h:379`). */
export const CANVAS_INSTANCE_DATA_BYTES = 128;

/** `POLY_HEIGHT` (`renderer_canvas_render_rd.cpp:1342`). */
export const CANVAS_OCCLUDER_POLY_HEIGHT = 16384;

/** Float offsets of `InstanceData`'s primitive members (`renderer_canvas_render_rd.h:366-371`). */
export const CANVAS_PRIMITIVE_POINTS = 8;
export const CANVAS_PRIMITIVE_UVS = 14;
export const CANVAS_PRIMITIVE_COLORS = 20;

/** The points of the second triangle of a quad (`renderer_canvas_render_rd.cpp:2721`). */
export const CANVAS_SECOND_TRIANGLE = [0, 2, 3] as const;

/** `attrib_A` to `attrib_E` read floats (`renderer_canvas_render_rd.cpp:2014`). */
export const CANVAS_PRIMITIVE_FLOAT_ATTRIBUTES = 5;

/** Float offsets of `InstanceData`'s rect members (`renderer_canvas_render_rd.h:359-363`). */
export const CANVAS_RECT_MODULATION = 8;
export const CANVAS_RECT_NINEPATCH_MARGINS = 12;
export const CANVAS_RECT_DST_RECT = 16;
export const CANVAS_RECT_SRC_RECT = 20;

/** `INSTANCE_FLAGS_*` of a rect (`canvas_uniforms_inc.glsl:9-10`). */
export const INSTANCE_FLAGS_CLIP_RECT_UV = 1 << 4;
export const INSTANCE_FLAGS_TRANSPOSE_RECT = 1 << 5;

/** `quad_index_buffer` (`renderer_canvas_render_rd.cpp:1945-1956`). */
export const CANVAS_QUAD_INDICES = [0, 1, 2, 0, 2, 3] as const;

/** `attrib_A` to `attrib_F` read floats (`renderer_canvas_render_rd.cpp:1960-2011`). */
export const CANVAS_QUAD_FLOAT_ATTRIBUTES = 6;

/** `INSTANCE_FLAGS_NINEPATCH_*` (`canvas_uniforms_inc.glsl:12-14`). */
export const INSTANCE_FLAGS_NINEPATCH_DRAW_CENTER = 1 << 8;
export const INSTANCE_FLAGS_NINEPATCH_H_MODE_SHIFT = 9;
export const INSTANCE_FLAGS_NINEPATCH_V_MODE_SHIFT = 11;

/** Float offset of `InstanceData::ninepatch_pixel_size`. */
export const CANVAS_RECT_NINEPATCH_PIXEL_SIZE = 6;

/** `canvas_uniforms_inc.glsl:42-46`. */
export const CANVAS_INSTANCING_SINGLE = 1;

/** A trail of 128 rows or more overflows the instancing bits (`renderer_canvas_render_rd.cpp:2817`). */
export const BATCH_FLAGS_INSTANCING_MASK = 0x7f;

/** The instancing bits above the mask (`canvas_uniforms_inc.glsl:42-46`). */
export const BATCH_FLAGS_INSTANCING_HAS_COLORS = 1 << 7;
export const BATCH_FLAGS_INSTANCING_HAS_CUSTOM_DATA = 1 << 8;

/** `canvas_uniforms_inc.glsl:135-143`. */
export const CANVAS_LIGHT_FLAGS_BLEND_SHIFT = 16;
export const CANVAS_LIGHT_FLAGS_HAS_SHADOW = 1 << 20;
export const CANVAS_LIGHT_FLAGS_FILTER_SHIFT = 22;

/** `renderer_canvas_render_rd.h:83-84`. */
export const BATCH_FLAGS_DEFAULT_NORMAL_MAP_USED = 1 << 9;
export const BATCH_FLAGS_DEFAULT_SPECULAR_MAP_USED = 1 << 10;

/** A shininess at or over this leaves the default specular map off (`renderer_canvas_render_rd.cpp:3337`). */
export const CANVAS_SPECULAR_OFF_SHININESS = 0.999;

/** `CANVAS_FLAGS_CONVERT_ATTRIBUTES_TO_LINEAR` (`canvas_uniforms_inc.glsl:114`). */
export const CANVAS_FLAGS_CONVERT_ATTRIBUTES_TO_LINEAR = 1 << 0;

/** The instance name of the `CanvasData` block (`canvas_uniforms_inc.glsl:118`). */
export const CANVAS_DATA_INSTANCE_NAME = 'canvas_data';

/** Bit 0 of `sc_packed_0`, beside `use_msdf` and `use_lcd` (`canvas_uniforms_inc.glsl:94`). */
export const CANVAS_USE_LIGHTING_BIT = 1;

/** The canvas shader's variants, in Godot's order (`renderer_canvas_render_rd.cpp:1750-1755`). */
export const CANVAS_SHADER_VARIANTS = [
  'quad',
  'ninepatch',
  'primitive',
  'primitive_points',
  'attributes',
  'attributes_points',
] as const;

/** `RendererCanvasRender::CANVAS_RECT_*` (`renderer_canvas_render.h:41-49`). */
export const CANVAS_RECT = {
  REGION: 1,
  FLIP_H: 4,
  FLIP_V: 8,
  TRANSPOSE: 16,
  CLIP_UV: 32,
} as const;
