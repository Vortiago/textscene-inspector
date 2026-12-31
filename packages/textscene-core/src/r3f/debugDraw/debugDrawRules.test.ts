import { describe, expect, it } from 'vitest';
import { DEBUG_DRAW_MODES, DebugDraw } from '../../godot/scene/viewport';
import { debugDrawRulesOf, NO_DEBUG_DRAW, type DebugDrawRules } from './debugDrawRules';

/** `renderer_scene_render_rd.cpp:978-1025`, `:1450-1462` */
const FORWARD_PLUS: ReadonlyMap<number, Partial<DebugDrawRules>> = new Map([
  [DebugDraw.UNSHADED, { drawsEffects: false, sceneLists: 'unlit' }],
  [DebugDraw.LIGHTING, { surfaces: 'lighting', sceneLists: 'undecaled' }],
  [
    DebugDraw.OVERDRAW,
    { drawsEffects: false, surfaces: 'overdraw', sceneLists: 'unlit', drawsBackground: false },
  ],
  [DebugDraw.WIREFRAME, { drawsEffects: false, surfaces: 'lines' }],
  [DebugDraw.VOXEL_GI_ALBEDO, { drawsEffects: false }],
  [DebugDraw.PSSM_SPLITS, { surfaces: 'shadow-splits', sceneLists: 'undecaled' }],
  [DebugDraw.DISABLE_LOD, { drawsMeshLods: false }],
]);

/** `rasterizer_scene_gles3.cpp` reads the mode in no post effect, and has no splits or line mode. */
const COMPATIBILITY: ReadonlyMap<number, Partial<DebugDrawRules>> = new Map([
  [DebugDraw.UNSHADED, { sceneLists: 'unlit' }],
  [DebugDraw.LIGHTING, { surfaces: 'lighting' }],
  [DebugDraw.OVERDRAW, { surfaces: 'overdraw', sceneLists: 'unlit', drawsBackground: false }],
  [DebugDraw.DISABLE_LOD, { drawsMeshLods: false }],
]);

describe('debugDrawRulesOf', () => {
  it.each([
    ['forward_plus', FORWARD_PLUS],
    ['mobile', FORWARD_PLUS],
    ['gl_compatibility', COMPATIBILITY],
  ] as const)('gives each of the 27 modes its rules under %s', (renderer, changed) => {
    const rules = DEBUG_DRAW_MODES.map((mode) => debugDrawRulesOf(mode, renderer));
    const expected = DEBUG_DRAW_MODES.map((mode) => ({ ...NO_DEBUG_DRAW, ...changed.get(mode) }));
    expect(rules).toEqual(expected);
    expect(rules).toHaveLength(27);
  });
});
