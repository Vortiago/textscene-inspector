import { DebugDraw } from '../../godot/scene/viewport.js';
import type { DebugSurfaces } from '../../shaders/pipeline/debugSurfaces.js';
import type { Renderer } from '../../shaders/preprocessor/renderingMethod.js';

/** What a viewport's `debug_draw` changes in its 3D frame. */
export interface DebugDrawRules {
  /** Whether glow, auto exposure, DoF, adjustments and colour correction draw. */
  readonly drawsEffects: boolean;
  readonly surfaces: DebugSurfaces;
  /** `unlit` holds no light, probe, lightmap or decal, and `undecaled` holds no decal. */
  readonly sceneLists: 'whole' | 'undecaled' | 'unlit';
  /** False clears the frame to black with no sky. */
  readonly drawsBackground: boolean;
  readonly drawsMeshLods: boolean;
}

export const NO_DEBUG_DRAW: DebugDrawRules = {
  drawsEffects: true,
  surfaces: 'own',
  sceneLists: 'whole',
  drawsBackground: true,
  drawsMeshLods: true,
};

const UNSHADED: DebugDrawRules = { ...NO_DEBUG_DRAW, sceneLists: 'unlit' };
const LIGHTING: DebugDrawRules = { ...NO_DEBUG_DRAW, surfaces: 'lighting' };
const OVERDRAW: DebugDrawRules = {
  ...NO_DEBUG_DRAW,
  surfaces: 'overdraw',
  sceneLists: 'unlit',
  drawsBackground: false,
};
const DISABLE_LOD: DebugDrawRules = { ...NO_DEBUG_DRAW, drawsMeshLods: false };

type RulesByMode = Readonly<Partial<Record<number, DebugDrawRules>>>;

/** `renderer_scene_render_rd.cpp:978-1025`, `:1450-1462`, `render_forward_clustered.cpp:365-373`. */
const RENDERING_DEVICE_RULES: RulesByMode = {
  [DebugDraw.UNSHADED]: { ...UNSHADED, drawsEffects: false },
  [DebugDraw.LIGHTING]: { ...LIGHTING, sceneLists: 'undecaled' },
  [DebugDraw.OVERDRAW]: { ...OVERDRAW, drawsEffects: false },
  [DebugDraw.WIREFRAME]: { ...NO_DEBUG_DRAW, surfaces: 'lines', drawsEffects: false },
  [DebugDraw.VOXEL_GI_ALBEDO]: { ...NO_DEBUG_DRAW, drawsEffects: false },
  [DebugDraw.PSSM_SPLITS]: { ...NO_DEBUG_DRAW, surfaces: 'shadow-splits', sceneLists: 'undecaled' },
  [DebugDraw.DISABLE_LOD]: DISABLE_LOD,
};

/** `rasterizer_scene_gles3.cpp:1445`, `:2214`, `:2366`, `:2465`, `:3134-3139`. */
const COMPATIBILITY_RULES: RulesByMode = {
  [DebugDraw.UNSHADED]: UNSHADED,
  [DebugDraw.LIGHTING]: LIGHTING,
  [DebugDraw.OVERDRAW]: OVERDRAW,
  [DebugDraw.DISABLE_LOD]: DISABLE_LOD,
};

/** The rules of `mode`, or those of Disabled for a mode that `renderer` or the previewer lacks. */
export function debugDrawRulesOf(mode: number, renderer: Renderer): DebugDrawRules {
  const rules = renderer === 'gl_compatibility' ? COMPATIBILITY_RULES : RENDERING_DEVICE_RULES;
  return rules[mode] ?? NO_DEBUG_DRAW;
}
