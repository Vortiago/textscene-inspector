import { useLayoutEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import { memoisedImport } from '../../resources/memoisedImport';
import { moduleOf, useLazyModuleState } from '../../resources/useLazyModule';
import { useViewWork } from '../../resources/ResourceLoaderContext';
import { useNodesHandler } from '../canvasRenderer/canvasNodesHandler';
import type { GlowParams } from '../../resources/environment/godotGlow';
import type { EnvironmentAdjustments, EnvironmentSettings } from '../../resources/environment/types';
import type { AutoExposure } from '../../resources/cameraattributes/types';
import { projectDofBokeh, projectGlowUsesBicubicUpscale } from '../../parser/projectSettingsParser';
import type { DofBlur } from '../../godot/rendering/environment/depthOfField';
import { useProjectSettings } from '../contexts/ProjectSettingsContext';
import { useTextureView } from '../useTextureView';
import { useDisposeOnRelease } from '../useDisposeOnRelease';
import { COLOR_CORRECTION_SAMPLERS, GLOW_MAP_SAMPLER, GodotToneMapper } from './GodotToneMapper';
import type { ColorCorrectionLut, ToneMapTexture } from './passToneMap';

export interface ToneMapperInputs {
  /** Null when the environment has no glow. */
  glow: GlowParams | null;
  /** Null when `adjustment_enabled` is false. */
  adjustments: EnvironmentAdjustments | null;
  toneMapping: EnvironmentSettings['toneMapping'];
  /** Null when the camera attributes hold no auto exposure. */
  autoExposure: AutoExposure | null;
  /** Null when the camera attributes blur nothing. */
  dofBlur: DofBlur | null;
  /** Whether the pass writes the buffer's alpha through, which only a transparent viewport shows. */
  transparentBackground: boolean;
  /** The viewport's `use_debanding`. */
  usesDebanding: boolean;
  /** The viewport's `screen_space_aa` at FXAA. */
  usesFxaa: boolean;
  /** The texture `glow_map` names, null while it loads and when the composite samples no map. */
  glowMap: ToneMapTexture | null;
  /** The colour correction, null for none and while it loads. */
  colorCorrection: ColorCorrectionLut | null;
}

/** Imported by the first viewport that draws, which keeps three's TSL off the first paint. */
const loadPostProcess = memoisedImport(() => import('../../shaders/effects/postProcess.js'));

/** The view's tone mapper, drawing with `inputs`, null while its passes load. The hook disposes it. */
export function useGodotToneMapper(inputs: ToneMapperInputs): GodotToneMapper | null {
  const {
    glow,
    adjustments,
    toneMapping,
    autoExposure,
    dofBlur,
    transparentBackground,
    usesDebanding,
    usesFxaa,
  } = inputs;
  const { mode, white, exposure, agxContrast } = toneMapping;
  const glowMap = useTextureView(inputs.glowMap?.texture, GLOW_MAP_SAMPLER, inputs.glowMap?.textureOwner);
  const colorCorrection = useColorCorrectionViews(inputs.colorCorrection);
  const projectSettings = useProjectSettings().settings;
  const usesBicubicGlowUpscale = projectGlowUsesBicubicUpscale(projectSettings);
  const dof = useMemo(
    () => (dofBlur ? { blur: dofBlur, bokeh: projectDofBokeh(projectSettings) } : null),
    [dofBlur, projectSettings]
  );

  const gl = useThree((state) => state.gl);
  const chainModule = moduleOf(useLazyModuleState(loadPostProcess, true));
  const isReady = useNodesHandler(gl) === 'ready' && chainModule !== null;
  const work = useViewWork();
  const toneMapper = useMemo(
    () => isReady && new GodotToneMapper(new chainModule.PostProcess(), work),
    [isReady, chainModule, work]
  );
  const options = useMemo(
    () => ({
      glow,
      adjustments,
      colorCorrection,
      autoExposure,
      toneMapping: { mode, white, agxContrast },
      exposure,
      dof,
      transparentBackground,
      usesBicubicGlowUpscale,
      usesDebanding,
      usesFxaa,
    }),
    [
      glow,
      adjustments,
      colorCorrection,
      autoExposure,
      mode,
      white,
      exposure,
      agxContrast,
      dof,
      transparentBackground,
      usesBicubicGlowUpscale,
      usesDebanding,
      usesFxaa,
    ]
  );
  useDisposeOnRelease(toneMapper || null);
  const invalidate = useThree((state) => state.invalidate);
  // Before the frame loop's next draw, which a passive effect would follow. A view drawn on demand redraws.
  useLayoutEffect(() => {
    if (!toneMapper) return;
    toneMapper.setOptions(options);
    invalidate();
  }, [toneMapper, options, invalidate]);
  // A uniform, not a rebuild: the map's arrival changes no shader.
  useLayoutEffect(() => {
    if (!toneMapper) return;
    if (glowMap) toneMapper.setGlowMap(glowMap);
    else toneMapper.clearGlowMap();
    invalidate();
  }, [toneMapper, glowMap, invalidate]);
  return toneMapper || null;
}

/** Both of Godot's views of the colour correction, which the chain picks between by its target. */
function useColorCorrectionViews(lut: ColorCorrectionLut | null) {
  const raw = useTextureView(lut?.texture, COLOR_CORRECTION_SAMPLERS.raw, lut?.textureOwner);
  const decoding = useTextureView(lut?.texture, COLOR_CORRECTION_SAMPLERS.decoding, lut?.textureOwner);
  const isOneDimensional = lut?.isOneDimensional ?? false;
  return useMemo(
    () => (raw && decoding ? { raw, decoding, isOneDimensional } : null),
    [raw, decoding, isOneDimensional]
  );
}
