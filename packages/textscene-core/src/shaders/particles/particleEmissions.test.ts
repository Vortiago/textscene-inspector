import { describe, expect, it } from 'vitest';
import { EMISSION_CAPTURED } from '../template/loweredTemplates';
import {
  appendedEmissions,
  capturedEmissions,
  concatenatedEmissions,
  emissionLimits,
  sourceBufferWords,
  NO_EMISSIONS,
  type ParticleEmissions,
} from './particleEmissions';
import type { ParticleLayout } from './transpileParticles';

const MEMBERS = new Map([
  ['xform', 0],
  ['velocity', 16],
  ['flags', 19],
  ['color', 20],
  ['custom', 24],
]);
/** `ParticleData` with one userdata after the members an emission carries. */
const PARTICLE: ParticleLayout = { stride: 32, offsets: new Map([...MEMBERS, ['userdata1', 28]]) };
const EMISSION: ParticleLayout = { stride: 28, offsets: MEMBERS };

/** Particles whose first xform word is their index, captured where `isCaptured` says. */
function elements(isCaptured: readonly boolean[]): Uint32Array {
  const words = new Uint32Array(isCaptured.length * PARTICLE.stride);
  isCaptured.forEach((captured, index) => {
    words[index * PARTICLE.stride] = index;
    words[index * PARTICLE.stride + 19] = captured ? EMISSION_CAPTURED | 5 : 0;
    words[index * PARTICLE.stride + 28] = 99;
  });
  return words;
}

describe('capturedEmissions', () => {
  it('keeps each captured particle in particle order, as its emission element', () => {
    const round = capturedEmissions(elements([false, true, true]), PARTICLE, EMISSION, 1);
    expect(round.map(({ particle, element }) => [particle, element[0], element[19], element.length])).toEqual(
      [
        [1, 1, 5, 28],
        [2, 2, 5, 28],
      ]
    );
  });

  it("counts a trail's particles by their head elements, as `particle / trail_size` does", () => {
    const round = capturedEmissions(elements([false, false, true, false]), PARTICLE, EMISSION, 2);
    expect(round.map(({ particle, element }) => [particle, element[0]])).toEqual([[1, 2]]);
  });

  it('keeps none from a round no particle emits in (edge case)', () => {
    expect(capturedEmissions(elements([false, false]), PARTICLE, EMISSION, 1)).toEqual([]);
  });
});

describe('appendedEmissions', () => {
  it("appends round after round, as one call site's atomics run before the next one's", () => {
    const first = capturedEmissions(elements([true, true]), PARTICLE, EMISSION, 1);
    const second = capturedEmissions(elements([true, false]), PARTICLE, EMISSION, 1);
    const { words, count } = appendedEmissions([first, second], 8);
    expect([count, words[0], words[28], words[56]]).toEqual([3, 0, 1, 0]);
  });

  it('drops the emissions past the sub-emitter amount, as `particle_max` refuses them (edge case)', () => {
    const round = capturedEmissions(elements([true, true, true]), PARTICLE, EMISSION, 1);
    expect(appendedEmissions([round], 2).count).toBe(2);
  });
});

describe('concatenatedEmissions', () => {
  const batch = (...values: number[]): ParticleEmissions => ({
    words: Uint32Array.from(values.flatMap((value) => [value, value])),
    count: values.length,
  });

  it("joins the frames' batches in order", () => {
    expect([...concatenatedEmissions([batch(1), batch(2, 3)], 8).words]).toEqual([1, 1, 2, 2, 3, 3]);
  });

  it('drops the emissions past the sub-emitter amount (edge case)', () => {
    expect(concatenatedEmissions([batch(1, 2), batch(3)], 2)).toEqual(batch(1, 2));
  });

  it('joins empty batches to no emissions', () => {
    expect(concatenatedEmissions([NO_EMISSIONS, batch()], 4).count).toBe(0);
  });
});

describe('emissionLimits', () => {
  const rounds = (...emitting: boolean[][]) =>
    emitting.map((round) => capturedEmissions(elements(round), PARTICLE, EMISSION, 1));

  it('lets every call succeed while the buffer has room', () => {
    expect([...emissionLimits(rounds([true, true], [true, false]), 2, 8)]).toEqual([2, 1]);
  });

  it('refuses the calls past `particle_max` in round order, as `emit_subparticle` answers false', () => {
    expect([...emissionLimits(rounds([true, true, true], [true, true, false]), 3, 4)]).toEqual([2, 1, 1]);
  });

  it('refuses every call of a sub-emitter with no room (edge case)', () => {
    expect([...emissionLimits(rounds([true, true]), 2, 0)]).toEqual([0, 0]);
  });
});

describe('sourceBufferWords', () => {
  it('starts the buffer with the count and three words of padding', () => {
    const round = capturedEmissions(elements([true]), PARTICLE, EMISSION, 1);
    const words = sourceBufferWords(appendedEmissions([round], 4));
    expect([...words.subarray(0, 4), words.length]).toEqual([1, 0, 0, 0, 32]);
  });

  it('holds a count of zero for no emission (edge case)', () => {
    expect([...sourceBufferWords(NO_EMISSIONS)]).toEqual([0, 0, 0, 0]);
  });
});
