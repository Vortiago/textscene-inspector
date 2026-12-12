/** The render parse of a GPUParticles3D: its instance state, its `visibility_aabb` and its `process_material` reference. */

import type { ParsedHeading } from '../../../../parser/utils';
import { heldResource } from '../../../../godot/scene/resourceLiteral';
import {
  boolOr,
  enumOr,
  intOr,
  parseNodePathLiteral,
  parseOptionalAabb,
  realOr,
  settableFloatOr,
  settableIntOr,
} from '../../../../parser/valueParsers';
import { parseGpuEmitter } from '../../../shared/gpuparticles/parseEmitter';
import { GpuDrawOrder, GpuTransformAlign } from '../../../../godot/scene/particles3d';
import { GPU_PARTICLES_DEFAULT_VISIBILITY_AABB } from '../../../../godot/scene/gpuParticles';
import { parseGeometryInstance3D } from '../../geometryinstance3d/parser';
import { type GPUParticles3DProperties } from './types';
import { GPU_PARTICLES_3D_MAX_DRAW_PASSES } from '../../../../godot/scene/particles3d.js';

export function parseGPUParticles3D(
  heading: ParsedHeading,
  properties: Record<string, string>
): GPUParticles3DProperties {
  const name = heading.attributes.name ?? 'GPUParticles3D';
  return {
    ...parseGeometryInstance3D(heading, properties),
    visibilityAabb:
      parseOptionalAabb(properties.visibility_aabb, 'visibility_aabb') ??
      GPU_PARTICLES_DEFAULT_VISIBILITY_AABB,
    processMaterial: properties.process_material,
    drawOrder: intOr(properties.draw_order, GpuDrawOrder.INDEX, `${name}.draw_order`),
    trailEnabled: boolOr(properties.trail_enabled, false, `${name}.trail_enabled`),
    // `set_trail_lifetime` refuses a value below 0.01 - CMP_EPSILON (`gpu_particles_3d.cpp:247-250`).
    trailLifetime: settableFloatOr(
      properties.trail_lifetime,
      0.3,
      { min: 0.00999 },
      `${name}.trail_lifetime`
    ),
    drawSkin: heldResource(properties.draw_skin),
    transformAlign: parseTransformAlign(properties.transform_align, `${name}.transform_align`),
    emitter: parseGpuEmitter(properties, name),
    collisionBaseSize: realOr(properties.collision_base_size, 0.01, `${name}.collision_base_size`),
    subEmitter: parseNodePathLiteral(properties.sub_emitter) || null,
    drawPasses: parseDrawPasses(properties, name),
  };
}

/** `set_transform_align` refuses 4 and above (`gpu_particles_3d.cpp:630`), so the node keeps DISABLED. */
function parseTransformAlign(value: string | undefined, context: string): number {
  const { DISABLED, Z_BILLBOARD, Y_TO_VELOCITY, Z_BILLBOARD_Y_TO_VELOCITY } = GpuTransformAlign;
  return enumOr(value, DISABLED, [DISABLED, Z_BILLBOARD, Y_TO_VELOCITY, Z_BILLBOARD_Y_TO_VELOCITY], context);
}

/** The mesh of each draw pass up to `draw_passes` (`set_draw_passes` refuses less than 1, `gpu_particles_3d.cpp:266`). */
function parseDrawPasses(properties: Record<string, string>, context: string): Array<string | undefined> {
  const count = settableIntOr(properties.draw_passes, 1, { min: 1 }, `${context}.draw_passes`);
  return Array.from({ length: Math.min(count, GPU_PARTICLES_3D_MAX_DRAW_PASSES) }, (_, pass) =>
    heldResource(properties[`draw_pass_${pass + 1}`])
  );
}
