import { describe, expect, it } from 'vitest';
import { heading } from '../../../parser/testing/parserKit';
import { parseCPUParticles2D } from './parser';
import { advanceParticles, particleSlots, settleParticles, type SettledParticles } from './simulate';
import { TRANSFORM2D_IDENTITY } from '../../../godot/math/transform2d.js';

/** One particle, born on the first settle step, that a 10 s lifetime keeps alive. */
function lone(overrides: Record<string, string> = {}): SettledParticles | null {
  const props = parseCPUParticles2D(heading('CPUParticles2D', { name: 'P' }), {
    amount: '1',
    lifetime: '10',
    preprocess: '1',
    use_fixed_seed: 'true',
    ...overrides,
  });
  return settleParticles({
    props,
    curves: Array.from({ length: 12 }, () => null),
    colorRamp: null,
    colorInitialRamp: null,
    scaleCurves: { x: null, y: null },
    emissionTransform: TRANSFORM2D_IDENTITY,
  });
}

const ageOf = (settled: SettledParticles) => particleSlots(settled)[0]!.age;

describe('advanceParticles', () => {
  it('ages each particle by the frame delta', () => {
    const settled = lone()!;
    const before = ageOf(settled);
    advanceParticles(settled, 0.1);
    expect(ageOf(settled)).toBeCloseTo(before + 0.1, 9);
  });

  it('ages each particle at speed_scale', () => {
    const settled = lone({ speed_scale: '2.0' })!;
    const before = ageOf(settled);
    advanceParticles(settled, 0.1);
    expect(ageOf(settled)).toBeCloseTo(before + 0.2, 9);
  });

  it('holds a fixed_fps emitter until its frames make up one step', () => {
    const settled = lone({ fixed_fps: '10' })!;
    const before = ageOf(settled);
    expect(advanceParticles(settled, 0.05)).toBe(false);
    expect(ageOf(settled)).toBe(before);
    expect(advanceParticles(settled, 0.05)).toBe(true);
    expect(ageOf(settled)).toBeCloseTo(before + 0.1, 9);
  });

  it("keeps the first draw's 1 ms floor as a fixed_fps emitter's remainder (cpu_particles_2d.cpp:761)", () => {
    const settled = lone({ fixed_fps: '10' })!;
    const before = ageOf(settled);
    expect(advanceParticles(settled, 0.0995)).toBe(true);
    expect(ageOf(settled)).toBeCloseTo(before + 0.1, 9);
  });

  it('settles nothing for an emitter that is not emitting (edge case)', () => {
    expect(lone({ emitting: 'false' })).toBeNull();
  });
});
