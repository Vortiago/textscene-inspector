import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { measureTemplate, templateRequest, WARMUP } from './templateWork.mjs';

const file = 'effects/octmap_filter.glsl';
const request = templateRequest([file, '--samples', '3', '--define', 'USE_TEXTURE_ARRAY']);

describe('a compute template benchmark request', () => {
  it('keeps the order and values of the variant defines', () => {
    const request = templateRequest([file, '--define', 'A 1', '--define', 'B']);
    expect(request.defines).toBe('#define A 1\n#define B\n');
  });

  it.each(
    [[], [file, file], [file, '--samples', '0'], [file, '--samples', '2.4'], [file, '--define', 'A\nB']].map(
      (args) => [args]
    )
  )('refuses %j', (args) => {
    const found = args[1]?.startsWith('--') ? args[2] : args;
    expect(() => templateRequest(args)).toThrow(JSON.stringify(found));
  });
});

function stages() {
  const dispose = vi.fn();
  const build = vi.fn((material) => ({ vertex: 'v', fragment: material.text }));
  const api = {
    parse: vi.fn(() => ({})),
    lower: vi.fn(() => ['first', 'second']),
    emit: vi.fn((text) => ({
      mesh: { geometry: { dispose }, material: { text, dispose } },
      target: { kind: text },
    })),
    backend: vi.fn(() => build),
  };
  return { api, build, dispose };
}

describe('timing compute template builds', () => {
  it('includes both stages of every pass in the digest', async () => {
    const { api } = stages();
    const result = await measureTemplate(request, api);
    const expected = createHash('sha256')
      .update(
        JSON.stringify([
          { vertex: 'v', fragment: 'first' },
          { vertex: 'v', fragment: 'second' },
        ])
      )
      .digest('hex');
    expect(result.programs).toHaveLength(3);
    for (const { passes, sha256 } of result.programs) {
      expect(passes.map((pass) => pass.kind)).toEqual(['first', 'second']);
      expect(sha256).toBe(expected);
    }
  });

  it('drops the warmups from every timing', async () => {
    const { api, dispose } = stages();
    const result = await measureTemplate(request, api);
    expect(api.parse).toHaveBeenCalledWith(file, 'compute', '#define USE_TEXTURE_ARRAY\n');
    expect(api.backend).toHaveBeenCalledTimes(3 + WARMUP);
    expect(dispose).toHaveBeenCalledTimes(4 * (3 + WARMUP));
    for (const phase of ['parse', 'lower', 'emit', 'glsl', 'total']) {
      const { ms, medianMs, p90Ms } = result.times[phase];
      expect(ms).toHaveLength(3);
      const sorted = ms.toSorted((a, b) => a - b);
      expect([medianMs, p90Ms]).toEqual([sorted[1], sorted[2]]);
    }
  });

  it('disposes draws even if one pass produces no fragment stage', async () => {
    const { api, dispose, build } = stages();
    build.mockReturnValueOnce({ vertex: 'v', fragment: '' });
    await expect(measureTemplate(request, api)).rejects.toThrow('both GLSL stages');
    expect(dispose).toHaveBeenCalledTimes(4);
  });
});
