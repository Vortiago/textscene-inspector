/**
 * Godot's editor preview lighting (ADR-0025): a scene with no sun gets the preview
 * sun and one with no environment the preview environment, each yielding on its
 * own. At runtime Godot adds neither. Values from `Node3DEditor::_load_default_preview_settings`
 * and `_preview_settings_changed`, the yield rule from `_node_added`.
 */

import * as THREE from 'three';
import { createEnvironmentSettings } from '../../resources/environment/build';
import { DEFAULT_CLEAR_COLOR } from '../../godot/rendering/rendering';
import { lerpColor } from '../../godot/math/math';
import { decodeSky } from '../../resources/sky/decode';
import { skyMaterialText } from '../../resources/sky/skyMaterialText';
import { variantToText } from '../../godot/variant/variantWriter';
import { variant } from '../../godot/variant/value/variant';
import type { AuthoredSky } from '../../resources/sky/types';
import { decodeEnvironment } from '../../resources/environment/decode';
import type { Rgba } from '../../godot/math/math';
import { degToRad } from '../../godot/math/math.js';
import { BackgroundMode } from '../../godot/scene/environment.js';
import { ToneMapper } from '../../godot/rendering/environment/toneMapping.js';
import type { ResolvedEnvironment } from '../environment/WorldEnvironmentScope';
import type { ScenePreviewYield } from '../../godot/project/editorPreviewYield.js';

/**
 * "These default rotations place the preview sun at an angular altitude of 60
 * degrees (must be negative) and an azimuth of 30 degrees clockwise from north
 * (or 150 CCW from south), from north east, facing south west."
 */
const PREVIEW_SUN_ALTITUDE_DEG = -60;
const PREVIEW_SUN_AZIMUTH_DEG = 150;

/** Godot's preview sun is white at energy 1.0 with shadows enabled. */
export const PREVIEW_SUN_COLOR = 0xffffff;
export const PREVIEW_SUN_ENERGY = 1;
export const PREVIEW_SUN_SHADOW_MAX_DISTANCE = 100;

const PREVIEW_SKY_TOP: Rgba = { r: 0.385, g: 0.454, b: 0.55, a: 1 };
const PREVIEW_GROUND_BOTTOM: Rgba = { r: 0.2, g: 0.169, b: 0.133, a: 1 };

export interface PreviewToggles {
  sun: boolean;
  environment: boolean;
}

// node_3d_editor_plugin.cpp:9322, :9529, :9559
export function previewYield(scene: ScenePreviewYield, toggles: PreviewToggles): PreviewToggles {
  return {
    sun: toggles.sun && !scene.sceneHasSun,
    environment: toggles.environment && !scene.sceneHasEnvironment,
  };
}

/** Godot's euler, in the YXZ order `Basis::from_euler` defaults to, which three spells the same way. */
export function previewSunRotation(): THREE.Euler {
  return new THREE.Euler(degToRad(PREVIEW_SUN_ALTITUDE_DEG), degToRad(PREVIEW_SUN_AZIMUTH_DEG), 0, 'YXZ');
}

/** The direction the preview sun's light travels: its rotation applied to a light's local -Z. */
export function previewSunDirection(): THREE.Vector3 {
  return new THREE.Vector3(0, 0, -1).applyEuler(previewSunRotation()).normalize();
}

/** Godot's `Color::get_luminance()`, with Rec. 709 coefficients. */
function luminance({ r, g, b }: Rgba): number {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * The preview horizon is not the midpoint of sky and ground: Godot takes that
 * midpoint, computes its luminance scaled by 3.333, and pushes the colour
 * halfway towards that grey. The push is what keeps the horizon bright rather
 * than muddy.
 */
function previewHorizonColor(): Rgba {
  const midpoint = lerpColor(PREVIEW_SKY_TOP, PREVIEW_GROUND_BOTTOM, 0.5);
  const lum = luminance(midpoint) * 3.333;
  return lerpColor(midpoint, { r: lum, g: lum, b: lum, a: 1 }, 0.5);
}

/**
 * Godot's preview environment, through the same decode and build pipeline as an
 * authored `WorldEnvironment`, so the two cannot diverge. Its glow runs in the
 * tonemap pass (`toneMapPass.ts`). Built once: the root's layer and a pass that draws it read one
 * object, so the pass publishes it once. The preview environment and its sky hold no references.
 */
export function previewEnvironment(physical = false): EnvironmentAndSky {
  if (physical) return (physicalPreview ??= buildPreviewEnvironment(true));
  return (builtPreviewEnvironment ??= buildPreviewEnvironment(false));
}

/** Written only by `previewEnvironment`. Never cleared, since the preview never changes. */
let physicalPreview: EnvironmentAndSky | undefined;
let builtPreviewEnvironment: EnvironmentAndSky | undefined;

interface EnvironmentAndSky extends ResolvedEnvironment {
  sky: AuthoredSky;
}

function buildPreviewEnvironment(physical: boolean): EnvironmentAndSky {
  const settings = createEnvironmentSettings(
    decodeEnvironment({
      background_mode: String(BackgroundMode.BG_SKY),
      // The preview departs from an authored Environment's LINEAR default.
      tonemap_mode: String(ToneMapper.FILMIC),
      // The editor preview enables glow; emissive materials bloom because of it.
      glow_enabled: 'true',
    }),
    // BG_SKY draws no clear colour.
    DEFAULT_CLEAR_COLOR,
    physical
  );

  const horizon = previewHorizonColor();
  const material = skyMaterialText(
    'ProceduralSkyMaterial',
    {
      sky_top_color: colorText(PREVIEW_SKY_TOP),
      sky_horizon_color: colorText(horizon),
      ground_bottom_color: colorText(PREVIEW_GROUND_BOTTOM),
      ground_horizon_color: colorText(horizon),
    },
    {}
  );
  if (!material) throw new Error("expected Godot's ProceduralSkyMaterial generator, found none");

  return {
    settings,
    glowMap: null,
    colorCorrection: null,
    // The editor's Sky keeps every default but its material (`node_3d_editor_plugin.cpp:10394`).
    sky: decodeSky({}, material),
  };
}

const colorText = (color: Rgba): string => variantToText(variant('COLOR', color));
