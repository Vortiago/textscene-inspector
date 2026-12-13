import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { parsedShader } from '../../packages/textscene-core/src/shaders/language/parseShader.ts';
import {
  MATERIALS,
  measureSharedEdit,
  measureDistinctEdits,
  shaderInputs,
  SAMPLES,
  WARMUP,
} from './shaderWork.mjs';

const weave = readFileSync(
  new URL('../../scenes/fixtures/hot-reload-light-shader/weave.gdshader', import.meta.url),
  'utf8'
);
const inputs = shaderInputs(weave);
const read = ({ tree }) => tree.uniforms.find(({ name }) => name === 'bands').defaultValue[0];

describe('shaderInputs', () => {
  it.each(inputs)('observes the next $kind edit through the language parser', ({ edit }) => {
    const versions = [4, 7, 4].map(edit);
    expect(versions.map(({ source, options }) => read(parsedShader(source, options)))).toEqual([4, 7, 4]);
  });

  it('keeps the canvas file fixed while changing its include', () => {
    const { edit } = inputs[1];
    const { options, source } = edit(2);
    expect(edit(3).source).toBe(source);
    expect(options.readInclude('res://other.gdshaderinc')).toBeUndefined();
    expect(options.readInclude('res://wave.gdshaderinc').code).toContain('bands = 2.0');
  });

  it('fails if the spatial input no longer has the expected uniform', () => {
    expect(() => shaderInputs('shader_type spatial;')).toThrow(/bands/);
  });
});

describe('shader edit measurements', () => {
  const edit = (bands) => ({ source: bands });
  const input = { kind: 'test', edit };
  const build = { prepare: (bands) => ({ bands }), bands: (item) => item.bands };

  it('releases all materials and checks each default in both workloads', async () => {
    const dispose = vi.fn();
    const shared = await measureSharedEdit(input, { ...build, dispose });
    const distinct = await measureDistinctEdits(input, { ...build, dispose });
    expect(dispose).toHaveBeenCalledTimes(2 * (WARMUP + SAMPLES) * MATERIALS);
    expect(shared.defaultsSha256).not.toBe(distinct.defaultsSha256);
    expect(shared.medianMs).toBeLessThanOrEqual(shared.p90Ms);
  });

  it('refuses a stale binding even if its shader text never changed', async () => {
    const dispose = vi.fn();
    const stale = { ...build, bands: () => 1, dispose };
    await expect(measureSharedEdit(input, stale)).rejects.toThrow();
    expect(dispose).toHaveBeenCalledTimes(2 * MATERIALS);
  });

  it('releases the completed part of a batch if a material fails', async () => {
    const dispose = vi.fn();
    const prepare = vi
      .fn()
      .mockReturnValueOnce({ bands: 1 })
      .mockImplementation(() => {
        throw new Error('cannot translate');
      });
    await expect(measureDistinctEdits(input, { ...build, prepare, dispose })).rejects.toThrow(
      'cannot translate'
    );
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});
