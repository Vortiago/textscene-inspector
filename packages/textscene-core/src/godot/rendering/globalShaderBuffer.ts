/** `rendering/limits/global_shader_variables/buffer_size`'s default slots (`rendering_server.cpp:3818`). */
export const DEFAULT_GLOBAL_SHADER_BUFFER_SIZE = 65536;

/** The smallest buffer a RenderingDevice renderer makes (`material_storage.cpp:1318`). */
export const MIN_RD_GLOBAL_SHADER_BUFFER_SIZE = 4096;

/** The smallest buffer gl_compatibility makes (`drivers/gles3/storage/material_storage.cpp:1150`). */
export const MIN_GLES3_GLOBAL_SHADER_BUFFER_SIZE = 16;

/** `ShaderLanguage::MAX_INSTANCE_UNIFORM_INDICES` (`shader_language.h:348`): the slots of one instance. */
export const MAX_INSTANCE_UNIFORM_INDICES = 16;

/** `BUFFER_DIRTY_REGION_SIZE` (`material_storage.h:153`): the slots one dirty region covers. */
export const BUFFER_DIRTY_REGION_SIZE = 1024;
