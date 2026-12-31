import { renderUnderWay } from '../viewportRender/worldRender.js';
import { NO_DEBUG_DRAW, type DebugDrawRules } from './debugDrawRules.js';

/**
 * The debug rules of the render under way, none outside any.
 * @perFrame
 */
export function renderedDebugDraw(): DebugDrawRules {
  return renderUnderWay()?.viewport.debugDraw ?? NO_DEBUG_DRAW;
}
