export type { NodeOutput } from './nodesHandler.js';
export { installGodotShading, type GodotShading, type GodotShadingOptions } from './godotShading.js';
export type { RendererShaderOptions } from './rendererShaderOptions.js';
export { GODOT_VERSION } from './language/instructionTable.generated.js';
export { ShadingLanguageError } from './language/shadingLanguageError.js';
export { glVaryingSlots } from './glVaryingSlots.js';
export { TranslatorFault, type ShaderSource } from './fault/translatorFault.js';
export {
  transpileShadingLanguage,
  type TranspiledShader,
  type TranspileOptions,
} from './language/transpile.js';
export type { TranspiledUniform } from './uniforms/transpiledUniform.js';
export type { UniformHint, UniformNode, UniformScope } from './language/shaderTree.js';
export type { ShaderOptions } from './language/parseShader.js';
export type { ShaderInclude } from './preprocessor/preprocessor.js';
export type { RenderingMethod } from './preprocessor/renderingMethod.js';
export type { ShaderDecoders } from './preprocessor/decoders.js';
export type { TranspiledFunction } from './language/emitter.js';
export {
  bindRadiance,
  disposeSky,
  transpileSky,
  type SkyDraw,
  type SkyOptions,
  type TranspiledSky,
} from './sky/transpileSky.js';
export { SkyResolutionPasses } from './sky/skyResolutionPasses.js';
export {
  disposeParticles,
  transpileParticles,
  type ParticleLayout,
  type ParticlesOptions,
  type TranspiledParticles,
} from './particles/transpileParticles.js';
export { ParticleProcess, type ParticleFrame, type ParticlePush } from './particles/particleProcess.js';
export {
  bakeSkyRadiance,
  type BakedSkyRadiance,
  type RadianceLayers,
  type SkyRadianceOptions,
} from './sky/radiance/bakeSkyRadiance.js';
export {
  skyMaterialShader,
  type SkyMaterialProperties,
  type SkyMaterialShader,
} from './sky/materials/skyMaterialShader.js';
export {
  SKY_BINDINGS,
  writeSkyBindings,
  type SkyFog,
  type SkyLight,
  type SkyScene,
  type SkyVolumetricFog,
} from './sky/skyBindings.js';
export {
  disposeSpatial,
  transpileSpatial,
  type SpatialOptions,
  type TranspiledSpatial,
} from './spatial/transpileSpatial.js';
export { followWithAddedPasses } from './spatial/compatibility/addedPassDraw.js';
export { baseMaterialSurface, type BaseMaterialSurface } from './material/baseMaterialShader.js';
export type { MaterialClass } from './material/materialProperties.js';
export {
  PostProcess,
  type ColorCorrection,
  type PostProcessAutoExposure,
  type PostProcessDof,
  type PostProcessGlow,
  type PostProcessSettings,
} from './effects/postProcess.js';
export { environmentToneMap, type EnvironmentToneMap } from './effects/toneMapParams.js';
export {
  CANVAS_VARIANTS,
  specialiseCanvasDraw,
  transpileCanvasItem,
  type CanvasDraw,
  type CanvasItemOptions,
  type CanvasSpecialisation,
  type CanvasVariant,
  type TranspiledCanvasItem,
} from './canvas/transpileCanvas.js';
export {
  CANVAS_BINDINGS,
  writeCanvasBindings,
  type CanvasFrame,
  type TargetViewport,
} from './canvas/canvasBindings.js';
export type { CanvasItemDraw } from './canvas/canvasInstance.js';
export {
  bindCanvasLightsEachDraw,
  CanvasLightsBlock,
  directionalLightRow,
  itemLightBitsIn,
  lightShadowRow,
  pointLightRow,
  writeDrawLights,
  type CanvasLightRow,
  type CanvasLightsFrame,
  type DirectionalLightPlacement,
  type ItemLightBits,
  type Light2DValues,
  type LightShadowRow,
  type ShadowAtlasRead,
  type LightsFrameOf,
  type PointLightPlacement,
} from './canvas/canvasLights.js';
export { occluderGeometry } from './canvas/canvasOcclusion.js';
export { bindSdfTexture, CanvasSdf } from './canvas/canvasSdf.js';
export { sdfShape, type SdfOccluder, type SdfShape } from './canvas/sdfShape.js';
export {
  CanvasShadowAtlas,
  type DirectionalShadowLight,
  type LightShadow,
  type PositionalShadowLight,
  type ShadowOccluder,
} from './canvas/canvasShadowAtlas.js';
export {
  NINE_PATCH_AXIS_MODES,
  ninePatchInstanceData,
  quadBatchGeometry,
  rectInstanceData,
  textureRectRegion,
  type CanvasNinePatchCommand,
  type CanvasRectCommand,
  type NinePatchAxisMode,
} from './canvas/canvasRect.js';
export {
  primitiveBatchGeometry,
  primitiveBatchObject,
  primitiveCommand,
  primitiveDraw,
  primitiveInstanceData,
  type CanvasPrimitive,
  type CanvasPrimitiveCommand,
} from './canvas/canvasPrimitive.js';
export {
  attributesGeometry,
  attributesObject,
  attributesVariant,
  meshConstants,
  polygonCommand,
  polygonConstants,
  primitiveObject,
  triangleArrayCommand,
  type AttributesConstants,
  type CanvasMeshPlacement,
  type CanvasVertexArrays,
} from './canvas/canvasAttributes.js';
export {
  CanvasTextureBinding,
  GODOT_CANVAS_TEXTURE_STATE,
  type CanvasTextureFilter,
  type CanvasTextureRepeat,
  type CanvasTextureState,
  type TexelSize,
} from './canvas/canvasTexture.js';
export type { PointDraw } from './spatial/spatialPipeline.js';
export { hasDirectionalSoftShadowAngle, type DirectionalLight } from './spatial/directionalLights.js';
export { pairedLightsOf, type PositionalLight } from './spatial/positionalLights.js';
export type { HeldLights, PairedLights, SpecialisedRender } from './spatial/packedSpecialisation.js';
export { GODOT_SHADER_QUALITY, type ShaderQuality } from './spatial/packedSpecialisation.js';
export {
  SHADOW_QUALITIES,
  ShadowQualityLevel,
  type ShadowQuality,
} from '../godot/rendering/lights/softShadowKernel.js';
export type { SceneSky } from './spatial/sceneSky.js';
export { withGodotAttributes, withSurfaceStarts, type GodotPrimitive } from './spatial/meshAttributes.js';
export { InstanceUniforms } from './uniforms/instanceUniforms.js';
export { defaultGlobalShaderUniforms, type GlobalShaderUniforms } from './uniforms/globalShaderUniforms.js';
export type { GlobalParameters, GlobalParameterValue } from './uniforms/globalParameters.js';
export { setInstanceUniforms } from './uniforms/instanceSlots.js';
export { emulatedPointGeometry } from './template/emulatedPoints.js';
export { renderInGodotRows } from './pipeline/godotRows.js';
export { createDepthPrepass, type DepthPrepass, type DepthPrepassOptions } from './pipeline/depthPrepass.js';
export {
  createBackBuffers,
  type BackBufferOptions,
  type BackBufferPass,
  type BackBuffers,
} from './spatial/backBuffers.js';
export {
  beforeEachDraw,
  SCENE_BINDINGS,
  specialiseSpatial,
  writeSpatialBindings,
  type BackBufferTextures,
  type PairedObject,
  type SpatialDraw,
  type SpatialScene,
} from './spatial/spatialBindings.js';
export { sceneOfDraw, type DrawnScene } from './spatial/drawnScene.js';
export type { LiveTexture } from './uniforms/backBuffer.js';
export type { EnvironmentFog } from './pipeline/environmentFog.js';
export { ShaderClock } from './time/shaderClock.js';
export { castGodotShadows } from './shadows/godotCasters.js';
export { fitGodotShadows } from './shadows/fitGodotShadows.js';
export { ViewportShadowAtlas } from './shadows/positional/viewportShadowAtlas.js';
export { directionalShadowOf } from './shadows/directional/directionalShadowRow.js';
export { positionalShadowOf } from './shadows/positional/positionalShadowRow.js';
export {
  directionalShadowAtlasColour,
  directionalShadowAtlasDepth,
  sizeDirectionalShadowAtlas,
} from './shadows/directional/shadowAtlas.js';
export { setStoredDepthRead } from './shadows/directional/pageStoredDepthRead.js';
export {
  positionalShadowAtlasColour,
  positionalShadowAtlasDepth,
} from './shadows/positional/shadowAtlasTarget.js';
export { declarePositionalShadow, declareSunShadow } from './shadows/declareGodotShadows.js';
export type { DirectionalShadowProperties } from './shadows/directional/godotShadowDeclaration.js';
export type { PositionalShadowProperties } from './shadows/positional/godotShadowDeclaration.js';
export {
  VolumetricFogProcess,
  type FogVolume,
  type VolumetricFogEnvironment,
  type VolumetricFogFrame,
} from './fog/volumetric/volumetricFogProcess.js';
export { transpileFog, type FogOptions, type TranspiledFog } from './fog/transpileFog.js';
export { FOG_MATERIAL_SHADER } from './fog/fogShaders.js';
export { CLEAR_COLOR_SKY_SHADER } from './sky/materials/clearColorSky.js';
export {
  compileCompute,
  compileComputeStage,
  ComputeDispatchError,
  ComputeRunner,
  ComputeSession,
  DEFAULT_STEP_LIMIT,
  dispatchCompute,
  startComputeWorker,
  StepLimitError,
  Webgl2Compute,
  type ComputeAccess,
  type ComputeBinding,
  type ComputeCompilation,
  type ComputeDiagnostic,
  type ComputeDispatch,
  type ComputeGpu,
  type ComputeImage,
  type ComputeOutcome,
  type ComputePath,
  type ComputeProgram,
  type ComputeRefusalKind,
  type ComputeResource,
  type ComputeResourceKind,
  type ComputeResult,
  type ComputeRevision,
  type ComputeRunnerOptions,
  type ComputeRunOptions,
  type ComputeSource,
  type ComputeStageSource,
  type ComputeTraceEntry,
  type ComputeTraceTarget,
  type ComputeWorker,
  type CreateComputeWorker,
  type SamplerSettings,
  type SpecializationConstant,
  type SpecializationValue,
} from './compute/index.js';
