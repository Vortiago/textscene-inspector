import { renderUnderWay } from '../viewportRender/worldRender.js';
import { NO_DEBUG_DRAW, type DebugDrawRules } from './debugDrawRules.js';

/**
 * The debug rules of the render under way, none outside any.
 * @perFrame
 */
export function renderedDebugDraw(): DebugDrawRules {
  return renderUnderWay()?.viewport.debugDraw ?? NO_DEBUG_DRAW;
}

/**
 * `renderer_scene_render_rd.cpp:1450-1455`
 * @perFrame
 */
export const rendersUnlit = (): boolean => renderedDebugDraw().sceneLists === 'unlit';
