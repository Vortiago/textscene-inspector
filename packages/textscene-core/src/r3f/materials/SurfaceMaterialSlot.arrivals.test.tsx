import type { ReactNode } from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { parseTresFile } from '../../parser/parsedResource';
import type { TscnInternalResource } from '../../parser/types';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import type { ScopedReference } from '../../resources/reading';
import { inlineSource } from './surfaceMaterial.testkit';
import { fileMaterial } from './materialReference';
import { useSurfaceShader } from './useSurfaceShader';

const TRES_PATH = 'res://painted.tres';

/** The material body both arrivals carry, with a map that names `Ramp` in its own file. */
const MATERIAL_BODY = {
  albedo_color: 'Color(1, 0, 0, 1)',
  roughness: '0.25',
  albedo_texture: 'SubResource("Ramp")',
};

/** A gradient texture `width` pixels wide, so a map shows which file it came from. */
function ramp(width: number): TscnInternalResource[] {
  return [
    { id: 'Gradient_g', type: 'Gradient', data: { colors: 'PackedColorArray(1, 1, 1, 1, 0, 0, 0, 1)' } },
    {
      id: 'Ramp',
      type: 'GradientTexture2D',
      data: { gradient: 'SubResource("Gradient_g")', width: String(width), height: '4' },
    },
  ];
}

const SCENE: TscnInternalResource[] = [
  ...ramp(4),
  { id: 'Mat_inline', type: 'StandardMaterial3D', data: MATERIAL_BODY },
];

const TRES = `[gd_resource type="StandardMaterial3D" format=3]

[sub_resource type="Gradient" id="Gradient_g"]
colors = PackedColorArray(1, 1, 1, 1, 0, 0, 0, 1)

[sub_resource type="GradientTexture2D" id="Ramp"]
gradient = SubResource("Gradient_g")
width = 16
height = 4

[sub_resource type="StandardMaterial3D" id="Inner"]
albedo_color = Color(1, 0, 0, 1)
roughness = 0.25
albedo_texture = SubResource("Ramp")

[resource]
albedo_color = Color(1, 0, 0, 1)
roughness = 0.25
albedo_texture = SubResource("Ramp")
`;

const ARRIVALS: Record<string, ScopedReference> = {
  inline: inlineSource(SCENE[2]!, SCENE),
  '.tres': fileMaterial(TRES_PATH),
  '.tres::sub': fileMaterial(`${TRES_PATH}::Inner`),
};

/** The generated shader source of `source`, once its material has loaded. */
async function loadedBaseMaterial(source: ScopedReference) {
  const fake = createFakeResourceLoader();
  fake.resources.seed(TRES_PATH, parseTresFile(TRES));
  const { result } = renderHook(() => useSurfaceShader(source), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <ResourceLoaderProvider loader={fake.loader}>{children}</ResourceLoaderProvider>
    ),
  });
  await waitFor(() => expect(result.current).not.toBeNull());
  const shaded = result.current;
  if (!shaded || !('baseMaterial' in shaded)) throw new Error('expected a generated shader source');
  return shaded.baseMaterial;
}

/** The width of the gradient the material's albedo map names, in the file that holds the material. */
async function albedoRampWidth(source: ScopedReference): Promise<string | undefined> {
  const albedo = (await loadedBaseMaterial(source)).resources.albedo_texture!;
  return albedo.resources.internalResources.find((resource) => resource.id === 'Ramp')?.data.width;
}

describe('the shader a surface draws across arrivals', () => {
  it.each(Object.entries(ARRIVALS))(
    'draws the %s material with its own properties',
    async (_name, source) => {
      expect((await loadedBaseMaterial(source)).properties).toMatchObject({
        albedo_color: 'Color(1, 0, 0, 1)',
        roughness: '0.25',
      });
    }
  );

  it("resolves a .tres material's map in the .tres, not in the scene with the same id", async () => {
    expect([await albedoRampWidth(ARRIVALS['.tres']!), await albedoRampWidth(ARRIVALS.inline!)]).toEqual([
      '16',
      '4',
    ]);
  });
});
