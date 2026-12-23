/**
 * RenderingServer-wide limits and enums, as the engine declares them. They live here because
 * classes with no shared ancestor that owns the property read them, so a per-slice copy would
 * diverge. Each constant carries the numbers, not the grounding: cite the setter's `file:line`.
 */

import { enumNamesByValue } from '../classdb/enumNames.js';

/**
 * `RenderingServer::MATERIAL_RENDER_PRIORITY_MIN` / `_MAX` (`servers/rendering/rendering_server.h:258-259`),
 * enforced: each setter opens with `ERR_FAIL_COND(p_priority < MIN || p_priority > MAX)` and refuses, not clamps.
 * Grounds `SpriteBase3D.render_priority` (`sprite_3d.cpp:383`), `Label3D.render_priority` (`label_3d.cpp:766`),
 * `Label3D.outline_render_priority` (`label_3d.cpp:778`) and `Material.render_priority` (`material.cpp:65`, `material.h:74-75` aliases the RS pair).
 */
export const MATERIAL_RENDER_PRIORITY_MIN = -128;
/** See {@link MATERIAL_RENDER_PRIORITY_MIN}. */
export const MATERIAL_RENDER_PRIORITY_MAX = 127;

/**
 * `RenderingServer::CANVAS_ITEM_Z_MIN` / `_MAX` (`servers/rendering/rendering_server.h:103-104`), a 2D draw order's depth
 * window. Godot concatenates them into the hint (`itos(RS::CANVAS_ITEM_Z_MIN) + "," + itos(RS::CANVAS_ITEM_Z_MAX)`), so
 * the numbers appear in unrelated `.cpp` files. Both hint ends are closed, with no `,or_greater` or `,or_less`: a value
 * outside warns where the setter assigns, and errors only where a setter clamps.
 */
export const CANVAS_ITEM_Z_MIN = -4096;
/** See {@link CANVAS_ITEM_Z_MIN}. */
export const CANVAS_ITEM_Z_MAX = 4096;

/**
 * `rendering/environment/defaults/default_clear_color`'s default, sRGB. Every opaque viewport clears
 * to it before it draws (`servers/rendering/renderer_viewport.cpp:371,751`).
 */
export const DEFAULT_CLEAR_COLOR: Readonly<{ r: number; g: number; b: number; a: number }> = {
  r: 0.3,
  g: 0.3,
  b: 0.3,
  a: 1,
};

/**
 * `RenderingServer::CANVAS_LAYER_MIN` / `_MAX` (`servers/rendering/rendering_server.h:105-106`), int32's own limits,
 * declared beside the Z pair and spelled into their hints the same way (`light_2d.cpp:311-312`, `canvas_layer.cpp:340`).
 */
export const CANVAS_LAYER_MIN = -2147483648;
/** See {@link CANVAS_LAYER_MIN}. */
export const CANVAS_LAYER_MAX = 2147483647;

/**
 * `CanvasLayer.layer`'s default (`canvas_layer.h:44`), so a default light (window 0..0) never
 * lights a default HUD.
 */
export const DEFAULT_CANVAS_LAYER = 1;

/**
 * `RenderingServer::MAX_2D_DIRECTIONAL_LIGHTS` (`servers/rendering/rendering_server.h:109`): the
 * count at which `renderer_viewport.cpp:511` stops listing the lights of one canvas.
 */
export const MAX_2D_DIRECTIONAL_LIGHTS = 8;

/**
 * `RendererCanvasRenderRD::MAX_LIGHTS_PER_RENDER` (`renderer_rd/renderer_canvas_render_rd.h:108`): the
 * lights one render takes, the directional ones first (`renderer_canvas_render_rd.cpp:525`), then the
 * positional ones in the rest (`:592`). A light past it draws nothing.
 */
export const MAX_LIGHTS_PER_RENDER = 256;

/** `sizeof(LightUniform)` (`drivers/gles3/rasterizer_canvas_gles3.h:139-154`): one light of `light_array`. */
export const LIGHT_UNIFORM_BYTES = 128;

/**
 * `max_lights_per_render` of GLES3 (`rasterizer_canvas_gles3.cpp:2776-2780`): the rest draw nothing.
 * @perFrame
 */
export function canvasLightsPerRender(maxBlockBytes: number): number {
  return maxBlockBytes < FULL_LIGHT_BLOCK_BYTES ? 64 : MAX_LIGHTS_PER_RENDER;
}

/** A uniform block of this size holds Godot's 256 lights of `LIGHT_UNIFORM_BYTES`. */
const FULL_LIGHT_BLOCK_BYTES = 65_536;

/**
 * `RendererCanvasRenderRD::MAX_LIGHTS_PER_ITEM` (`renderer_rd/renderer_canvas_render_rd.h:107`).
 * The per-item loop (`renderer_canvas_render_rd.cpp:2380`) stops one short of it, so an item takes
 * at most 15 positional lights.
 */
export const MAX_LIGHTS_PER_ITEM = 16;

/** The positional lights an item takes, `renderer_canvas_render_rd.cpp:2380`. */
export const MAX_POSITIONAL_LIGHTS_PER_ITEM = MAX_LIGHTS_PER_ITEM - 1;

/**
 * `RS::ShadowCastingSetting` (`servers/rendering/rendering_server.h:1494-1499`, 4.7.2
 * `rendering_server_enums.h:794-799`), the integers a `.tscn` stores for `GeometryInstance3D.cast_shadow`
 * and a MeshLibrary item's `mesh_cast_shadow`.
 */
export const ShadowCastingSetting = {
  OFF: 0,
  ON: 1,
  DOUBLE_SIDED: 2,
  SHADOWS_ONLY: 3,
} as const;

/** Each `ShadowCastingSetting` name by its integer, as a validator or an inspector names it. */
export const SHADOW_CASTING_SETTING_NAMES = enumNamesByValue(ShadowCastingSetting);

/** The default margin of `canvas_item_set_canvas_group_mode` (`rendering_server.h:1636`). */
export const CANVAS_ITEM_GROUP_MODE_DEFAULT_CLEAR_MARGIN = 5;

/** `rendering/limits/time/time_rollover_secs` (`rendering_server.cpp:3700`). */
export const DEFAULT_TIME_ROLLOVER_SECONDS = 3600;

/** `LINEAR_MIPMAPS`, the default decal and light projector filter (`rendering_server.cpp:3804-3805`). */
export const DEFAULT_DECAL_LIGHT_PROJECTOR_FILTER = 3;

/** The default `rendering/textures/default_filters/texture_mipmap_bias` (`rendering_server.cpp:3803`). */
export const DEFAULT_TEXTURE_MIPMAP_BIAS = 0;

// rendering_server.h:110, mesh_storage.cpp:263
/** The surfaces one mesh stores: the storage refuses each surface past it, which then never draws. */
export const MAX_MESH_SURFACES = 256;
