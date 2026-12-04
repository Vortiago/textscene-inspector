/**
 * `StandardMaterial3DData` → the three-flavoured scalar bag both adapters apply: a
 * mapping, not a second decode. `decode.ts` stays renderer-free for the linter's import
 * closure (ADR-0031), while `blending` and `side` are three constants.
 */

import { godotBlendState } from '../../../shaders/pipeline/blendState';
import { textureChannelMask } from '../../../godot/rendering/materials/textureChannel';
import { CULL_SIDES } from '../../../shaders/pipeline/cullSide';
import { GODOT_SCENE_SHADING, type SceneShading } from '../../../godot/rendering/sceneShading';
import type { StandardMaterial3DData, StandardMaterial3DScalars } from './types';

/** The renderer's view of a decoded StandardMaterial3D, in a project of `sceneShading`. */
export function standardMaterial3DScalars(
  data: StandardMaterial3DData,
  { hasSpecularOcclusion }: SceneShading = GODOT_SCENE_SHADING
): StandardMaterial3DScalars {
  return {
    ...godotBlendState(data.blendMode),
    color: data.albedo,
    opacity: data.alpha,
    metalness: data.metallic,
    roughness: data.roughness,
    specular: data.specular,
    emissive: data.emission.emissive,
    emissiveIntensity: data.emission.emissiveIntensity,
    emissionEnergy: data.emission.emissionEnergy,
    emissionOperator: data.emissionOperator,
    textureFilter: data.textureFilter,
    textureRepeat: data.textureRepeat,
    uv1Scale: data.uv1Scale,
    uv1Offset: data.uv1Offset,
    uv2Scale: data.uv2Scale,
    uv2Offset: data.uv2Offset,
    uv2Slots: data.uv2Slots,
    transparent: data.transparent,
    castsShadow: data.castsShadow,
    alphaTest: data.alphaTest,
    alphaHash: data.alphaHash,
    alphaHashScale: data.alphaHashScale,
    alphaAntialiasing: data.alphaAntialiasing,
    depthWrite: data.depthWrite,
    alphaPassDepthWrite: data.alphaPassDepthWrite,
    depthInAlphaPass: data.depthInAlphaPass,
    readsAlbedoAlpha: data.readsAlbedoAlpha,
    opaqueAfterCut: data.opaqueAfterCut,
    depthTest: data.depthTest,
    shadingMode: data.shadingMode,
    diffuseMode: data.diffuseMode,
    specularMode: data.specularMode,
    useVertexColors: data.useVertexColors,
    vertexColorIsSrgb: data.vertexColorIsSrgb,
    disablesSpecularOcclusion: data.disablesSpecularOcclusion || !hasSpecularOcclusion,
    aoLightAffect: data.aoLightAffect,
    aoTextureChannelMask: textureChannelMask(data.aoTextureChannel),
    roughnessTextureChannelMask: textureChannelMask(data.roughnessTextureChannel),
    metallicTextureChannelMask: textureChannelMask(data.metallicTextureChannel),
    side: CULL_SIDES[data.cullMode],
    cullModeExplicit: data.cullModeExplicit,
    normalScale: data.normalScale,
    triplanar: data.triplanar,
    clearcoat: data.clearcoat,
    clearcoatRoughness: data.clearcoatRoughness,
    rim: data.rim,
    rimTint: data.rimTint,
    heightmap: data.heightmap,
    usesPointSize: data.usesPointSize,
    pointSize: data.pointSize,
    billboardMode: data.billboardMode,
    billboardKeepScale: data.billboardKeepScale,
    particlesAnim: data.particlesAnim,
    anisotropy: data.anisotropy,
    transmission: data.transmission,
    refractionThickness: data.refractionThickness,
    grows: data.grows,
    growAmount: data.growAmount,
    readsStencil: data.readsStencil,
  };
}
