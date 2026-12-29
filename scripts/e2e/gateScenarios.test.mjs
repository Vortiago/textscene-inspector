import { describe, expect, it } from 'vitest';
import { SCENARIOS, scenariosOf } from './gateScenarios.mjs';

const namesOf = (scenarios) => scenarios.map(({ name }) => name);
const SHARDS = [1, 2, 3, 4, 5, 6, 7, 8];
const shardOfCi = (index) => scenariosOf({ index, count: SHARDS.length });
const secondsOf = (scenarios) => scenarios.reduce((sum, { seconds }) => sum + seconds, 0);

describe('scenariosOf', () => {
  it('runs every scenario without a shard', () => {
    expect(scenariosOf(null)).toBe(SCENARIOS);
  });

  it('covers each scenario exactly once across the CI shards', () => {
    const covered = SHARDS.flatMap((index) => namesOf(shardOfCi(index)));
    expect(covered.sort()).toEqual(namesOf(SCENARIOS).sort());
  });

  it('keeps run order inside a shard', () => {
    const order = namesOf(SCENARIOS);
    for (const index of SHARDS) {
      const names = namesOf(shardOfCi(index));
      expect(names).toEqual(order.filter((name) => names.includes(name)));
    }
  });

  // Doubled, a shard and its minute of setup stay under 60 % of the 20 minute limit.
  it('gives each CI shard at most 5 minutes of a fast runner', () => {
    for (const index of SHARDS) expect(secondsOf(shardOfCi(index))).toBeLessThanOrEqual(300);
  });
});
