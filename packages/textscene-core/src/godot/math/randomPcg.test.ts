import { describe, expect, it } from 'vitest';
import { GodotRandomPCG } from './randomPcg';

/** `rand` twice, `randf`, `randd`, `random(-5, 9)` and `boundedRand(7)`, in that order, from each seed. */
const DRAWS: ReadonlyArray<readonly [number, readonly number[]]> = [
  [0, [881477183, 1327520283, 0.1253594011068344, 0.3585808701128713, 3, 5]],
  [1, [1811587497, 683407368, 0.2765948474407196, 0.5098096397215846, 9, 1]],
  [12345, [1321476956, 17539747, 0.6666730046272278, 0.02308193447223351, -2, 2]],
  [2 ** 40 + 7, [2555658760, 2007094037, 0.6298383474349976, 0.5828404326211161, 5, 4]],
  [-1, [3188254867, 2145477612, 0.10917855054140091, 0.44265575322960166, -3, 1]],
  [4294967295, [1866142959, 445709547, 0.32255974411964417, 0.3944268494870535, -3, 6]],
];

function draws(rng: GodotRandomPCG): number[] {
  return [rng.rand(), rng.rand(), rng.randf(), rng.randd(), rng.randomInt(-5, 9), rng.boundedRand(7)];
}

describe('GodotRandomPCG', () => {
  it.each(DRAWS)('draws the words of pcg32 from seed %s', (seed, expected) => {
    expect(draws(new GodotRandomPCG(seed))).toEqual(expected);
  });

  it('takes a seed past 32 bits as a bigint the same as a number', () => {
    expect(draws(new GodotRandomPCG(2n ** 40n + 7n))).toEqual(draws(new GodotRandomPCG(2 ** 40 + 7)));
  });

  it('wraps a negative seed to 64 bits (edge case)', () => {
    expect(draws(new GodotRandomPCG(-1))).toEqual(draws(new GodotRandomPCG(2n ** 64n - 1n)));
  });

  it('starts the stream again on a new seed', () => {
    const rng = new GodotRandomPCG(12345);
    rng.rand();
    rng.seed(1);
    expect(draws(rng)).toEqual(DRAWS[1]![1]);
  });
});
