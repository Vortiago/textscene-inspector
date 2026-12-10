import type { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { TscnExternalResource } from '../../parser/types';
import type { ScopedReference } from '../../resources/reading';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { GODOT_DEFAULT_SOURCE } from '../spatialShader/surfaceShader';
import { fileMaterial } from './materialReference';
import { inlineMaterial } from './surfaceMaterial.testkit';
import { useSurfaceShader } from './useSurfaceShader';

const ALBEDO_PATH = 'res://albedo.png';
const EXTERNAL: TscnExternalResource[] = [{ id: '1_albedo', type: 'Texture2D', path: ALBEDO_PATH }];
const SOURCE = inlineMaterial({ albedo_texture: 'ExtResource("1_albedo")' }, [], EXTERNAL);

function renderShader(source: ScopedReference | undefined) {
  const fake = createFakeResourceLoader();
  const hook = renderHook(() => useSurfaceShader(source), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <ResourceLoaderProvider loader={fake.loader}>{children}</ResourceLoaderProvider>
    ),
  });
  return { ...hook, resources: fake.resources };
}

describe('the shader a mesh surface draws', () => {
  it('draws a StandardMaterial3D through the shader Godot generates for it', () => {
    const { result } = renderShader(SOURCE);

    expect(result.current).toMatchObject({ baseMaterial: { materialClass: 'StandardMaterial3D' } });
  });

  it("draws Godot's default material for a surface that names none", () => {
    expect(renderShader(undefined).result.current).toBe(GODOT_DEFAULT_SOURCE);
  });

  it('draws nothing while the material file loads', () => {
    expect(renderShader(fileMaterial('res://paint.tres')).result.current).toBeNull();
  });

  it("draws Godot's default material once the file fails", () => {
    const { result, resources } = renderShader(fileMaterial('res://paint.tres'));
    act(() => resources._fail('res://paint.tres', 'not found'));

    expect(result.current).toBe(GODOT_DEFAULT_SOURCE);
  });
});
