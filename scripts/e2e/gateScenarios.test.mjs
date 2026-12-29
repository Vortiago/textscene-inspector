import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { SCENARIOS, scenariosOf } from './gateScenarios.mjs';

const namesOf = (scenarios) => scenarios.map(({ name }) => name);
const workflow = parse(readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8'));
const job = workflow.jobs['e2e-web'];
const SHARDS = job.strategy.matrix.shard;
const command = job.steps.find(({ run }) => run?.startsWith('pnpm test:e2e:web '))?.run;
const count = Number(/--shard \$\{\{ matrix\.shard \}\}\/(\d+)$/.exec(command)?.[1]);
const shardOfCi = (index) => scenariosOf({ index, count });
const secondsOf = (scenarios) => scenarios.reduce((sum, { seconds }) => sum + seconds, 0);

describe('scenariosOf', () => {
  it('runs every shard named by the web command in the CI matrix', () => {
    expect(count).toBeGreaterThan(0);
    expect(SHARDS).toEqual(Array.from({ length: count }, (_, i) => i + 1));
  });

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
