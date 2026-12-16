/**
 * The Environment a viewport pass tonemaps its 3D render with. Godot's tonemap pass reads the
 * environment its render forces: the camera's, else that of the scenario the viewport renders
 * (`renderer_scene_cull.cpp:3594-3613`), the world `find_world_3d()` resolves
 * (`viewport.cpp:4670-4681`). `ViewportPassEnvironment` provides it, and each viewport's tonemap
 * pass reads it (`toneMapPass.ts`).
 */

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { EnvironmentSettings } from '../../resources/environment/types';
import type { AutoExposure } from '../../resources/cameraattributes/types';
import type * as THREE from 'three';
import { useAutoExposure, useDofBlur } from './worldExposure';
import type { DofBlur } from '../../godot/rendering/environment/depthOfField';

/** A tonemap input and the resource whose previous image can stand in while its replacement uploads. */
export interface ToneMapTexture {
  readonly texture: THREE.Texture;
  readonly textureOwner: object;
}

/** The `adjustment_color_correction` lookup: a Texture2D looks channels up apart (`environment.cpp:1074`). */
export interface ColorCorrectionLut extends ToneMapTexture {
  readonly isOneDimensional: boolean;
}

/** The Environment a viewport pass draws with, as its tonemap pass reads it. */
interface PassEnvironmentToneMap {
  /** Null for a pass with no Environment, which keeps Godot's defaults: LINEAR at exposure 1. */
  settings: EnvironmentSettings | null;
  /** The texture `glow_map` names, null for none or while it loads. */
  glowMap: ToneMapTexture | null;
  /** The colour correction, null for none, while it loads, and with the adjustments off. */
  colorCorrection: ColorCorrectionLut | null;
}

/** What a tonemap pass reads of its viewport pass. */
export interface PassToneMap extends PassEnvironmentToneMap {
  /** Null when the pass's camera attributes hold no auto exposure. */
  autoExposure: AutoExposure | null;
  /** Null when the pass's camera attributes blur nothing. */
  dofBlur: DofBlur | null;
}

const PassToneMapContext = createContext<PassEnvironmentToneMap>({
  settings: null,
  glowMap: null,
  colorCorrection: null,
});
PassToneMapContext.displayName = 'PassToneMapContext';

/** Gives the tonemap stage below it the Environment its pass draws with. One per viewport pass. */
export function PassToneMapProvider({
  settings,
  glowMap,
  colorCorrection,
  children,
}: PassEnvironmentToneMap & { children: ReactNode }) {
  const value = useMemo(() => ({ settings, glowMap, colorCorrection }), [settings, glowMap, colorCorrection]);
  return <PassToneMapContext.Provider value={value}>{children}</PassToneMapContext.Provider>;
}

/**
 * What the tonemap of this viewport pass reads: its Environment, its auto exposure and its depth of field.
 *
 * @canonical The Environment a viewport tonemaps with
 */
export function usePassToneMap(): PassToneMap {
  const environment = useContext(PassToneMapContext);
  const autoExposure = useAutoExposure();
  const dofBlur = useDofBlur();
  return useMemo(() => ({ ...environment, autoExposure, dofBlur }), [environment, autoExposure, dofBlur]);
}
