import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import * as logger from '@textscene/utils/logger';
import type { TscnInternalResource } from '../../parser/types';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { inlineSource } from './surfaceMaterial.testkit';
import { useMaterial } from './useMaterial';

const CODE = 'shader_type spatial;\nrender_mode unshaded;\n';

function resources(): TscnInternalResource[] {
  return [
    { id: 'Code', type: 'Shader', data: { code: JSON.stringify(CODE) } },
    {
      id: 'Paint',
      type: 'ShaderMaterial',
      data: { shader: 'SubResource("Code")', 'shader_parameter/tint': '0.5' },
    },
  ];
}

function loaded(load: (source: ReturnType<typeof inlineSource>) => unknown) {
  const fake = createFakeResourceLoader();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ResourceLoaderProvider loader={fake.loader}>{children}</ResourceLoaderProvider>
  );
  const all = resources();
  const source = inlineSource(all[1]!, all);
  return renderHook(() => load(source), { wrapper }).result.current;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useMaterial of a spatial ShaderMaterial', () => {
  it('hands on the shader text and its parameters, with no warning', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});

    expect(loaded(useMaterial)).toMatchObject({
      status: 'spatial-shader',
      shader: { code: CODE, parameters: { tint: '0.5' } },
    });
    expect(warn).not.toHaveBeenCalled();
  });
});
