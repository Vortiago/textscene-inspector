import type { ParsedHeading } from '../../../../parser/utils';
import { heldResource } from '../../../../godot/scene/resourceLiteral';
import {
  boolOr,
  intOr,
  parseNodePathLiteral,
  parseOptionalRect2,
  realOr,
  settableFloatOr,
  settableIntOr,
} from '../../../../parser/valueParsers';
import { GpuDrawOrder } from '../../../../godot/scene/particles3d';
import { GPU_PARTICLES_DEFAULT_VISIBILITY_RECT } from '../../../../godot/scene/gpuParticles2d';
import { parseNode2D } from '../../../base/node2d/parser';
import { parseGpuEmitter } from '../../../shared/gpuparticles/parseEmitter';
import type { GPUParticles2DProperties } from './types';

export function parseGPUParticles2D(
  heading: ParsedHeading,
  properties: Record<string, string>
): GPUParticles2DProperties {
  const base = parseNode2D(heading, properties);
  const name = base.name || 'GPUParticles2D';
  const at = (key: string) => `${name}.${key}`;
  return {
    ...base,
    texture: heldResource(properties.texture),
    processMaterial: properties.process_material,
    emitter: parseGpuEmitter(properties, name),
    visibilityRect:
      parseOptionalRect2(properties.visibility_rect, at('visibility_rect')) ??
      GPU_PARTICLES_DEFAULT_VISIBILITY_RECT,
    drawOrder: intOr(properties.draw_order, GpuDrawOrder.LIFETIME, at('draw_order')),
    trailEnabled: boolOr(properties.trail_enabled, false, at('trail_enabled')),
    // `set_trail_lifetime` refuses a value below 0.01 - CMP_EPSILON (`gpu_particles_2d.cpp:188`).
    trailLifetime: settableFloatOr(properties.trail_lifetime, 0.3, { min: 0.00999 }, at('trail_lifetime')),
    trailSections: settableIntOr(properties.trail_sections, 8, { min: 2, max: 128 }, at('trail_sections')),
    trailSectionSubdivisions: settableIntOr(
      properties.trail_section_subdivisions,
      4,
      { min: 1, max: 1024 },
      at('trail_section_subdivisions')
    ),
    collisionBaseSize: realOr(properties.collision_base_size, 1, at('collision_base_size')),
    subEmitter: parseNodePathLiteral(properties.sub_emitter) || null,
  };
}
