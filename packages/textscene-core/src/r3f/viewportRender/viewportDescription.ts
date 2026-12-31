import { perObject } from '@textscene/utils/perObject';
import type { PositionalShadowAtlasSettings } from '../../godot/rendering/lights/positionalShadowAtlas.js';
import {
  DEFAULT_ANISOTROPIC_FILTERING_LEVEL,
  ScreenSpaceAA,
  SubViewportClearMode,
  VIEWPORT_POSITIONAL_SHADOW_ATLAS,
  viewportPositionalShadowAtlas,
} from '../../godot/scene/viewport.js';
import type { SubViewportProperties } from '../../nodes/viewport/subviewport/types.js';
import type { Renderer } from '../../shaders/preprocessor/renderingMethod.js';
import { debugDrawRulesOf, NO_DEBUG_DRAW, type DebugDrawRules } from '../debugDraw/debugDrawRules.js';
import {
  projectAnisotropicFilteringLevel,
  projectDefaultEnvironmentPath,
  projectMeshLodThreshold,
  projectMsaaModes,
  projectLodScaling3dScale,
  projectOcclusionCulling,
  projectPositionalShadowAtlas,
  projectTextureMipmapBias,
  projectTransparentBackground,
  projectScreenSpaceAa,
  projectUsesDebanding,
  type OcclusionCullingSettings,
  type ProjectSettings,
} from '../../parser/projectSettingsParser.js';

/** Rules are fields, not a kind: the In-game view is a root viewport with the game's rules. */
export interface ViewportDescription {
  msaa2D: number;
  msaa3D: number;
  usesDebanding: boolean;
  /** `screen_space_aa` at FXAA, which the tone map runs (`renderer_scene_render_rd.cpp:718`). */
  usesFxaa: boolean;
  transparentBackground: boolean;
  /** False when the target never asks for a clear: its clear colour is black (`texture_storage.cpp:4033`). */
  requestsClear: boolean;
  mipmapBias: number;
  /** `mesh_lod_threshold`, in pixels. */
  meshLodThreshold: number;
  /** The 3D scale the LOD distance multiplier divides by: the project's, or 1 under Compatibility. */
  lodScaling3dScale: number;
  /** Whether occluders hide instances from its camera, and the ray budget and jitter of its depth buffer. */
  occlusionCulling: OcclusionCullingSettings;
  positionalShadowAtlas: PositionalShadowAtlasSettings;
  anisotropicLevel: number;
  /** `editor`: the free or previewed camera. `current`: the current camera the scene holds. */
  camera: 'editor' | 'current';
  drawsEditorChrome: boolean;
  /** Whether the editor's preview sun and preview Environment stand in (ADR-0025). */
  previewsEnvironment: boolean;
  /** Drawn when no WorldEnvironment holds one, set on the root only (`renderer_scene_cull.cpp:3608-3610`). */
  fallbackEnvironment: string | null;
  debugDraw: DebugDrawRules;
}

/** The root viewport as the editor draws it: its facts from the project, and the editor's rules. */
export function rootViewportDescription(settings: ProjectSettings | null): ViewportDescription {
  const { msaa2D, msaa3D } = projectMsaaModes(settings);
  return {
    msaa2D,
    msaa3D,
    usesDebanding: projectUsesDebanding(settings),
    usesFxaa: projectScreenSpaceAa(settings) === ScreenSpaceAA.FXAA,
    transparentBackground: projectTransparentBackground(settings),
    requestsClear: true,
    mipmapBias: projectTextureMipmapBias(settings),
    meshLodThreshold: projectMeshLodThreshold(settings),
    lodScaling3dScale: projectLodScaling3dScale(settings),
    occlusionCulling: projectOcclusionCulling(settings),
    positionalShadowAtlas: projectPositionalShadowAtlas(settings),
    anisotropicLevel: projectAnisotropicFilteringLevel(settings),
    camera: 'editor',
    drawsEditorChrome: true,
    previewsEnvironment: true,
    fallbackEnvironment: projectDefaultEnvironmentPath(settings),
    // A script alone sets it on the root.
    debugDraw: NO_DEBUG_DRAW,
  };
}

/** The root viewport as a game draws it: its facts from the project, and the game's rules. */
export function gameViewportDescription(settings: ProjectSettings | null): ViewportDescription {
  return { ...rootViewportDescription(settings), ...GAME_RULES };
}

/** A game draws through the viewport's current camera, with no editor element and no preview. */
const GAME_RULES = { camera: 'current', drawsEditorChrome: false, previewsEnvironment: false } as const;

/** The node's properties the SubViewport adapter reads. */
type SubViewportFacts = Pick<
  SubViewportProperties,
  | 'msaa_2d'
  | 'msaa_3d'
  | 'use_debanding'
  | 'screen_space_aa'
  | 'use_hdr_2d'
  | 'transparent_bg'
  | 'render_target_clear_mode'
  | 'texture_mipmap_bias'
  | 'mesh_lod_threshold'
  | 'use_occlusion_culling'
  | 'anisotropic_filtering_level'
  | 'positional_shadow_atlas_size'
  | 'positional_shadow_atlas_quad_0'
  | 'positional_shadow_atlas_quad_1'
  | 'positional_shadow_atlas_quad_2'
  | 'positional_shadow_atlas_quad_3'
  | 'debug_draw'
>;

/** A SubViewport as the game draws it. An unset bias or anisotropic level takes `root`'s. */
export function subViewportDescription(
  properties: SubViewportFacts,
  root: ViewportDescription,
  renderer: Renderer
): ViewportDescription {
  const debugDraw = debugDrawRulesOf(properties.debug_draw, renderer);
  return {
    msaa2D: properties.msaa_2d,
    msaa3D: properties.msaa_3d,
    // A half-float target holds no banding to dither (`renderer_scene_render_rd.cpp:941`).
    usesDebanding: properties.use_debanding && !properties.use_hdr_2d,
    usesFxaa: properties.screen_space_aa === ScreenSpaceAA.FXAA,
    transparentBackground: properties.transparent_bg,
    requestsClear: properties.render_target_clear_mode !== SubViewportClearMode.NEVER,
    mipmapBias: properties.texture_mipmap_bias ?? root.mipmapBias,
    meshLodThreshold: debugDraw.drawsMeshLods ? properties.mesh_lod_threshold : 0,
    lodScaling3dScale: root.lodScaling3dScale,
    occlusionCulling: { ...root.occlusionCulling, isEnabled: properties.use_occlusion_culling },
    positionalShadowAtlas: viewportPositionalShadowAtlas(
      properties.positional_shadow_atlas_size,
      [
        properties.positional_shadow_atlas_quad_0,
        properties.positional_shadow_atlas_quad_1,
        properties.positional_shadow_atlas_quad_2,
        properties.positional_shadow_atlas_quad_3,
      ],
      VIEWPORT_POSITIONAL_SHADOW_ATLAS
    ),
    anisotropicLevel: properties.anisotropic_filtering_level ?? root.anisotropicLevel,
    fallbackEnvironment: null,
    debugDraw,
    ...GAME_RULES,
  };
}

/**
 * `renderer_viewport.cpp:371`, `render_forward_clustered.cpp:1984`
 * @perFrame
 */
export function clearsBlack({
  transparentBackground,
  requestsClear,
  debugDraw,
}: ViewportDescription): boolean {
  return transparentBackground || !requestsClear || !debugDraw.drawsBackground;
}

/** Godot's default samplers (`render_forward_clustered.cpp:1824`, `material_storage.h:370`). */
export const probeCaptureDescription = perObject((viewport: ViewportDescription): ViewportDescription => ({
  ...viewport,
  mipmapBias: 0,
  anisotropicLevel: DEFAULT_ANISOTROPIC_FILTERING_LEVEL,
  occlusionCulling: { ...viewport.occlusionCulling, isEnabled: false },
  debugDraw: NO_DEBUG_DRAW,
}));
