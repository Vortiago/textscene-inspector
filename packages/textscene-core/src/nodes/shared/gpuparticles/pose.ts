import {
  affineInverseTransform3D,
  multiplyTransform3D,
  type Transform3D,
} from '../../../godot/math/transform3d';
import {
  PARTICLE_COLOR_OFFSET,
  PARTICLE_CUSTOM_OFFSET,
  PARTICLE_FLOATS,
  writeTransformRows,
} from '../particles3d/particleBuffer';
import type { GpuParticle } from './particle';
import type { SettledGpuParticles, TrailLayout } from './settle';

export interface ElementPose {
  /** The system phase after the last step. */
  readonly phase: number;
  /** The transform the particles simulate under: the identity for local coordinates. */
  readonly simulationTransform: Transform3D;
  /** Null without a trail, when each element is a particle of its own. */
  readonly layout: TrailLayout | null;
}

/** `particles_copy.glsl:213`: no scale, at minus infinity, so that even a billboard draws nothing. */
const HIDDEN: Transform3D = {
  basis_x: { x: 0, y: 0, z: 0 },
  basis_y: { x: 0, y: 0, z: 0 },
  basis_z: { x: 0, y: 0, z: 0 },
  origin: { x: -Infinity, y: -Infinity, z: -Infinity },
};

/**
 * The particles of `particles.data` as buffer rows in node space. A particle with a trail holds one
 * element for each section, its head first; it draws while its head is active.
 */
export function poseOfElements(elements: readonly GpuParticle[], pose: ElementPose): SettledGpuParticles {
  const sections = pose.layout?.sections ?? 1;
  const heads = Array.from({ length: Math.floor(elements.length / sections) }, (_, index) => index).filter(
    (index) => elements[index * sections]!.active
  );
  const buffer = new Float32Array(heads.length * sections * PARTICLE_FLOATS);
  const velocity = new Float32Array(heads.length * sections * 3);
  const toNode = affineInverseTransform3D(pose.simulationTransform);
  heads.forEach((index, order) => {
    for (let section = 0; section < sections; section++) {
      const row = order * sections + section;
      const element = elements[index * sections + section]!;
      if (element.active || element.isTrailed) writeRow(buffer, velocity, row, element, toNode);
      else writeTransformRows(buffer, row * PARTICLE_FLOATS, HIDDEN);
    }
  });
  return { buffer, velocity, trail: pose.layout, indices: Int32Array.from(heads), phase: pose.phase };
}

function writeRow(
  buffer: Float32Array,
  velocity: Float32Array,
  row: number,
  particle: GpuParticle,
  toNode: Transform3D
): void {
  writeTransformRows(buffer, row * PARTICLE_FLOATS, multiplyTransform3D(toNode, transformOf(particle)));
  buffer.set(particle.color, row * PARTICLE_FLOATS + PARTICLE_COLOR_OFFSET);
  buffer.set(particle.custom, row * PARTICLE_FLOATS + PARTICLE_CUSTOM_OFFSET);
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
