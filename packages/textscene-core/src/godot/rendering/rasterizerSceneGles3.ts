/** The flags of a directional light pass (`rasterizer_scene_gles3.cpp:3482-3519`), as one value's bits. */
export const RASTERIZER_SCENE_GLES3_DIRECTIONAL_PASS_FLAGS: Readonly<Record<string, number>> = {
  USE_ADDITIVE_LIGHTING: 1,
  LIGHT_USE_PSSM2: 2,
  LIGHT_USE_PSSM4: 4,
  LIGHT_USE_PSSM_BLEND: 8,
};

/** `mode_color_instancing` and `mode_depth_instancing` add it to their variants (`scene.glsl:5-7`). */
export const SCENE_GLES3_INSTANCING_DEFINES = '\n#define USE_INSTANCING\n';
