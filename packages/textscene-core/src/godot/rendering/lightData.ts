/** `DecalData` in std430 words (`light_data_inc.glsl`). */
export const DECAL_DATA_WORDS = 60;

/** 4.7.2's `LightData` in std430 words (4.7.2 `light_data_inc.glsl:5-34`). */
export const LIGHT_DATA_WORDS = 56;

/** Each member's first word in a row of 4.7.2's `LightData` (4.7.2 `light_data_inc.glsl:5-34`). */
export const LIGHT_DATA_ROW = {
  position: 0,
  invRadius: 3,
  direction: 4,
  size: 7,
  color: 8,
  attenuation: 11,
  areaWidth: 12,
  coneAttenuation: 15,
  areaHeight: 16,
  coneAngle: 19,
  specularAmount: 20,
  shadowOpacity: 21,
  atlasRect: 24,
  shadowMatrix: 28,
  shadowBias: 44,
  shadowNormalBias: 45,
  transmittanceBias: 46,
  softShadowSize: 47,
  softShadowScale: 48,
  mask: 49,
  volumetricFogEnergy: 50,
  bakeMode: 51,
  projectorRect: 52,
} as const;

/** GLES3's `LightData` in std140 words (`rasterizer_scene_gles3.h:183-200`). */
export const GLES3_LIGHT_DATA_WORDS = 20;

/** Each member's first word in a row of GLES3's `LightData` (`rasterizer_scene_gles3.h:183-200`). */
export const GLES3_LIGHT_DATA_ROW = {
  position: 0,
  invRadius: 3,
  direction: 4,
  size: 7,
  color: 8,
  attenuation: 11,
  coneAttenuation: 12,
  coneAngle: 13,
  specularAmount: 14,
  bakeMode: 19,
} as const;

/** `ReflectionData` in std430 words (`light_data_inc.glsl:37-55`). */
export const REFLECTION_DATA_WORDS = 36;
