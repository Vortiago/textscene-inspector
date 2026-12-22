import type { Node2DProperties } from '../../../base/node2d/types';
import type { GpuEmitter } from '../../../shared/gpuparticles/emitter';
import type { Rect2Value } from '../../../../parser/valueParsers';

export interface GPUParticles2DProperties extends Node2DProperties {
  /** The raw `texture` reference. Undefined draws a 1 by 1 quad (`gpu_particles_2d.cpp:612-614`). */
  texture: string | undefined;
  /** The raw `process_material` reference. Undefined for none. */
  processMaterial: string | undefined;
  emitter: GpuEmitter;
  visibilityRect: Rect2Value;
  /** `draw_order`; a value no order names draws in index order, as the copy shader does. */
  drawOrder: number;
  trailEnabled: boolean;
  /** `trail_lifetime`, in seconds. */
  trailLifetime: number;
  /** `trail_sections`: the trail draws through one more bind pose than this (`gpu_particles_2d.cpp:676`). */
  trailSections: number;
  /** `trail_section_subdivisions`: the rows of the ribbon in each section. */
  trailSectionSubdivisions: number;
  /** `collision_base_size`, before `gpuParticles2DCollisionSize` scales it by the texture. */
  collisionBaseSize: number;
  /** The `sub_emitter` path, relative to the node; null for none. */
  subEmitter: string | null;
}
