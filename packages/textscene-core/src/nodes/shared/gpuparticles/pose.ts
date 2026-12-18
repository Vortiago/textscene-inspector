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

/** The elements a pose reads by index: an array, or a reader that refills one particle each call. */
export interface ParticleElements {
  readonly length: number;
  at(index: number): GpuParticle | undefined;
}

/** A particle with a trail draws while its head, the first of its sections, is active. */
export function poseOfElements(elements: ParticleElements, pose: ElementPose): SettledGpuParticles {
  const sections = pose.layout?.sections ?? 1;
  const heads = activeHeads(elements, sections);
  const buffer = new Float32Array(heads.length * sections * PARTICLE_INSTANCE_FLOATS);
  const velocity = new Float32Array(heads.length * sections * 3);
  for (let order = 0; order < heads.length; order++) {
    for (let section = 0; section < sections; section++) {
      const row = order * sections + section;
      const element = elements.at(heads[order]! * sections + section)!;
      if (element.active || element.isTrailed) writeRow(buffer, velocity, row, element);
      else writeTransformRows(buffer, row * PARTICLE_INSTANCE_FLOATS, HIDDEN);
    }
  }
  return {
    buffer,
    velocity,
    trail: pose.layout,
    indices: heads,
    phase: pose.phase,
    frameRemainder: pose.frameRemainder,
  };
}

function activeHeads(elements: ParticleElements, sections: number): Int32Array {
  const particles = Math.floor(elements.length / sections);
  let count = 0;
  for (let index = 0; index < particles; index++) if (elements.at(index * sections)!.active) count++;
  const heads = new Int32Array(count);
  for (let index = 0, order = 0; index < particles; index++)
    if (elements.at(index * sections)!.active) heads[order++] = index;
  return heads;
}

function writeRow(buffer: Float32Array, velocity: Float32Array, row: number, particle: GpuParticle): void {
  writeColumnRows(buffer, row * PARTICLE_INSTANCE_FLOATS, particle);
  buffer.set(particle.color, row * PARTICLE_INSTANCE_FLOATS + PARTICLE_COLOR_OFFSET);
  buffer.set(particle.custom, row * PARTICLE_INSTANCE_FLOATS + PARTICLE_CUSTOM_OFFSET);
  velocity.set(particle.velocity, row * 3);
}

/** `writeTransformRows` of the particle's `TRANSFORM`, read from its columns. */
function writeColumnRows(buffer: Float32Array, at: number, { columns, origin }: GpuParticle): void {
  for (let row = 0; row < 3; row++) {
    for (let lane = 0; lane < 3; lane++) buffer[at + row * 4 + lane] = columns[lane]![row]!;
    buffer[at + row * 4 + 3] = origin[row]!;
  }
}
