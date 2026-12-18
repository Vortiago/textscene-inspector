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

/**
 * The live particles of `elements`, written into `previous` when it holds as many; a trail lives by its head.
 * @perFrame
 */
export function poseOfElements(
  elements: ParticleElements,
  pose: ElementPose,
  previous: SettledGpuParticles | null
): SettledGpuParticles {
  const sections = pose.layout?.sections ?? 1;
  const live = activeHeadCount(elements, sections);
  const settled = previous?.indices.length === live ? previous : emptyPose(live, sections);
  const { buffer, velocity, indices } = settled;
  writeActiveHeads(elements, sections, indices);
  for (let order = 0; order < live; order++) {
    for (let section = 0; section < sections; section++) {
      const row = order * sections + section;
      const element = elements.at(indices[order]! * sections + section)!;
      if (element.active || element.isTrailed) writeRow(buffer, velocity, row, element);
      else writeTransformRows(buffer, row * PARTICLE_INSTANCE_FLOATS, HIDDEN);
    }
  }
  settled.trail = pose.layout;
  settled.phase = pose.phase;
  settled.frameRemainder = pose.frameRemainder;
  return settled;
}

/** @notPerFrame runs when the live count changes */
function emptyPose(live: number, sections: number): SettledGpuParticles {
  return {
    buffer: new Float32Array(live * sections * PARTICLE_INSTANCE_FLOATS),
    velocity: new Float32Array(live * sections * 3),
    trail: null,
    indices: new Int32Array(live),
    phase: 0,
    frameRemainder: 0,
  };
}

/** @perFrame */
function activeHeadCount(elements: ParticleElements, sections: number): number {
  const particles = Math.floor(elements.length / sections);
  let count = 0;
  for (let index = 0; index < particles; index++) if (elements.at(index * sections)!.active) count++;
  return count;
}

/** @perFrame */
function writeActiveHeads(elements: ParticleElements, sections: number, heads: Int32Array): void {
  const particles = Math.floor(elements.length / sections);
  for (let index = 0, order = 0; index < particles; index++)
    if (elements.at(index * sections)!.active) heads[order++] = index;
}

/** @perFrame */
function writeRow(buffer: Float32Array, velocity: Float32Array, row: number, particle: GpuParticle): void {
  const at = row * PARTICLE_INSTANCE_FLOATS;
  writeColumnRows(buffer, at, particle);
  writeLanes(buffer, at + PARTICLE_COLOR_OFFSET, particle.color);
  writeLanes(buffer, at + PARTICLE_CUSTOM_OFFSET, particle.custom);
  writeLanes(velocity, row * 3, particle.velocity);
}

/** @perFrame */
function writeLanes(into: Float32Array, at: number, lanes: readonly number[]): void {
  for (let lane = 0; lane < lanes.length; lane++) into[at + lane] = lanes[lane]!;
}

/**
 * `writeTransformRows` of the particle's `TRANSFORM`, read from its columns.
 * @perFrame
 */
function writeColumnRows(buffer: Float32Array, at: number, { columns, origin }: GpuParticle): void {
  for (let row = 0; row < 3; row++) {
    for (let lane = 0; lane < 3; lane++) buffer[at + row * 4 + lane] = columns[lane]![row]!;
    buffer[at + row * 4 + 3] = origin[row]!;
  }
}
