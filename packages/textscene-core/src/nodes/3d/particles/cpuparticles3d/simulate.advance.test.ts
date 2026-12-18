import { describe, expect, it } from 'vitest';
import { advanceParticles, particleRows, settleParticles, writeParticleRows } from './simulate';
import { ROW_OF_FOUR, simInput } from './cpuparticles3d.testkit';
import { PARTICLE_INSTANCE_FLOATS } from '../../../../godot/scene/cpuParticles.js';

/** Where a particle's x origin sits in its row. */
const ORIGIN_X = 3;

/** Each particle's x, which the row's 1 unit a second along +x moves. */
function originXs(rows: Float32Array): number[] {
  return Array.from(
    { length: rows.length / PARTICLE_INSTANCE_FLOATS },
    (_, i) => rows[i * PARTICLE_INSTANCE_FLOATS + ORIGIN_X]!
  );
}

function rowOfFour(properties: Record<string, string> = {}) {
  return settleParticles(simInput({ ...ROW_OF_FOUR, ...properties }));
}

describe('advanceParticles', () => {
  it('moves each particle by its velocity times the frame delta', () => {
    const settled = rowOfFour();
    const before = originXs(particleRows(settled));
    advanceParticles(settled, 0.1);
    originXs(particleRows(settled)).forEach((x, i) => expect(x).toBeCloseTo(before[i]! + 0.1, 5));
  });

  it('moves each particle at speed_scale', () => {
    const settled = rowOfFour({ speed_scale: '2.0' });
    const before = originXs(particleRows(settled));
    advanceParticles(settled, 0.1);
    originXs(particleRows(settled)).forEach((x, i) => expect(x).toBeCloseTo(before[i]! + 0.2, 5));
  });

  it('holds a fixed_fps emitter until its frames make up one step', () => {
    const settled = rowOfFour({ fixed_fps: '10' });
    const before = originXs(particleRows(settled));
    expect(advanceParticles(settled, 0.05)).toBe(false);
    expect(originXs(particleRows(settled))).toEqual(before);
    expect(advanceParticles(settled, 0.05)).toBe(true);
    originXs(particleRows(settled)).forEach((x, i) => expect(x).toBeCloseTo(before[i]! + 0.1, 5));
  });

  it('steps nothing for an emitter that is not emitting (edge case)', () => {
    expect(advanceParticles(rowOfFour({ emitting: 'false' }), 0.1)).toBe(false);
  });
});

describe('writeParticleRows', () => {
  it('writes the rows of a later frame over the rows of an earlier one', () => {
    const settled = rowOfFour({ lifetime: '0.15' });
    const rows = particleRows(settled);
    advanceParticles(settled, 0.1);
    writeParticleRows(settled, rows);
    expect(rows).toEqual(particleRows(settled));
  });
});
