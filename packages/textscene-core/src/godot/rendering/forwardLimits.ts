/** The directional lights the sky shader reads (`sky.cpp:707`, `rasterizer_scene_gles3.cpp:4426`). */
export const SKY_DIRECTIONAL_LIGHTS = 4;

/** `SDFGI::LIGHTPROBE_OCT_SIZE` (`gi.h:554`). */
export const SDFGI_LIGHTPROBE_OCT_SIZE = 6;

/** `SDFGI::SH_SIZE` (`gi.h:560`). */
export const SDFGI_SH_SIZE = 16;

/** `rendering/limits/opengl/max_renderable_lights` default (`rendering_server.cpp:3840`). */
export const MAX_RENDERABLE_LIGHTS = 32;

/** `rendering/limits/opengl/max_lights_per_object` default (`rendering_server.cpp:3841`). */
export const MAX_LIGHTS_PER_OBJECT = 8;

/** `rendering/limits/cluster_builder/max_clustered_elements` (`rendering_server.cpp:3836`). */
export const MAX_CLUSTERED_ELEMENTS_DEFAULT = 512;

/** `SDFGI::CASCADE_SIZE / PROBE_DIVISOR` (`gi.h:554-560`). */
export const SDFGI_OCCLUSION_SIZE = 128 / 16;
