import { describe, expect, it } from 'vitest';
import { identityTransform3D } from '../../../godot/math/transform3d';
import { PARTICLE_FLOATS, readTransformRows } from '../particles3d/particleBuffer';
import type { GpuParticle } from './particle';
import { poseOfElements } from './pose';

const IDLE_PARTICLE: GpuParticle = {
  active: false,
  isTrailed: false,
  cycle: 0,
  columns: [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  origin: [0, 0, 0],
  velocity: [0, 0, 0],
  color: [1, 1, 1, 1],
  custom: [0, 0, 0, 0],
};

const LAYOUT = { sections: 3, depth: 6, frameDelta: 1 / 60 };

function element(state: 'active' | 'trailed' | 'idle', x: number): GpuParticle {
  return {
    ...IDLE_PARTICLE,
    active: state === 'active',
    isTrailed: state === 'trailed',
    origin: [x, 0, 0],
  };
}

const poseOf = (elements: GpuParticle[], layout: typeof LAYOUT | null = LAYOUT) =>
  poseOfElements(elements, { phase: 0, simulationTransform: identityTransform3D(), layout });

const originAt = (buffer: Float32Array, row: number) =>
  readTransformRows(buffer, row * PARTICLE_FLOATS).origin;

describe('poseOfElements', () => {
  it('gives a live particle a row for each section, in section order', () => {
    const { buffer } = poseOf([element('active', 1), element('trailed', 2), element('active', 3)]);

    expect([0, 1, 2].map((row) => originAt(buffer, row).x)).toEqual([1, 2, 3]);
  });

  it('hides a section that is neither active nor trailed, at minus infinity (particles_copy.glsl:213)', () => {
    const { buffer } = poseOf([element('active', 1), element('trailed', 2), element('idle', 3)]);

    expect(originAt(buffer, 2)).toEqual({ x: -Infinity, y: -Infinity, z: -Infinity });
  });

  it('draws no row for a particle whose head is not active', () => {
    const { buffer, indices } = poseOf([
      element('idle', 1),
      element('trailed', 2),
      element('trailed', 3),
      element('active', 4),
      element('active', 5),
      element('active', 6),
    ]);

    expect([buffer.length, Array.from(indices)]).toEqual([3 * PARTICLE_FLOATS, [1]]);
  });

  it('gives each element a row of its own without a trail', () => {
    const { buffer, indices } = poseOf(
      [element('active', 1), element('idle', 2), element('active', 3)],
      null
    );

    expect([buffer.length, Array.from(indices)]).toEqual([2 * PARTICLE_FLOATS, [0, 2]]);
  });
});
