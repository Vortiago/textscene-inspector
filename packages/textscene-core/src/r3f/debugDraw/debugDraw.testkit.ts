import type { EnumValue } from '../../godot/classdb/enumNames';
import type { DebugDraw } from '../../godot/scene/viewport';
import { rootViewportDescription } from '../viewportRender/viewportDescription';
import { drawWorld } from '../viewportRender/worldRender';
import { debugDrawRulesOf } from './debugDrawRules';

/** Runs `draw` inside the render of a Forward+ viewport in the `debug_draw` of `mode`. */
export function drawInDebugMode<T>(mode: EnumValue<typeof DebugDraw>, draw: () => T): T {
  const viewport = { ...rootViewportDescription(null), debugDraw: debugDrawRulesOf(mode, 'forward_plus') };
  let drawn!: T;
  drawWorld({ viewport, shadowAtlas: null, canvasView: null }, () => {
    drawn = draw();
  });
  return drawn;
}
