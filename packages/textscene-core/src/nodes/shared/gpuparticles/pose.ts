import type { Transform3D } from '../../../godot/math/transform3d';
import {
  PARTICLE_COLOR_OFFSET,
  PARTICLE_CUSTOM_OFFSET,
  writeTransformRows,
} from '../particles3d/particleBuffer';
import type { GpuParticle } from './particle';
import type { SettledGpuParticles, TrailLayout } from './settle';
import { PARTICLE_INSTANCE_FLOATS } from '../../../godot/scene/cpuParticles.js';

export interface ElementPose {
  /** The system phase after the last step. */
  readonly phase: number;
  /** Null without a trail, when each element is a particle of its own. */
  readonly layout: TrailLayout | null;
  readonly frameRemainder: number;
}

/** `particles_copy.glsl:213`: no scale, at minus infinity, so that even a billboard draws nothing. */
const HIDDEN: Transform3D = {
  basis_x: { x: 0, y: 0, z: 0 },
  basis_y: { x: 0, y: 0, z: 0 },
  basis_z: { x: 0, y: 0, z: 0 },
  origin: { x: -Infinity, y: -Infinity, z: -Infinity },
};

/** A particle with a trail draws while its head, the first of its sections, is active. */
export function poseOfElements(elements: readonly GpuParticle[], pose: ElementPose): SettledGpuParticles {
  const sections = pose.layout?.sections ?? 1;
  const heads = Array.from({ length: Math.floor(elements.length / sections) }, (_, index) => index).filter(
    (index) => elements[index * sections]!.active
  );
  const buffer = new Float32Array(heads.length * sections * PARTICLE_INSTANCE_FLOATS);
  const velocity = new Float32Array(heads.length * sections * 3);
  heads.forEach((index, order) => {
    for (let section = 0; section < sections; section++) {
      const row = order * sections + section;
      const element = elements[index * sections + section]!;
      if (element.active || element.isTrailed) writeRow(buffer, velocity, row, element);
      else writeTransformRows(buffer, row * PARTICLE_INSTANCE_FLOATS, HIDDEN);
    }
  });
  return {
    buffer,
    velocity,
    trail: pose.layout,
    indices: Int32Array.from(heads),
    phase: pose.phase,
    frameRemainder: pose.frameRemainder,
  };
}

function writeRow(buffer: Float32Array, velocity: Float32Array, row: number, particle: GpuParticle): void {
  writeTransformRows(buffer, row * PARTICLE_INSTANCE_FLOATS, transformOf(particle));
  buffer.set(particle.color, row * PARTICLE_INSTANCE_FLOATS + PARTICLE_COLOR_OFFSET);
  buffer.set(particle.custom, row * PARTICLE_INSTANCE_FLOATS + PARTICLE_CUSTOM_OFFSET);
  velocity.set(particle.velocity, row * 3);
}

function transformOf({ columns: [x, y, z], origin }: GpuParticle): Transform3D {
  return {
    basis_x: { x: x[0], y: y[0], z: z[0] },
    basis_y: { x: x[1], y: y[1], z: z[1] },
    basis_z: { x: x[2], y: y[2], z: z[2] },
    origin: { x: origin[0], y: origin[1], z: origin[2] },
  };
}
