import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ShaderText } from '../resources/materials/shadermaterial/types.js';
import { ResourceLoader } from '../resources/ResourceLoader.js';
import { ResourceLoaderProvider } from '../resources/ResourceLoaderContext.js';
import { busServing } from '../resources/testing/servingFileBus.js';
import { parsedShader } from '../shaders/language/parseShader.js';
import type { ProjectShaderOptions } from '../shaders/rendererShaderOptions.js';
import { ZSTD } from './shaderDecoders.testkit.js';
import { useProjectShaderOptions } from './projectShaderOptions.js';

vi.mock('@react-three/fiber', async (importOriginal) => {
  const gl = { getContext: () => ({ getParameter: () => 65536 }) };
  return {
    ...(await importOriginal<typeof import('@react-three/fiber')>()),
    useThree: (selector: (state: { gl: typeof gl }) => unknown) => selector({ gl }),
  };
});

const OUTER = 'res://shaders/patterns/wave.gdshaderinc';
const INNER = 'res://shaders/patterns/colours.gdshaderinc';
const BUILT_IN = {
  file: 'SubResource("shader")',
  code: 'shader_type canvas_item;',
  parameters: {},
  textures: {},
};
const SHADER: ShaderText = {
  ...BUILT_IN,
  file: 'res://shaders/a.gdshader',
  code: 'shader_type canvas_item;\n#include "patterns/wave.gdshaderinc"\n',
};

const wave =
  '#if CURRENT_RENDERER == RENDERER_FORWARD_PLUS\n#include "colours.gdshaderinc"\n#else\n#include "unused.gdshaderinc"\n#endif';
const colours = (version: number) => `uniform int version = ${version};`;

function renderShader(files: Record<string, string>, shader: ShaderText | null = SHADER) {
  const { bus, provider, loads } = busServing(files);
  const loader = new ResourceLoader(bus);
  loader.setProvider(provider);
  const hook = renderHook((input) => useProjectShaderOptions(input), {
    initialProps: shader,
    wrapper: ({ children }) => <ResourceLoaderProvider loader={loader}>{children}</ResourceLoaderProvider>,
  });
  const edit = (path: string, text: string | null) =>
    act(() => {
      if (text === null) delete files[path];
      else files[path] = text;
      loader.provideFile(path);
    });
  return { ...hook, edit, loads };
}

function version(options: ProjectShaderOptions | null) {
  if (!options) return null;
  return parsedShader(SHADER.code, options).tree.uniforms[0]?.defaultValue?.[0];
}

describe('useProjectShaderOptions', () => {
  it('keeps the compile options across a parameter edit', async () => {
    const { result, rerender, loads } = renderShader({ [OUTER]: wave, [INNER]: colours(7) });
    await waitFor(() => expect(version(result.current)).toBe(7));
    const first = result.current;
    rerender({ ...SHADER, parameters: { speed: '2.0' } });
    expect(result.current).toBe(first);
    expect(loads).toEqual([OUTER, INNER]);
  });

  it('watches only the active files, including an edit back to the first value and a missing file', async () => {
    const { result, loads, edit } = renderShader({ [OUTER]: wave, [INNER]: colours(1) });
    await waitFor(() => expect(version(result.current)).toBe(1));
    expect(loads).toEqual([OUTER, INNER]);
    expect(result.current?.decoders).toEqual({});
    const initial = result.current;
    edit(INNER, colours(2));
    await waitFor(() => expect(version(result.current)).toBe(2));
    expect(result.current).not.toBe(initial);
    expect(version(initial)).toBe(1);
    edit(INNER, null);
    await waitFor(() => expect(() => version(result.current)).toThrow());
    edit(INNER, colours(1));
    await waitFor(() => expect(version(result.current)).toBe(1));
  });

  it('loads decoders when a nested edit starts using one, then reads the active branch', async () => {
    const { result, loads, edit } = renderShader({
      [OUTER]: wave,
      [INNER]: colours(1),
      'res://extra.gdshaderinc': colours(8),
    });
    await waitFor(() => expect(version(result.current)).toBe(1));
    expect(result.current?.decoders).toEqual({});
    edit(
      INNER,
      `#if PackedByteArray(${ZSTD}).decompress(29, 2).get_string_from_ascii() == "hello hello hello hello world"
#include "res://extra.gdshaderinc"
#endif`
    );
    await waitFor(() => expect(version(result.current)).toBe(8));
    expect(result.current?.decoders.zstd).toBeTypeOf('function');
    expect(loads).toContain('res://extra.gdshaderinc');
  });

  it('releases the old include when the outer file changes and responds to a newly created one', async () => {
    const { result, edit, loads } = renderShader({ [OUTER]: wave, [INNER]: colours(4) });
    await waitFor(() => expect(version(result.current)).toBe(4));
    edit(OUTER, '#include "res://new.gdshaderinc"');
    await waitFor(() => expect(() => version(result.current)).toThrow());
    edit('res://new.gdshaderinc', colours(9));
    await waitFor(() => expect(version(result.current)).toBe(9));
    const current = result.current;
    edit(INNER, colours(21));
    expect(result.current).toBe(current);
    expect(loads.filter((path) => path === INNER)).toHaveLength(1);
  });

  it('reads no file for a generated shader or for plain text, including after a shader with includes', async () => {
    const { result, edit, loads, rerender } = renderShader({ [OUTER]: wave, [INNER]: colours(4) }, null);
    const base = result.current;
    expect(base).not.toBeNull();
    rerender(BUILT_IN);
    expect(result.current).toBe(base);
    expect(loads).toHaveLength(0);
    rerender(SHADER);
    await waitFor(() => expect(version(result.current)).toBe(4));
    rerender(BUILT_IN);
    edit(OUTER, colours(9));
    expect(result.current).toBe(base);
    expect(loads).toEqual([OUTER, INNER]);
  });
});
