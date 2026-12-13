import { describe, expect, it } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { transpileSky } from '../shaders/sky/transpileSky';
import { useShaderDecoders } from './shaderDecoders';

import { ZSTD, BROTLI } from './shaderDecoders.testkit.js';

const skyDecoding = (bytes: string, mode: number) =>
  `shader_type sky;\n#if PackedByteArray(${bytes}).decompress(29, ${mode}).get_string_from_ascii() == "hello hello hello hello world"\nvoid sky() { COLOR = vec3(1.0); }\n#endif\n`;

/** The decoders the previewer lends a text that names decompress, once they load. */
async function lentDecoders(code: string) {
  const { result } = renderHook(() => useShaderDecoders(code));
  await waitFor(() => expect(result.current).not.toBeNull());
  return result.current!;
}

describe('useShaderDecoders', () => {
  it('lends a sky shader the Zstandard decoder', async () => {
    const code = skyDecoding(ZSTD, 2);
    const decoders = await lentDecoders(code);
    expect(() => transpileSky(code, { decoders })).not.toThrow();
  });

  it('lends a sky shader the Brotli decoder', async () => {
    const code = skyDecoding(BROTLI, 4);
    const decoders = await lentDecoders(code);
    expect(() => transpileSky(code, { decoders })).not.toThrow();
  });

  it('lends nothing, at once, to a text that never names decompress (edge case)', () => {
    const { result } = renderHook(() => useShaderDecoders('shader_type sky;\nvoid sky() {}\n'));
    expect(result.current).toEqual({});
  });
});
