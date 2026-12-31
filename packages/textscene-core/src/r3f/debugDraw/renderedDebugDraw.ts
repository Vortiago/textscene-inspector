import { renderUnderWay } from '../viewportRender/worldRender.js';
import { NO_DEBUG_DRAW, type DebugDrawRules } from './debugDrawRules.js';

/**
 * The debug rules of the render under way, none outside any.
 * @canonical The debug draw rules of the render under way
 * @perFrame
 */
export function renderedDebugDraw(): DebugDrawRules {
  return renderUnderWay()?.viewport.debugDraw ?? NO_DEBUG_DRAW;
}

/**
 * `renderer_scene_render_rd.cpp:1450-1455`
 * @canonical Whether the render under way draws with no light, probe or lightmap
 * @perFrame
 */
export const rendersUnlit = (): boolean => renderedDebugDraw().sceneLists === 'unlit';
