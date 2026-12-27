import { setImmediate } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { eachAtOnce, inChunksAtOnce, inChunksOfAtMost, probeDisplay, projectGodot } from './godotRun.mjs';

describe('eachAtOnce', () => {
  it.each([0, -1, 0.5, NaN, 12])('refuses a limit of %s instead of returning unmeasured items', (limit) => {
    const sweep = () => eachAtOnce(['probe'], String, { limit });
    expect(sweep).toThrow(RangeError);
    expect(sweep).toThrow(`got ${limit}`);
  });

  it('runs no process for an empty sweep', async () => {
    await expect(eachAtOnce([], String)).resolves.toEqual([]);
  });

  it.each([
    { available: 4, limit: 2, expected: 2 },
    { available: 2, limit: 4, expected: 2 },
    { available: 1, limit: 4, expected: 1 },
  ])(
    'bounds concurrent runs with $available cores and a limit of $limit',
    async ({ available, limit, expected }) => {
      let active = 0;
      let peak = 0;
      await eachAtOnce(
        [1, 2, 3, 4],
        async () => {
          peak = Math.max(peak, ++active);
          await setImmediate();
          active--;
        },
        { available, limit, bytes: 16 * 1024 ** 3 }
      );
      expect(peak).toBe(expected);
    }
  );

  it('pairs each probe with its own answer when the first probe finishes last', async () => {
    const completed = [];
    const results = await eachAtOnce(
      ['slow', 'fast'],
      async (probe) => {
        if (probe === 'slow') await setImmediate();
        completed.push(probe);
        return `answer to ${probe}`;
      },
      { available: 2, limit: 2, bytes: 16 * 1024 ** 3 }
    );
    expect(completed).toEqual(['fast', 'slow']);
    expect(results).toEqual(['answer to slow', 'answer to fast']);
  });
});

describe('probeDisplay', () => {
  it('keeps simultaneous starts apart across a run of occupied X displays', () => {
    const occupied = (id) => id >= 99 && id < 150;
    const ids = Array.from({ length: 64 }, (_, slot) => probeDisplay(slot, occupied));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => !occupied(id))).toBe(true);
  });

  it('can reuse a slot after the earlier server has released it', () => {
    const free = () => false;
    expect(probeDisplay(0, free)).toBe(100);
    expect(probeDisplay(1, free)).toBe(108);
    expect(probeDisplay(64, free)).toBe(100);
  });
});

describe('inChunksAtOnce', () => {
  it.each(Array.from({ length: 40 }, (_, length) => length + 1))(
    'runs no empty chunk for %i items',
    async (length) => {
      const items = Array.from({ length }, (_, index) => index);
      const chunks = await inChunksAtOnce(items, async (chunk) => chunk);
      expect(chunks.every((chunk) => chunk.length > 0)).toBe(true);
      expect(chunks.flat()).toEqual(items);
    }
  );

  it('runs one empty chunk for no items, so the caller still reads Godot', async () => {
    expect(await inChunksAtOnce([], async (chunk) => chunk)).toEqual([[]]);
  });
});

describe('inChunksOfAtMost', () => {
  it.each([
    { gib: 16, limit: 2, expected: 2 },
    { gib: 16, limit: 4, expected: 4 },
    { gib: 8, limit: 4, expected: 2 },
    { gib: 5, limit: 4, expected: 1 },
  ])(
    'bounds the verdict sweep with $gib GiB free and a limit of $limit on a 12-core host',
    async ({ gib, limit, expected }) => {
      const shaders = Array.from({ length: 6331 }, (_, index) => index);
      let active = 0;
      let peak = 0;
      const answers = await inChunksOfAtMost(
        shaders,
        500,
        async (chunk) => {
          peak = Math.max(peak, ++active);
          await setImmediate();
          active--;
          return chunk;
        },
        { available: 12, bytes: gib * 1024 ** 3, limit }
      );
      expect(peak).toBe(expected);
      expect(answers.flat()).toEqual(shaders);
    }
  );

  it('runs no chunk of more than the given size, in order', async () => {
    const items = Array.from({ length: 1000 }, (_, index) => index);
    const chunks = await inChunksOfAtMost(items, 64, async (chunk) => chunk);
    expect(Math.max(...chunks.map((chunk) => chunk.length))).toBeLessThanOrEqual(64);
    expect(chunks.flat()).toEqual(items);
  });

  it('runs one empty chunk for no items, so the caller still reads Godot', async () => {
    expect(await inChunksOfAtMost([], 64, async (chunk) => chunk)).toEqual([[]]);
  });
});

describe('projectGodot', () => {
  it('ends with the settings a run gives, as sections Godot reads after its own', () => {
    const text = projectGodot('[rendering]\nlimits/time/time_rollover_secs=1.2\n');
    expect(text.endsWith('\n[rendering]\nlimits/time/time_rollover_secs=1.2\n')).toBe(true);
    expect(text).toContain('run/main_scene="res://main.tscn"');
  });

  it('is the plain project for no settings', () => {
    expect(projectGodot()).not.toContain('[rendering]');
  });
});
