import { act } from 'react';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as logger from '@textscene/utils/logger';
import type { TscnExternalResource, TscnInternalResource } from '../../parser/types';
import type { ScopedReference } from '../../resources/reading';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { SceneResourcesProvider } from '../SceneResourcesContext';
import * as spatialSurface from '../spatialShader/spatialSurface';
import { referenceIn } from '../../resources/reading/scopedReference.testkit';
import { inlineSource } from './surfaceMaterial.testkit';
import { SurfaceMaterialSlot } from './SurfaceMaterialSlot';

const translated = vi.hoisted(() => ({ surface: null as unknown }));

vi.mock('../spatialShader/spatialSurface', () => ({
  surfaceShaderOf: vi.fn(() => ({
    code: '',
    file: '',
    textures: {},
    parametersWith: () => ({}),
  })),
  spatialSurfaceOf: () => translated.surface ?? { refusal: { message: 'stub' } },
  disposeSpatial: () => {},
  drawnMaterialsOf: ({ material }: { material: unknown }) => [material],
  setParameterValues: () => {},
  withGodotSurface: () => {},
  boundSamplerTextures: () => [],
}));

vi.mock('../../shaders/nodesHandler.js', () => ({ installNodesHandler: () => {} }));

const RESOURCES: TscnInternalResource[] = [
  { id: 'Paint', type: 'StandardMaterial3D', data: { albedo_color: 'Color(1, 0, 0, 1)' } },
  { id: 'Orm', type: 'ORMMaterial3D', data: { roughness: '0.5' } },
];

async function renderSlot(source: ScopedReference | undefined, fake = createFakeResourceLoader()) {
  const renderer = await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider internalResources={RESOURCES} externalResources={[]}>
        <mesh>
          <boxGeometry />
          <SurfaceMaterialSlot source={source} />
        </mesh>
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return renderer.scene.children[0]!.instance as THREE.Mesh;
}

const surfaceShaderOf = vi.mocked(spatialSurface.surfaceShaderOf);

describe('the shader a mesh surface draws', () => {
  afterEach(() => {
    translated.surface = null;
    surfaceShaderOf.mockClear();
  });

  it('draws a StandardMaterial3D through its shader', async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {});

    await renderSlot(inlineSource(RESOURCES[0]!, RESOURCES));

    expect(surfaceShaderOf).toHaveBeenCalledWith(
      {
        baseMaterial: expect.objectContaining({ properties: { albedo_color: 'Color(1, 0, 0, 1)' } }),
      },
      false
    );
  });

  it('draws an ORMMaterial3D through its shader', async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {});

    await renderSlot(inlineSource(RESOURCES[1]!, RESOURCES));

    expect(surfaceShaderOf).toHaveBeenCalledWith(
      {
        baseMaterial: {
          materialClass: 'ORMMaterial3D',
          address: null,
          properties: { roughness: '0.5' },
          resources: {},
        },
      },
      false
    );
  });

  it("draws Godot's default material through its default shader", async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {});

    await renderSlot(undefined);

    expect(surfaceShaderOf).toHaveBeenCalledWith(
      {
        defaultMaterial: expect.objectContaining({ code: expect.stringContaining('ALBEDO = vec3(0.6);') }),
      },
      false
    );
  });

  describe("the hold on a generated shader's textures", () => {
    const ALBEDO_PATH = 'res://albedo.png';
    const EXTERNAL: TscnExternalResource[] = [{ id: '1_albedo', type: 'Texture2D', path: ALBEDO_PATH }];
    const translatedMaterial = new THREE.MeshBasicMaterial();

    async function renderSampling(fake: ReturnType<typeof createFakeResourceLoader>) {
      translated.surface = {
        spatial: { material: translatedMaterial, parameters: new Map(), pointDraw: null },
        samplers: { texture_albedo: { kind: 'flat', decodesSrgb: true } },
      };
      const albedo = referenceIn('ExtResource("1_albedo")', EXTERNAL, RESOURCES);
      surfaceShaderOf.mockReturnValue({
        code: '',
        file: '',
        textures: { texture_albedo: albedo },
        parametersWith: () => ({}),
      } as never);
      return renderSlot(inlineSource(RESOURCES[0]!, RESOURCES), fake);
    }

    afterEach(() => surfaceShaderOf.mockReset());

    it('draws nothing while a texture is on its way', async () => {
      const mesh = await renderSampling(createFakeResourceLoader());

      expect(mesh.material).toMatchObject({ visible: false });
    });

    it('draws the shader once the texture loads', async () => {
      const fake = createFakeResourceLoader();
      const mesh = await renderSampling(fake);

      await act(async () => fake.textures._resolve(ALBEDO_PATH, new THREE.Texture()));

      expect(mesh.material).toBe(translatedMaterial);
    });
  });
});
