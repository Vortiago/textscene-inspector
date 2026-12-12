/**
 * A multi-surface MeshInstance3D whose slot N > 0 has no material gets the same
 * default shader surface 0 would get. It uses a real two-surface mesh, since
 * Godot drops overrides past a PrimitiveMesh's one surface (`testing/twoSurfaceMesh.ts`).
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import type { TscnInternalResource, TscnNode } from '../../../parser/types';
import type { MeshInstance3DProperties } from './types';
import { albedoHex, drawsGodotDefaultMaterial } from '../testing/surfaceUniforms';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { findMesh } from '../testing/reactThreeTestInstance';
import { inlineTwoSurfaceMesh } from './testing/twoSurfaceMesh';
import { GEOMETRY_INSTANCE_DEFAULTS } from '../geometryinstance3d/types';
import './index.r3f';
import { registeredComponent } from '../../../r3f/testing/registeredComponent';

const MeshInstance3D = registeredComponent('MeshInstance3D');

const INTERNALS: TscnInternalResource[] = [
  inlineTwoSurfaceMesh('Mesh_1', [null, null, null]),
  { id: 'Mat_0', type: 'StandardMaterial3D', data: { albedo_color: 'Color(1, 0, 0, 1)' } },
  { id: 'Mat_2', type: 'StandardMaterial3D', data: { albedo_color: 'Color(0, 0, 1, 1)' } },
];

/** Slots 0 and 2 populated, slot 1 deliberately absent. */
function makeNode(): TscnNode {
  const properties: MeshInstance3DProperties = {
    ...GEOMETRY_INSTANCE_DEFAULTS,
    name: 'M',
    mesh: 'SubResource("Mesh_1")',
    surfaceMaterialOverrides: new Map([
      [0, 'SubResource("Mat_0")'],
      [2, 'SubResource("Mat_2")'],
    ]),
    materialOverride: undefined,
  };
  return { rawProperties: {}, name: 'M', type: 'MeshInstance3D', children: [], properties };
}

/** The material of each of the three draw groups, once the shaders have loaded. */
async function groupMaterials(): Promise<THREE.Material[]> {
  const renderer = await ReactThreeTestRenderer.create(
    <SceneResourcesProvider internalResources={INTERNALS}>
      <MeshInstance3D node={makeNode()} />
    </SceneResourcesProvider>
  );
  await settleLoads();
  return findMesh(renderer.scene).material as THREE.Material[];
}

describe('<MeshInstance3D> unpopulated secondary surface slot', () => {
  it('paints slot 1 with Godot’s default material, not a lighter placeholder', async () => {
    const materials = await groupMaterials();
    expect(materials).toHaveLength(3);
    expect(drawsGodotDefaultMaterial(materials[1]!)).toBe(true);
  });

  it('leaves the populated slots on their own material', async () => {
    const materials = await groupMaterials();
    expect([albedoHex(materials[0]!), albedoHex(materials[2]!)]).toEqual(['ff0000', '0000ff']);
  });
});
