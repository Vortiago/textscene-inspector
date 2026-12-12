/**
 * How `SurfaceMaterialSlots` attaches one slot per draw group: a material array for
 * many surfaces, one material for a single surface, and Godot's default surface for none.
 * `surfaceSources` and `surfaceAttach` state those two rules for any per-surface slot.
 */
import { act } from 'react';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { TscnInternalResource } from '../../parser/types';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { SceneResourcesProvider } from '../SceneResourcesContext';
import type { ScopedReference } from '../../resources/reading';
import { GODOT_DEFAULT_SOURCE, type SurfaceShaderSource } from '../spatialShader/surfaceShader';
import { inlineSource } from './surfaceMaterial.testkit';
import { SurfaceMaterialSlots, surfaceAttach, surfaceSources } from './SurfaceMaterialSlots';

vi.mock('../spatialShader/spatialSurface', () => ({
  surfaceShaderOf: (source: unknown) => ({
    code: '',
    file: '',
    source,
    textures: {},
    parametersWith: () => ({}),
  }),
  spatialSurfaceOf: (_gl: unknown, shader: { source: unknown }) => {
    const material = new THREE.MeshBasicMaterial();
    material.userData.source = shader.source;
    return { spatial: { material, parameters: new Map(), pointDraw: null }, samplers: {} };
  },
  disposeSpatial: () => {},
  drawnMaterialsOf: ({ material }: { material: unknown }) => [material],
  setParameterValues: () => {},
  boundSamplerTextures: () => [],
  withGodotSurface: () => {},
}));

vi.mock('../../shaders/nodesHandler.js', () => ({ installNodesHandler: () => {} }));

const SCENE: TscnInternalResource[] = [
  { id: 'Mat_red', type: 'StandardMaterial3D', data: { albedo_color: 'Color(1, 0, 0, 1)' } },
  { id: 'Mat_blue', type: 'StandardMaterial3D', data: { albedo_color: 'Color(0, 0, 1, 1)' } },
];

function inline(resource: TscnInternalResource): ScopedReference {
  return inlineSource(resource, SCENE);
}

const RED = inline(SCENE[0]!);
const BLUE = inline(SCENE[1]!);

/** The shader source each material the mesh drew was translated from. */
async function drawnSources(sources: readonly (ScopedReference | undefined)[]) {
  const fake = createFakeResourceLoader();
  const renderer = await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider internalResources={SCENE} externalResources={[]}>
        <mesh>
          <boxGeometry />
          <SurfaceMaterialSlots sources={sources} />
        </mesh>
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const { material } = renderer.scene.findByType('Mesh').instance as THREE.Mesh;
  return Array.isArray(material)
    ? material.map((each) => each.userData.source as SurfaceShaderSource)
    : (material.userData.source as SurfaceShaderSource);
}

/** The albedo a generated shader source states. */
function albedoOf(source: SurfaceShaderSource): string | undefined {
  return 'baseMaterial' in source ? source.baseMaterial.properties.albedo_color : undefined;
}

describe('<SurfaceMaterialSlots>', () => {
  it('attaches each surface its own material, in draw-group order', async () => {
    const drawn = (await drawnSources([RED, BLUE])) as SurfaceShaderSource[];
    expect(drawn.map(albedoOf)).toEqual(['Color(1, 0, 0, 1)', 'Color(0, 0, 1, 1)']);
  });

  it('keeps one surface as one material rather than a length-1 array', async () => {
    const drawn = await drawnSources([RED]);
    expect(Array.isArray(drawn)).toBe(false);
    expect(albedoOf(drawn as SurfaceShaderSource)).toBe('Color(1, 0, 0, 1)');
  });

  it("draws Godot's default material for a surface with no source", async () => {
    const [unset, blue] = (await drawnSources([undefined, BLUE])) as SurfaceShaderSource[];
    expect(unset).toBe(GODOT_DEFAULT_SOURCE);
    expect(albedoOf(blue!)).toBe('Color(0, 0, 1, 1)');
  });

  it("draws Godot's default surface for a mesh that declares no surfaces", async () => {
    expect(await drawnSources([])).toBe(GODOT_DEFAULT_SOURCE);
  });
});

describe('surfaceSources', () => {
  it('keeps the declared sources in draw-group order', () => {
    expect(surfaceSources([RED, BLUE])).toEqual([RED, BLUE]);
  });

  it("gives a mesh that declares no surface Godot's default one", () => {
    expect(surfaceSources([])).toEqual([undefined]);
  });

  it('keeps a declared surface that names no material', () => {
    expect(surfaceSources([undefined])).toEqual([undefined]);
  });
});

describe('surfaceAttach', () => {
  it('attaches into the material array for a mesh of many surfaces', () => {
    expect(surfaceAttach(1, 2)).toBe('material-1');
  });

  it('keeps the singular key for a mesh of one surface', () => {
    expect(surfaceAttach(0, 1)).toBe('material');
  });

  it('keeps the indexed key for the first surface of many', () => {
    expect(surfaceAttach(0, 3)).toBe('material-0');
  });
});
