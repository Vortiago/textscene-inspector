import { useEffect, useLayoutEffect, useMemo, type ReactNode } from 'react';
import type { MultiMeshFormat } from '../../godot/scene/multiMesh.js';
import { useThree } from '@react-three/fiber';
import {
  projectDecalFilter,
  projectLightProjectorFilter,
  projectRoughnessLimiter,
  projectSceneShading,
  projectUsesLightmapBicubicFilter,
} from '../../parser/projectSettingsParser';
import { godotTextureFilterState } from '../../resources/textures/godotTextureFilter';
import { memoisedImport } from '../../resources/memoisedImport';
import { useProjectSettings } from '../contexts/ProjectSettingsContext';
import type { MaterialAttach } from '../materials/swappedMaterials';
import { generatedFallbackOf } from '../../shaders/fault/shaderRefusal';
import { useShaderTextures } from '../shaderTextures/shaderTextures';
import { useShaderRefusalWarning, useShaderTranslator } from '../shaderTranslator/useShaderTranslator';
import type { SurfaceShaderSource } from './surfaceShader';
import { godotSurfaceAttach } from './godotSurfaceAttach';
import {
  useCaptureSubject,
  useInstanceLightmap,
  useInstanceUniformsOrNull,
} from '../visibilityRange/geometryInstance';
import { bindCaptureSubject } from '../lightmap/drawnGi';
import { bindLightmap } from '../lightmap/lightmapProgram';
import { useMaterialOrder } from '../instanceUniforms/materialOrder';
import { holdViewportAnisotropy } from '../viewportAnisotropy';
import type { ParameterValue } from '../../shaders/uniforms/transpiledUniform';

/** Imported by the first spatial shader only: it holds the shader parser and three's TSL. */
const loadSpatialSurface = memoisedImport(() => import('./spatialSurface'));

const loadFailureOf = (fallback: string) =>
  `[material] The previewer could not load its spatial shader translator, and draws ${fallback}. Reload to try again.`;

interface SpatialShaderSlotProps {
  source: SurfaceShaderSource;
  /** R3F attach key: `material-N` for a mesh of several surfaces, which names the draw group. */
  attach?: string;
  /** A fade's swap of the surface at `attach`, which places the material in its stead. */
  swap?: MaterialAttach;
  /** The variant a faded instance draws in the alpha pass. */
  isFaded?: boolean;
  /** The rows of the MultiMesh the surface draws the instances of, none for a plain instance. */
  multiMesh?: MultiMeshFormat;
  /** The surface is a `THREE.SkinnedMesh`'s, whose skeleton moves its vertices. */
  skinned?: boolean;
  /** What the surface draws while the translator loads, and for a shader it refuses. */
  fallback: ReactNode;
  /** What the surface draws for a sampled texture that never draws: the missing-texture placeholder. */
  placeholder?: ReactNode;
  /** Parameters the node sets on its own material at draw time, over the material's (`label_3d.cpp:397`). */
  values?: Readonly<Record<string, ParameterValue>>;
}

export function SpatialShaderSlot({
  source,
  attach,
  swap,
  isFaded = false,
  multiMesh,
  skinned = false,
  fallback,
  placeholder,
  values,
}: SpatialShaderSlotProps) {
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  const scene = useThree((state) => state.scene);
  const { material, fileCode, isGenerated, fallbackName } = sourceOf(source);
  const translator = useShaderTranslator(loadSpatialSurface, fileCode, loadFailureOf(fallbackName));
  const module = translator?.module ?? null;
  const shader = useMemo(() => module?.surfaceShaderOf(source) ?? null, [module, source]);
  const { settings } = useProjectSettings();
  // Keyed on the values, not `settings`: an edit to another setting must not transpile the shader again.
  const { isEnabled, amount, limit } = projectRoughnessLimiter(settings);
  const roughnessLimiter = useMemo(() => ({ isEnabled, amount, limit }), [isEnabled, amount, limit]);
  const { isVertexShadingForced, hasSpecularOcclusion } = projectSceneShading(settings);
  const sceneShading = useMemo(
    () => ({ isVertexShadingForced, hasSpecularOcclusion }),
    [isVertexShadingForced, hasSpecularOcclusion]
  );
  const decalsUseMipmaps = godotTextureFilterState(projectDecalFilter(settings)).generateMipmaps;
  const projectorFilter = godotTextureFilterState(projectLightProjectorFilter(settings));
  const projectorsUseMipmaps = projectorFilter.generateMipmaps;
  const usesLightmapBicubicFilter = projectUsesLightmapBicubicFilter(settings);
  const quality = useMemo(
    () => ({ decalsUseMipmaps, projectorsUseMipmaps, usesLightmapBicubicFilter }),
    [decalsUseMipmaps, projectorsUseMipmaps, usesLightmapBicubicFilter]
  );
  const surface = useMemo(
    () =>
      translator &&
      shader &&
      translator.module.spatialSurfaceOf(gl, shader, {
        ...translator.options,
        sampling: translator.sampling,
        roughnessLimiter,
        sceneShading,
        globals: translator.globals,
        quality,
        projectorFilter,
        isFaded,
        multiMesh,
        skinned,
      }),
    [
      translator,
      gl,
      shader,
      roughnessLimiter,
      sceneShading,
      quality,
      projectorFilter,
      isFaded,
      multiMesh,
      skinned,
    ]
  );
  const drawn = surface && 'spatial' in surface ? surface : null;
  const spatial = drawn?.spatial ?? null;
  useEffect(() => (spatial ? () => module!.disposeSpatial(spatial) : undefined), [module, spatial]);
  useShaderRefusalWarning(material, surface && 'refusal' in surface ? surface.refusal : null);

  const samplers = drawn?.samplers ?? null;
  const [textures, textureSlots, slotStates] = useShaderTextures(
    useMemo(() => samplers && shader && { references: shader.textures, samplers }, [samplers, shader])
  );
  useLayoutEffect(() => {
    if (!spatial || !shader) return;
    module!.setParameterValues(spatial.parameters, {
      ...shader.parametersWith(textures, slotStates.byKey),
      ...values,
    });
    invalidate();
    // Three writes no taps for a nearest magnification, and a viewport sets its own level.
    const releases = module!
      .boundSamplerTextures(spatial.parameters)
      .map((t) => holdViewportAnisotropy(gl, t));
    return () => releases.forEach((release) => release());
  }, [module, spatial, shader, textures, slotStates, invalidate, gl, values]);

  const lightmap = useInstanceLightmap();
  useLayoutEffect(() => {
    if (!spatial) return;
    const materials = module!.drawnMaterialsOf(spatial);
    for (const material of materials) bindLightmap(material, lightmap);
    invalidate();
    return () => materials.forEach((material) => bindLightmap(material, null));
  }, [module, spatial, lightmap, invalidate]);

  const captureSubject = useCaptureSubject();
  useLayoutEffect(() => {
    if (!spatial) return;
    const materials = module!.drawnMaterialsOf(spatial);
    for (const material of materials) bindCaptureSubject(material, captureSubject);
    return () => materials.forEach((material) => bindCaptureSubject(material, null));
  }, [module, spatial, captureSubject]);

  const instanceUniforms = useInstanceUniformsOrNull();
  const materialOrder = useMaterialOrder();
  useLayoutEffect(() => {
    if (!spatial || !instanceUniforms) return;
    const declarations = [...spatial.parameters.values()].map((parameter) => parameter.declaration);
    const remove = module!
      .nodeInstanceUniformsOf(instanceUniforms, gl.getContext() as WebGL2RenderingContext)
      .addMaterial(declarations, materialOrder);
    invalidate();
    return remove;
  }, [module, spatial, instanceUniforms, materialOrder, gl, invalidate]);

  const surfaceAttach = useMemo(
    () => module && spatial && godotSurfaceAttach({ attach, swap }, module, spatial.pointDraw, scene),
    [module, attach, swap, spatial, scene]
  );
  if (!spatial || !surfaceAttach) return <>{fallback}</>;
  // A texture that never draws takes the placeholder, the mark the classic material gives it.
  const held = slotStates.outcome === 'missing' && placeholder ? placeholder : null;
  // A generated shader waits for its textures, so the classic material that already draws them stays.
  const waiting = isGenerated && slotStates.outcome !== 'settled' ? fallback : null;
  if (held ?? waiting) {
    return (
      <>
        {held ?? waiting}
        {textureSlots}
      </>
    );
  }
  return (
    <>
      <primitive object={spatial.material} attach={surfaceAttach} />
      {textureSlots}
    </>
  );
}

/** What its surfaces warn once for, the text decoders read, whether Godot writes it, and its fallback. */
function sourceOf(source: SurfaceShaderSource) {
  if ('shader' in source) {
    const fallbackName = "Godot's default 3D surface";
    return { material: source.shader, fileCode: source.shader.code, isGenerated: false, fallbackName };
  }
  if ('baseMaterial' in source) {
    const fallbackName = generatedFallbackOf(source.baseMaterial.materialClass);
    return { material: source.baseMaterial, fileCode: null, isGenerated: true, fallbackName };
  }
  return {
    material: source.defaultMaterial,
    fileCode: null,
    isGenerated: true,
    fallbackName: 'the classic material',
  };
}
