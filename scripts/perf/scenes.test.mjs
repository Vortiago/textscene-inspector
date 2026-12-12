import { describe, expect, it } from 'vitest';
import { scenesOfShard } from './scenes.mjs';

const SCENES = ['a', 'b', 'c', 'd', 'e'].map((name) => ({ name, file: `${name}.tscn` }));

describe('scenesOfShard', () => {
  it('deals the scenes in turn, so two heavy neighbours land in two shards', () => {
    expect(scenesOfShard(SCENES, '1/2').map((s) => s.name)).toEqual(['a', 'c', 'e']);
    expect(scenesOfShard(SCENES, '2/2').map((s) => s.name)).toEqual(['b', 'd']);
  });

  it('leaves a shard past the scene count empty (edge case)', () => {
    expect(scenesOfShard(SCENES, '6/6')).toEqual([]);
  });

  it.each(['1.5/2', '1/2/3', 'x/2'])(
    'refuses the shard %s, which is not two whole numbers (error case)',
    (shard) => {
      expect(() => scenesOfShard(SCENES, shard)).toThrow(`got ${shard}`);
    }
  );

  it('refuses a shard past the count (error case)', () => {
    expect(() => scenesOfShard(SCENES, '3/2')).toThrow('expected a shard k/n with 1 <= k <= n, got 3/2');
  });
});
