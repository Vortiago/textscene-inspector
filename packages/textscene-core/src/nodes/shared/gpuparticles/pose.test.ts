import { describe, expect, it } from 'vitest';
import type { GpuParticle } from './particle';
import { poseOfElements } from './pose';
import { PARTICLE_INSTANCE_FLOATS } from '../../../godot/scene/cpuParticles.js';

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
  poseOfElements(elements, { phase: 0, layout, frameRemainder: 0 }, null);

/** The origin of row `row`: the last float of each of its three transform rows. */
function originAt(buffer: Float32Array, row: number): number[] {
  const at = row * PARTICLE_INSTANCE_FLOATS;
  return [buffer[at + 3]!, buffer[at + 7]!, buffer[at + 11]!];
}

describe('poseOfElements', () => {
  it('gives a live particle a row for each section, in section order', () => {
    const { buffer } = poseOf([element('active', 1), element('trailed', 2), element('active', 3)]);

    expect([0, 1, 2].map((row) => originAt(buffer, row)[0])).toEqual([1, 2, 3]);
  });

  it('hides a section that is neither active nor trailed, at minus infinity (particles_copy.glsl:213)', () => {
    const { buffer } = poseOf([element('active', 1), element('trailed', 2), element('idle', 3)]);

    expect(originAt(buffer, 2)).toEqual([-Infinity, -Infinity, -Infinity]);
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

    expect([buffer.length, Array.from(indices)]).toEqual([3 * PARTICLE_INSTANCE_FLOATS, [1]]);
  });

  it('gives each element a row of its own without a trail', () => {
    const { buffer, indices } = poseOf(
      [element('active', 1), element('idle', 2), element('active', 3)],
      null
    );

    expect([buffer.length, Array.from(indices)]).toEqual([2 * PARTICLE_INSTANCE_FLOATS, [0, 2]]);
  });

  it('writes a pose of as many live particles into the previous one', () => {
    const previous = poseOf([element('active', 1), element('active', 2)], null);
    const pose = { phase: 0, layout: null, frameRemainder: 0 };
    const next = poseOfElements([element('active', 3), element('active', 4)], pose, previous);

    expect([next === previous, originAt(next.buffer, 1)[0]]).toEqual([true, 4]);
  });
});
