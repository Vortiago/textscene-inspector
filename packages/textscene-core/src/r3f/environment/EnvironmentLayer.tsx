/**
 * Applies one Godot `Environment` to its world, authored or the editor preview's (ADR-0025):
 * background, sky, flat ambient, depth fog, volumetric fog and screen-space reflection. Each part writes the scene only while
 * its Environment is on it (`sceneEnvironment.tsx`) and restores what it found, because the renderer
 * and scene outlive an environment. The tonemap, the glow and the colour adjustments run in each
 * viewport's tonemap pass (`toneMapPass.ts`).
 */

import { useEffect, type ReactNode } from 'react';
import * as THREE from 'three';
import { useThree } from '@react-three/fiber';
import { flatAmbientIntensity } from '../ambientLight';
import { BackgroundMode } from '../../godot/scene/environment';
import { FOG_SUN_SCATTER_MIN } from '../../godot/rendering/environment/depthFog';
import { drawsVolumetricFog } from '../../godot/rendering/volumetricFogSupport';
import { projectRenderingMethod } from '../../parser/projectSettingsParser';
import { rendererOf } from '../../shaders/preprocessor/renderingMethod';
import type { EnvironmentSettings } from '../../resources/environment/types';
import type { AuthoredSky } from '../../resources/sky/types';
import { godotColorToLinear } from '../godotColor';
import { useDraws3D } from './draws3D';
import { useViewQuality, useViewShow } from '../viewShow/ViewShowContext';
import { SkyLayer } from '../sky/SkyLayer';
import { drawnSkyOf, showsBackgroundColor } from './drawnSky';
import { NodePathProvider } from '../contexts/NodePathContext';
import { useProjectSettings } from '../contexts/ProjectSettingsContext';
import { FogLayer } from '../fog/FogLayer';
import { ScreenSpaceEffectsLayer } from '../screenSpaceEffects/ScreenSpaceEffectsLayer';
import { useScatters } from '../screenSpaceEffects/WorldScatteringLayer';
import { clearColorTexture } from './colorBackground';
import { FogOnlySky } from '../sky/FogOnlySky';
import { followSceneExposure } from '../exposure/sceneExposure';
import { useExposureFactor } from './worldExposure';
import { scaledRgb } from '../../utils/colorParser';
import { LRUCache } from '../../resources/LRUCache';
import { renderedDebugDraw } from '../debugDraw/renderedDebugDraw';
import { renderClearsBlack, renderUnderWay } from '../viewportRender/worldRender';
import {
  DrawnEnvironment,
  registerEnvironmentPart,
  ShownEnvironment,
  setBackground,
  showBackground,
  useEnvironmentKey,
} from './sceneEnvironment';

export interface EnvironmentLayerProps {
  settings: EnvironmentSettings;
  /** The resolved sky, or null when there is none to render. */
  sky: AuthoredSky | null;
  /** The node that holds the Environment, whose details show its sky shader's errors. */
  holderPath?: string | null;
}

/** The Environment its world's scene shows. */
export function EnvironmentLayer(props: EnvironmentLayerProps) {
  return (
    <ShownEnvironment environment={props.settings}>
      <EnvironmentParts {...props} />
    </ShownEnvironment>
  );
}

/**
 * An Environment a viewport pass draws its world with, which the world's scene does not show. The
 * pass tonemaps it itself.
 */
export function DrawnEnvironmentLayer(props: EnvironmentLayerProps) {
  return (
    <DrawnEnvironment environment={props.settings}>
      <EnvironmentParts {...props} />
    </DrawnEnvironment>
  );
}

function EnvironmentParts({ settings, sky, holderPath }: EnvironmentLayerProps) {
  // Godot draws the sky as the background under BG_SKY and takes ambient from
  // it whenever the source resolves to a cubemap. Surfaces reflect it by their own source. The three
  // are independent: a sky can light the scene without being shown (AMBIENT_SOURCE_SKY over a
  // colour background), be shown without lighting it (ambient DISABLED), or only be reflected.
  const showsSky = settings.background.mode === BackgroundMode.BG_SKY;
  const skyAmbient = settings.skyAmbient;
  const drawnSky = drawnSkyOf({ settings, sky });
  const draws3D = useDraws3D();
  const { settings: projectSettings } = useProjectSettings();
  const renderer = rendererOf(projectRenderingMethod(projectSettings));
  const volumetric = drawsVolumetricFog(renderer) ? settings.volumetricFog : null;
  const quality = useViewQuality();
  const showFog = useViewShow().fog && quality.fog;
  const ssao = quality.ssao ? settings.ssao : null;
  const ssil = quality.ssil ? settings.ssil : null;
  const ssr = quality.ssr ? settings.ssr : null;
  // One value decides the fog programs, the fogged colour background and the fog passes.
  const hasFog = draws3D && showFog && (!!settings.fog || !!volumetric);
  const scatters = useScatters();
  const fogScattersSun = hasFog && (settings.fog?.sunScatter ?? 0) > FOG_SUN_SCATTER_MIN;
  const environment = useEnvironmentKey();
  useColorBackground(settings, !!sky, hasFog);
  useFlatAmbient(settings.ambient);

  return (
    <>
      {hasFog && <FogLayer depth={settings.fog} volumetric={volumetric} />}
      {hasFog && showsBackgroundColor(settings.background.mode) && (
        <FogOnlySky
          color={settings.background.color}
          energyMultiplier={settings.background.energyMultiplier * (settings.background.intensity ?? 1)}
          ignoresExposure={settings.background.ignoresExposure === true}
          fogScattersSun={fogScattersSun}
          isClearColor={settings.background.mode === BackgroundMode.BG_CLEAR_COLOR}
          rotation={settings.skyRotation}
        />
      )}
      {draws3D && (ssr || ssao || ssil || scatters) && (
        <ScreenSpaceEffectsLayer ssr={ssr} ssao={ssao} ssil={ssil} environment={environment} />
      )}
      {drawnSky && (
        <AtHolder path={holderPath}>
          <SkyLayer
            sky={drawnSky}
            intensity={settings.background.intensity}
            asBackground={showsSky}
            energyMultiplier={settings.background.energyMultiplier}
            rotation={settings.skyRotation}
            contribution={skyAmbient ? skyAmbient.contribution : 0}
            isAmbientSource={skyAmbient?.isAmbientSource ?? false}
            reflects={settings.skyReflection}
            fogScattersSun={fogScattersSun}
            toneMapping={settings.toneMapping}
          />
        </AtHolder>
      )}
    </>
  );
}

/** The layer mounts above every node, so it takes the holder's path back for what it reports. */
function AtHolder({ path, children }: { path: string | null | undefined; children: ReactNode }) {
  return path ? <NodePathProvider path={path}>{children}</NodePathProvider> : <>{children}</>;
}

/** The sky ambient takes no factor: `godotIBLIrradiance` already returns `PI * envColor * intensity`. */
function useFlatAmbient(ambient: EnvironmentSettings['ambient']): void {
  const scene = useThree((state) => state.scene);
  const environment = useEnvironmentKey();
  const color = ambient?.color;
  const energy = ambient?.energy ?? 0;
  const isClearColor = ambient?.isClearColor === true;
  useEffect(() => {
    if (!color || energy <= 0) return undefined;
    const light = new THREE.AmbientLight(godotColorToLinear(color), flatAmbientIntensity(energy));
    // Shown, not added: an add per pass would tell every tracker of the scene that it changed.
    light.visible = false;
    scene.add(light);
    const stopRegistering = registerEnvironmentPart(scene, environment, () => {
      light.visible = true;
      // Each render lights by its own viewport's clear colour (`render_scene_data_rd.cpp:174-175`).
      const stopFollowing = isClearColor
        ? followSceneExposure(scene, () => {
            light.visible = !renderClearsBlack();
          })
        : null;
      return () => {
        stopFollowing?.();
        light.visible = false;
      };
    });
    return () => {
      stopRegistering();
      scene.remove(light);
    };
  }, [scene, environment, color, energy, isClearColor]);
}

/** Runs `show` in each render with a background. An interior capture keeps the colour its stage drew. */
function followBackground(scene: THREE.Scene, show: (exposure: number | null) => void): () => void {
  return followSceneExposure(scene, (exposure) => {
    if (renderUnderWay()?.probeCapture?.isInterior) return;
    if (renderedDebugDraw().drawsBackground) show(exposure);
    else scene.background = null;
  });
}

/** Draws an unfogged colour background, or a placeholder for a sky that does not resolve. */
function useColorBackground(settings: EnvironmentSettings, hasSky: boolean, hasFog: boolean): void {
  const scene = useThree((state) => state.scene);
  const { mode, color: backgroundColor, ignoresExposure } = settings.background;
  const showsColor = showsBackgroundColor(mode) && !hasFog;
  const isClearColor = mode === BackgroundMode.BG_CLEAR_COLOR;
  const sceneExposure = useExposureFactor();
  const exposure = ignoresExposure ? 1 : sceneExposure;
  const environment = useEnvironmentKey();

  // Each branch restores only what it wrote: a sky's background and intensity belong to `<SkyLayer>`.
  // A colour draws as a texture, not a clear, since three's clear skips the fog (`colorBackground.ts`).
  useEffect(() => {
    if (showsColor) {
      // The textures of the factors the renders draw at, the latest last. Viewports of one world
      // draw a few factors in each frame, and a factor no render drew lately is freed.
      const textures = new LRUCache<THREE.Texture>(KEPT_BACKGROUND_FACTORS, (_factor, texture) =>
        texture.dispose()
      );
      /** @perFrame */
      const textureAt = (factor: number) => {
        const key = String(factor);
        const cached = textures.get(key);
        if (cached) return cached;
        const texture = clearColorTexture(scaledRgb(backgroundColor, factor));
        textures.set(key, texture);
        return texture;
      };
      /** @perFrame */
      const showAt = (factor: number) => setBackground(scene, textureAt(factor), 1);
      const stopRegistering = registerEnvironmentPart(scene, environment, () => {
        const restoreBackground = showBackground(scene, textureAt(exposure), 1);
        const stopFollowing = followBackground(scene, (drawn) => {
          // A BG_CLEAR_COLOR background is the clear of a viewport that clears to black.
          if (isClearColor && renderClearsBlack()) scene.background = null;
          else showAt(ignoresExposure ? 1 : (drawn ?? 1));
        });
        return () => {
          stopFollowing();
          restoreBackground();
        };
      });
      return () => {
        stopRegistering();
        textures.clear();
      };
    }
    if (mode === BackgroundMode.BG_SKY && !hasSky) {
      // A sky we cannot resolve, such as a ShaderMaterial sky. A mid-blue solid reads as
      // "sky here" rather than as a black void.
      const placeholder = clearColorTexture(UNRESOLVED_SKY_COLOR);
      const stopRegistering = registerEnvironmentPart(scene, environment, () => {
        const restoreBackground = showBackground(scene, placeholder, 1);
        const stopFollowing = followBackground(scene, () => setBackground(scene, placeholder, 1));
        return () => {
          stopFollowing();
          restoreBackground();
        };
      });
      return () => {
        stopRegistering();
        placeholder.dispose();
      };
    }
    return undefined;
  }, [
    scene,
    environment,
    showsColor,
    isClearColor,
    mode,
    backgroundColor,
    exposure,
    ignoresExposure,
    hasSky,
    hasFog,
  ]);
}

/** The background factors kept drawn: a frame of a few viewports of one world draws at a few. */
const KEPT_BACKGROUND_FACTORS = 4;

const UNRESOLVED_SKY_COLOR = { r: 0.5, g: 0.6, b: 0.75 };
