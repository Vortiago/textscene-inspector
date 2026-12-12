import { intOr } from '../../../parser/valueParsers';
import {
  MATERIAL_RENDER_PRIORITY_MAX,
  MATERIAL_RENDER_PRIORITY_MIN,
} from '../../../godot/rendering/rendering';

/** The `render_priority` a material writes, 0 for a value the setter refuses (`material.cpp:64-66`). */
export function decodeRenderPriority(properties: Readonly<Record<string, string>>): number {
  const priority = intOr(properties['render_priority'], 0, 'Material.render_priority');
  return priority < MATERIAL_RENDER_PRIORITY_MIN || priority > MATERIAL_RENDER_PRIORITY_MAX ? 0 : priority;
}
