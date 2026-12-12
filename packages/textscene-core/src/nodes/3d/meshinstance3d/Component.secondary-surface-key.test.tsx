import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import type { TscnInternalResource, TscnNode } from '../../../parser/types';
import type { MeshInstance3DProperties } from './types';
import { findMesh } from '../testing/reactThreeTestInstance';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { inlineTwoSurfaceMesh } from './testing/twoSurfaceMesh';
import { GEOMETRY_INSTANCE_DEFAULTS } from '../geometryinstance3d/types';
import './index.r3f';
import { registeredComponent } from '../../../r3f/testing/registeredComponent';

const MeshInstance3D = registeredComponent('MeshInstance3D');

/** Surface 1 of a two-surface mesh, the only slot this suite overrides. */
function makeNode(): TscnNode {
  const props: MeshInstance3DProperties = {
    ...GEOMETRY_INSTANCE_DEFAULTS,
    name: 'Panel',
    mesh: 'SubResource("Mesh_1")',
    surfaceMaterialOverrides: new Map([[1, 'SubResource("Mat_1")']]),
  };
  return { rawProperties: {}, name: 'Panel', type: 'MeshInstance3D', children: [], properties: props };
}

/** Whether the edit moves the program key of surface 1, so three compiles another program. */
async function movesProgram(before: Record<string, string>, after: Record<string, string>): Promise<boolean> {
  const tree = (data: Record<string, string>) => {
    const resources: TscnInternalResource[] = [
      inlineTwoSurfaceMesh('Mesh_1'),
      { id: 'Mat_1', type: 'StandardMaterial3D', data },
    ];
    return (
      <SceneResourcesProvider internalResources={resources}>
        <MeshInstance3D node={makeNode()} />
      </SceneResourcesProvider>
    );
  };
  const renderer = await ReactThreeTestRenderer.create(tree(before));
  await settleLoads();
  const surface1 = () => (findMesh(renderer.scene).material as THREE.Material[])[1]!;
  const first = surface1().customProgramCacheKey();
  await renderer.update(tree(after));
  await settleLoads();
  return surface1().customProgramCacheKey() !== first;
}

const ALPHA = { transparency: '1' };

describe('secondary surface material moves its program key when a baked program parameter moves', () => {
  it.each([
    ['transparency 0 → 1 changes the blend', ALPHA],
    ['blend_mode MIX → ADD changes the blend', { blend_mode: '1' }],
    ['cull_mode BACK → DISABLED changes the faces drawn', { cull_mode: '2' }],
  ])('%s', async (_case, after) => {
    expect(await movesProgram({}, after)).toBe(true);
  });
});

describe('secondary surface material keeps its program key for a plain uniform', () => {
  it.each([
    ['opacity', { ...ALPHA, albedo_color: 'Color(1, 1, 1, 0.25)' }],
    ['albedo colour', { ...ALPHA, albedo_color: 'Color(1, 0, 0, 1)' }],
    ['roughness', { ...ALPHA, roughness: '0.25' }],
  ])('%s', async (_case, after) => {
    expect(await movesProgram(ALPHA, after)).toBe(false);
  });
});
