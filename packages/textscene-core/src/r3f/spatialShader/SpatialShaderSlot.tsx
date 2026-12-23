import { useLayoutEffect, useMemo, useState } from 'react';
import type * as THREE from 'three';
import type { MultiMeshFormat } from '../../godot/scene/multiMesh.js';
import { useThree } from '@react-three/fiber';
import {
  projectDecalFilter,
  projectLightProjectorFilter,
  projectRoughnessLimiter,
  projectSceneShading,
  projectUsesLightmapBicubicFilter,
  projectUsesPhysicalLightUnits,
} from '../../parser/projectSettingsParser';
import { godotTextureFilterState } from '../../resources/textures/godotTextureFilter';
import { memoisedImport } from '../../resources/memoisedImport';
import { useProjectSettings } from '../contexts/ProjectSettingsContext';
import type { MaterialAttach } from '../materials/swappedMaterials';
import { useShaderTextures } from '../shaderTextures/shaderTextures';
import { clearUnboundSamplers } from '../shaderTextures/samplerValues';
import { useShaderRefusalWarning, useShaderTranslator } from '../shaderTranslator/useShaderTranslator';
import { GODOT_DEFAULT_SOURCE, MISSING_TEXTURE_SOURCE, type SurfaceShaderSource } from './surfaceShader';
import { godotSurfaceAttach, mountAttach, type SurfaceMount } from './godotSurfaceAttach';
import { useSpatialSurface } from './sharedSurfaces';
import { useParticleTrailsReport } from './particleTrailsReport';
import {
  useCaptureSubject,
  useInstanceLightmap,
  useInstanceUniformsOrNull,
} from '../visibilityRange/geometryInstance';
import { bindLightmap } from '../lightmap/lightmapProgram';
import { useMaterialOrder } from '../instanceUniforms/materialOrder';
import { useInstanceMaterial } from '../instanceUniforms/useInstanceMaterial';
import { useNodePath } from '../contexts/NodePathContext';
import { holdViewportAnisotropy } from '../viewportAnisotropy';
import { useTiledUploads } from '../tiledUpload/useTiledUploads';
import type { ParameterValue } from '../../shaders/uniforms/transpiledUniform';
import type { OpaqueDrawKey } from '../../godot/rendering/drawSort';
import { drawOrderUserData } from '../../shaders/pipeline/drawOrder';

/** Imported by the first spatial shader only: it holds the shader parser and three's TSL. */
const loadSpatialSurface = memoisedImport(() => import('./spatialSurface'));

const LOAD_FAILURE =
  '[material] The previewer could not load its spatial shader translator, and draws nothing. Reload to try again.';

interface SpatialShaderSlotProps {
  source: SurfaceShaderSource;
  /** The priority and ranks the opaque sort reads. Omitted, the surface keeps three's order. */
  drawOrder?: OpaqueDrawKey;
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
  /** The surface holds blend shapes, which its draw's weights mix in. */
  blendShapes?: boolean;
  /** Parameters the material resource holds beside its properties, such as an imported glTF's textures. */
  materialValues?: Readonly<Record<string, ParameterValue>>;
  /** Parameters the node sets on its own material at draw time, over the material's (`label_3d.cpp:397`). */
  values?: Readonly<Record<string, ParameterValue>>;
}

// A refused shader draws Godot's default material (`render_forward_clustered.cpp:4212-4223`).
export function SpatialShaderSlot(props: SpatialShaderSlotProps) {
  const {
    source,
    drawOrder,
    attach,
    swap,
    isFaded = false,
    multiMesh,
    skinned = false,
    blendShapes = false,
    materialValues,
    values,
  } = props;
  const gl = useThree((state) => state.gl);
  const invalidate = useThree((state) => state.invalidate);
  const scene = useThree((state) => state.scene);
  const { material, authored, isGenerated } = sourceOf(source);
  const translator = useShaderTranslator(loadSpatialSurface, authored, LOAD_FAILURE);
  const module = translator?.module ?? null;
  const { settings, shadows } = useProjectSettings();
  const physical = projectUsesPhysicalLightUnits(settings);
  const shader = useMemo(() => module?.surfaceShaderOf(source, physical) ?? null, [module, source, physical]);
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
  const { directionalQuality: directionalShadows, positionalQuality: positionalShadows } = shadows;
  const quality = useMemo(
    () => ({
      decalsUseMipmaps,
      projectorsUseMipmaps,
      usesLightmapBicubicFilter,
      directionalShadows,
      positionalShadows,
    }),
    [decalsUseMipmaps, projectorsUseMipmaps, usesLightmapBicubicFilter, directionalShadows, positionalShadows]
  );
  const lightmap = useInstanceLightmap();
  const instanceUniforms = useInstanceUniformsOrNull();
  const surfaceOptions = useMemo(
    () => ({
      roughnessLimiter,
      sceneShading,
      quality,
      projectorFilter,
      isFaded,
      multiMesh,
      skinned,
      blendShapes,
    }),
    [roughnessLimiter, sceneShading, quality, projectorFilter, isFaded, multiMesh, skinned, blendShapes]
  );
  const surface = useSpatialSurface({
    gl,
    translator,
    shader,
    resource: physical && shader ? shader : material,
    options: surfaceOptions,
    materialValues,
    // Each draw writes its own instance uniform row (`forwardTemplate.ts`), so instances share a material.
    isShareable: values === undefined && lightmap === null,
  });
  const drawn = surface && 'spatial' in surface ? surface : null;
  const spatial = drawn?.spatial ?? null;
  const refusal = surface && 'refusal' in surface ? surface.refusal : null;
  useShaderRefusalWarning(material, refusal);
  useParticleTrailsReport(spatial?.usesParticleTrails ?? null);

  const samplers = drawn?.samplers ?? null;
  const [textures, textureSlots, slotStates] = useShaderTextures(
    useMemo(() => samplers && shader && { references: shader.textures, samplers }, [samplers, shader])
  );
  const [sampled, setSampled] = useState<readonly THREE.Texture[]>(NO_TEXTURES);
  useLayoutEffect(() => {
    if (!spatial || !shader) return;
    if (!isGenerated) clearUnboundSamplers(spatial.parameters, slotStates.byKey);
    module!.setParameterValues(spatial.parameters, {
      ...shader.parametersWith(textures, slotStates.byKey),
      ...materialValues,
      ...values,
    });
    invalidate();
    const bound = module!.boundSamplerTextures(spatial.parameters);
    setSampled((previous) => (sameTextures(previous, bound) ? previous : bound));
    // Three writes no taps for a nearest magnification, and a viewport sets its own level.
    const releases = bound.map((t) => holdViewportAnisotropy(gl, t));
    return () => releases.forEach((release) => release());
  }, [module, spatial, shader, textures, slotStates, isGenerated, invalidate, gl, materialValues, values]);
  const isUploaded = useTiledUploads(sampled);

  useLayoutEffect(() => {
    if (!spatial) return;
    const materials = module!.drawnMaterialsOf(spatial);
    for (const material of materials) bindLightmap(material, lightmap);
    invalidate();
    return () => materials.forEach((material) => bindLightmap(material, null));
  }, [module, spatial, lightmap, invalidate]);

  useLayoutEffect(() => {
    if (!spatial || !drawOrder) return;
    for (const material of module!.drawnMaterialsOf(spatial)) {
      Object.assign(material.userData, drawOrderUserData(drawOrder));
    }
    invalidate();
  }, [module, spatial, drawOrder, invalidate]);

  const captureSubject = useCaptureSubject();
  const materialOrder = useMaterialOrder();
  useInstanceMaterial(
    module,
    instanceUniforms,
    useNodePath(),
    spatial?.parameters,
    gl,
    invalidate,
    materialOrder
  );

  const surfaceAttach = useMemo(
    () =>
      module &&
      spatial &&
      godotSurfaceAttach({ attach, swap, captureSubject }, module, spatial.pointDraw, scene),
    [module, attach, swap, captureSubject, spatial, scene]
  );
  // A fallback is one build every surface shares, so it sorts by its own key, never the refused one's.
  if (refusal && source !== GODOT_DEFAULT_SOURCE)
    return (
      <SpatialShaderSlot
        {...props}
        source={GODOT_DEFAULT_SOURCE}
        drawOrder={undefined}
        materialValues={undefined}
      />
    );
  if (slotStates.outcome === 'missing' && source !== MISSING_TEXTURE_SOURCE) {
    return (
      <>
        <SpatialShaderSlot
          {...props}
          source={MISSING_TEXTURE_SOURCE}
          drawOrder={undefined}
          materialValues={undefined}
        />
        {textureSlots}
      </>
    );
  }
  // Godot loads a generated shader's textures before its first draw. A large texture uploads in bands first.
  const waits = (isGenerated && slotStates.outcome !== 'settled') || !isUploaded;
  return (
    <>
      {spatial && surfaceAttach && !waits ? (
        <primitive object={spatial.material} attach={surfaceAttach} />
      ) : (
        <HiddenSurface attach={attach} swap={swap} />
      )}
      {textureSlots}
    </>
  );
}

/** A surface that draws nothing: three skips a draw group whose material is invisible. */
export function HiddenSurface({ attach, swap }: SurfaceMount) {
  const hiddenAttach = useMemo(() => mountAttach({ attach, swap }), [attach, swap]);
  return <meshBasicMaterial visible={false} attach={hiddenAttach} />;
}

/** What its surfaces warn once for, the authored shader and whether Godot generates it. */
function sourceOf(source: SurfaceShaderSource) {
  if ('shader' in source) return { material: source.shader, authored: source.shader, isGenerated: false };
  if ('baseMaterial' in source) return { material: source.baseMaterial, authored: null, isGenerated: true };
  return { material: source.defaultMaterial, authored: null, isGenerated: true };
}

const NO_TEXTURES: readonly THREE.Texture[] = [];

const sameTextures = (a: readonly THREE.Texture[], b: readonly THREE.Texture[]) =>
  a.length === b.length && a.every((texture, index) => texture === b[index]);
