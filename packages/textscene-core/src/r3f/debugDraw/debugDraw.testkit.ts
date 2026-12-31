import type { DebugDraw } from '../../godot/scene/viewport';
import type { Renderer } from '../../shaders/preprocessor/renderingMethod';
import { rootViewportDescription } from '../viewportRender/viewportDescription';
import { drawWorld } from '../viewportRender/worldRender';
import { debugDrawRulesOf } from './debugDrawRules';

/** Runs `draw` inside the render of a viewport whose `debug_draw` is `mode`, and answers its result. */
export function drawInDebugMode<T>(mode: DebugDraw, draw: () => T, renderer: Renderer = 'forward_plus'): T {
  const viewport = { ...rootViewportDescription(null), debugDraw: debugDrawRulesOf(mode, renderer) };
  let drawn!: T;
  drawWorld({ viewport, shadowAtlas: null, canvasView: null }, () => {
    drawn = draw();
  });
  return drawn;
}
