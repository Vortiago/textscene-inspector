import { describe, expect, it } from 'vitest';
import {
  DebugDraw,
  DEFAULT_ANISOTROPIC_FILTERING_LEVEL,
  ScreenSpaceAA,
  SubViewportClearMode,
} from '../../godot/scene/viewport';
import { debugDrawRulesOf, NO_DEBUG_DRAW } from '../debugDraw/debugDrawRules';
import type { Renderer } from '../../shaders/preprocessor/renderingMethod';
import { heading } from '../../parser/testing/parserKit';
import { parseSubViewport } from '../../nodes/viewport/subviewport/parser';
import { parseProjectSettings } from '../../parser/projectSettingsParser';
import {
  gameViewportDescription,
  probeCaptureDescription,
  rootViewportDescription,
  subViewportDescription,
} from './viewportDescription';

describe('rootViewportDescription', () => {
  it("gives Godot's root defaults and the editor's rules with no project", () => {
    expect(rootViewportDescription(null)).toEqual({
      msaa2D: 0,
      msaa3D: 0,
      usesDebanding: false,
      usesFxaa: false,
      transparentBackground: false,
      requestsClear: true,
      mipmapBias: 0,
      meshLodThreshold: 1,
      lodScaling3dScale: 1,
      occlusionCulling: { isEnabled: false, raysPerThread: 512, isJittered: true },
      positionalShadowAtlas: { size: 4096, quadrantShadows: [4, 4, 16, 64] },
      anisotropicLevel: 2,
      camera: 'editor',
      drawsEditorChrome: true,
      previewsEnvironment: true,
      fallbackEnvironment: null,
      debugDraw: NO_DEBUG_DRAW,
    });
  });

  it('takes each project key into its field', () => {
    const settings = parseProjectSettings(
      [
        '[rendering]',
        'anti_aliasing/quality/msaa_2d=1',
        'anti_aliasing/quality/msaa_3d=2',
        'anti_aliasing/quality/use_debanding=true',
        'anti_aliasing/quality/screen_space_aa=1',
        'viewport/transparent_background=true',
        'textures/default_filters/texture_mipmap_bias=-0.5',
        'lights_and_shadows/positional_shadow/atlas_size=512',
        'lights_and_shadows/positional_shadow/atlas_quadrant_2_subdiv=1',
        'textures/default_filters/anisotropic_filtering_level=4',
        'environment/defaults/default_environment="res://default_env.tres"',
        'mesh_lod/lod_change/threshold_pixels=4.0',
        'scaling_3d/scale=0.5',
        'occlusion_culling/use_occlusion_culling=true',
        'occlusion_culling/occlusion_rays_per_thread=64',
      ].join('\n')
    );

    expect(rootViewportDescription(settings)).toMatchObject({
      msaa2D: 1,
      msaa3D: 2,
      usesDebanding: true,
      usesFxaa: true,
      transparentBackground: true,
      mipmapBias: -0.5,
      positionalShadowAtlas: { size: 512, quadrantShadows: [4, 4, 1, 64] },
      anisotropicLevel: 4,
      fallbackEnvironment: 'res://default_env.tres',
      meshLodThreshold: 4,
      lodScaling3dScale: 0.5,
      occlusionCulling: { isEnabled: true, raysPerThread: 64, isJittered: true },
    });
  });

  it('keeps the root default for a project value Godot refuses (error case)', () => {
    const settings = parseProjectSettings(
      ['[rendering]', 'lights_and_shadows/positional_shadow/atlas_size=-1'].join('\n')
    );

    expect(rootViewportDescription(settings).positionalShadowAtlas.size).toBe(4096);
  });
});

describe('gameViewportDescription', () => {
  const settings = parseProjectSettings(
    [
      '[rendering]',
      'anti_aliasing/quality/msaa_3d=2',
      'environment/defaults/default_environment="res://env.tres"',
    ].join('\n')
  );

  it("keeps the root's facts from the project", () => {
    expect(gameViewportDescription(settings)).toMatchObject({
      msaa3D: 2,
      fallbackEnvironment: 'res://env.tres',
    });
  });

  it("draws by the game's rules: the current camera, no editor element and no preview", () => {
    expect(gameViewportDescription(settings)).toMatchObject({
      camera: 'current',
      drawsEditorChrome: false,
      previewsEnvironment: false,
    });
  });
});

describe('subViewportDescription', () => {
  const root = { ...rootViewportDescription(null), mipmapBias: -0.75, anisotropicLevel: 3 };
  const node = {
    msaa_2d: 1,
    msaa_3d: 3,
    screen_space_aa: ScreenSpaceAA.FXAA,
    use_debanding: true,
    use_hdr_2d: false,
    transparent_bg: true,
    render_target_clear_mode: SubViewportClearMode.NEVER,
    texture_mipmap_bias: 0.25,
    mesh_lod_threshold: 8,
    use_occlusion_culling: true,
    anisotropic_filtering_level: 4,
    positional_shadow_atlas_size: 1024,
    positional_shadow_atlas_quad_0: 4,
    positional_shadow_atlas_quad_1: 3,
    positional_shadow_atlas_quad_2: 2,
    positional_shadow_atlas_quad_3: 1,
    debug_draw: DebugDraw.DISABLED,
  };

  it("takes each node property into its field and the game's rules", () => {
    expect(subViewportDescription(node, root, 'forward_plus')).toEqual({
      msaa2D: 1,
      msaa3D: 3,
      usesDebanding: true,
      usesFxaa: true,
      transparentBackground: true,
      requestsClear: false,
      mipmapBias: 0.25,
      meshLodThreshold: 8,
      lodScaling3dScale: 1,
      occlusionCulling: { isEnabled: true, raysPerThread: 512, isJittered: true },
      positionalShadowAtlas: { size: 1024, quadrantShadows: [64, 16, 4, 1] },
      anisotropicLevel: 4,
      camera: 'current',
      drawsEditorChrome: false,
      previewsEnvironment: false,
      fallbackEnvironment: null,
      debugDraw: NO_DEBUG_DRAW,
    });
  });

  it("takes the root's bias and anisotropic level where the node sets none", () => {
    const unset = { ...node, texture_mipmap_bias: undefined, anisotropic_filtering_level: undefined };
    expect(subViewportDescription(unset, root, 'forward_plus')).toMatchObject({
      mipmapBias: -0.75,
      anisotropicLevel: 3,
    });
  });

  it('gives the default SubViewport atlas where the node sets none (edge case)', () => {
    const unset = {
      ...node,
      positional_shadow_atlas_size: undefined,
      positional_shadow_atlas_quad_0: undefined,
      positional_shadow_atlas_quad_1: undefined,
      positional_shadow_atlas_quad_2: undefined,
      positional_shadow_atlas_quad_3: undefined,
    };
    expect(subViewportDescription(unset, root, 'forward_plus').positionalShadowAtlas).toEqual({
      size: 2048,
      quadrantShadows: [4, 4, 16, 64],
    });
  });

  it('runs no FXAA under SMAA, which Godot runs after the tone map (edge case)', () => {
    expect(
      subViewportDescription({ ...node, screen_space_aa: ScreenSpaceAA.SMAA }, root, 'forward_plus').usesFxaa
    ).toBe(false);
  });

  it('drops debanding on an HDR target (edge case)', () => {
    expect(subViewportDescription({ ...node, use_hdr_2d: true }, root, 'forward_plus').usesDebanding).toBe(
      false
    );
  });
});

describe('subViewportDescription of a debug_draw', () => {
  const root = rootViewportDescription(null);
  const described = (debug_draw: number, renderer: Renderer = 'forward_plus') =>
    subViewportDescription(
      { ...parseSubViewport(heading('SubViewport', { name: 'V' }), {}), debug_draw },
      root,
      renderer
    );

  it("takes the mode's rules", () => {
    expect(described(DebugDraw.LIGHTING).debugDraw).toBe(
      debugDrawRulesOf(DebugDraw.LIGHTING, 'forward_plus')
    );
  });

  it('draws as Disabled in a mode Compatibility lacks (edge case)', () => {
    expect(described(DebugDraw.WIREFRAME, 'gl_compatibility').debugDraw).toBe(NO_DEBUG_DRAW);
  });

  it('draws full meshes under Disable Mesh LOD', () => {
    expect(described(DebugDraw.DISABLE_LOD).meshLodThreshold).toBe(0);
  });
});

describe('probeCaptureDescription', () => {
  const root = { ...rootViewportDescription(null), mipmapBias: -0.75 };

  it("samples at Godot's default samplers, with no bias", () => {
    expect(probeCaptureDescription(root).mipmapBias).toBe(0);
  });

  it('culls no occluded instance, as a probe renders with no viewport (renderer_scene_cull.cpp:3326)', () => {
    const culling = { ...root, occlusionCulling: { ...root.occlusionCulling, isEnabled: true } };
    expect(probeCaptureDescription(culling).occlusionCulling.isEnabled).toBe(false);
  });

  it("samples at Godot's default anisotropic level, whatever the viewport's", () => {
    expect(probeCaptureDescription({ ...root, anisotropicLevel: 4 }).anisotropicLevel).toBe(
      DEFAULT_ANISOTROPIC_FILTERING_LEVEL
    );
  });

  it('is Disabled in a viewport of a debug mode, as probes draw before it is set (renderer_viewport.cpp:891)', () => {
    const wireframe = { ...root, debugDraw: debugDrawRulesOf(DebugDraw.WIREFRAME, 'forward_plus') };
    expect(probeCaptureDescription(wireframe).debugDraw).toBe(NO_DEBUG_DRAW);
  });

  it("keeps the root's other facts", () => {
    expect(probeCaptureDescription({ ...root, msaa3D: 2 })).toMatchObject({ msaa3D: 2, camera: 'editor' });
  });

  it('leaves the root it reads unchanged (edge case)', () => {
    probeCaptureDescription(root);

    expect(root.mipmapBias).toBe(-0.75);
  });
});
