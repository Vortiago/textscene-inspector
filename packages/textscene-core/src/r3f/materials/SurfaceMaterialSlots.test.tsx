/**
 * How `SurfaceMaterialSlots` attaches one slot per draw group: a material array for
 * many surfaces, one material for a single surface, and Godot's default surface for none.
 * `surfaceSources` and `surfaceAttach` state those two rules for any per-surface slot.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { TscnInternalResource } from '../../parser/types';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { SceneResourcesProvider } from '../SceneResourcesContext';
import { DEFAULT_MATERIAL_ROUGHNESS } from '../../godot/rendering/materials/defaultMaterial';
import type { ScopedReference } from '../../resources/reading';
import { inlineSource } from './surfaceMaterial.testkit';
import { SurfaceMaterialSlots, surfaceAttach, surfaceIndexOf, surfaceSources } from './SurfaceMaterialSlots';

const SCENE: TscnInternalResource[] = [
  { id: 'Mat_red', type: 'StandardMaterial3D', data: { albedo_color: 'Color(1, 0, 0, 1)' } },
  { id: 'Mat_blue', type: 'StandardMaterial3D', data: { albedo_color: 'Color(0, 0, 1, 1)' } },
];

function inline(resource: TscnInternalResource): ScopedReference {
  return inlineSource(resource, SCENE);
}

const RED = inline(SCENE[0]!);
const BLUE = inline(SCENE[1]!);

async function renderedMaterial(sources: readonly (ScopedReference | undefined)[]) {
  const fake = createFakeResourceLoader();
  const renderer = await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider internalResources={SCENE} externalResources={[]}>
        <mesh>
          <boxGeometry />
          <SurfaceMaterialSlots sources={sources} drawnOn="mesh" />
        </mesh>
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  return (renderer.scene.findByType('Mesh').instance as THREE.Mesh).material;
}

describe('<SurfaceMaterialSlots>', () => {
  it('attaches each surface its own material, in draw-group order', async () => {
    const materials = (await renderedMaterial([RED, BLUE])) as THREE.MeshStandardMaterial[];
    expect(materials.map((m) => m.color.getHex())).toEqual([0xff0000, 0x0000ff]);
  });

  it('keeps one surface as one material rather than a length-1 array', async () => {
    const material = await renderedMaterial([RED]);
    expect(Array.isArray(material)).toBe(false);
    expect((material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xff0000);
  });

  it("draws Godot's default material for a surface with no source", async () => {
    const [unset, blue] = (await renderedMaterial([undefined, BLUE])) as THREE.MeshStandardMaterial[];
    expect(unset!.roughness).toBeCloseTo(DEFAULT_MATERIAL_ROUGHNESS, 5);
    expect(blue!.color.getHex()).toBe(0x0000ff);
  });

  it("draws Godot's default surface for a mesh that declares no surfaces", async () => {
    const material = await renderedMaterial([]);
    expect(Array.isArray(material)).toBe(false);
    expect((material as THREE.MeshStandardMaterial).roughness).toBeCloseTo(DEFAULT_MATERIAL_ROUGHNESS, 5);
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

describe('surfaceIndexOf', () => {
  it('reads the draw group of an indexed key', () => {
    expect(surfaceIndexOf(surfaceAttach(2, 3))).toBe(2);
  });

  it('reads the singular key as the first surface', () => {
    expect(surfaceIndexOf('material')).toBe(0);
  });

  it('reads no key as the first surface (edge case)', () => {
    expect(surfaceIndexOf(undefined)).toBe(0);
  });
});
