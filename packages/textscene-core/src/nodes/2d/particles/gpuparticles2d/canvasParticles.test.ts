import { describe, expect, it } from 'vitest';
import { canvasParticles } from './canvasParticles';
import { CPU_PARTICLES_3D_FLOATS_PER_PARTICLE } from '../../../../godot/scene/cpuParticles.js';

/** One copied row: rows 0 to 2 of the transform, then the colour and the custom data. */
function row(values: { rows: number[]; color: number[]; custom: number[] }): number[] {
  return [...values.rows, ...values.color, ...values.custom];
}

describe('canvasParticles', () => {
  it('takes rows 0 and 1 of each transform, the colour and the custom (`particles_copy.glsl:216-222`)', () => {
    const copies = new Float32Array(
      row({
        rows: [2, 3, 0, 10, 4, 5, 0, 20, 0, 0, 1, 0],
        color: [1, 0.5, 0.25, 0.75],
        custom: [0.1, 0.2, 0.3, 0.4],
      })
    );
    const [particle] = canvasParticles(copies);
    expect(Array.from(particle!.transform)).toEqual([2, 3, 0, 10, 4, 5, 0, 20]);
    expect(Array.from(particle!.color!)).toEqual([1, 0.5, 0.25, 0.75]);
    expect(Array.from(particle!.customData!)).toEqual(Array.from(new Float32Array([0.1, 0.2, 0.3, 0.4])));
  });

  it('gives one instance a row, in the order of the copies', () => {
    const copies = new Float32Array(3 * CPU_PARTICLES_3D_FLOATS_PER_PARTICLE);
    copies[CPU_PARTICLES_3D_FLOATS_PER_PARTICLE + 3] = 7;
    const instances = canvasParticles(copies);
    expect(instances.map(({ transform }) => transform[3])).toEqual([0, 7, 0]);
  });

  it('gives no instance for no copy (edge case)', () => {
    expect(canvasParticles(new Float32Array(0))).toEqual([]);
  });
});
