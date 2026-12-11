import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoader } from '../../../index';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import type { TscnInternalResource, TscnNode } from '../../../parser/types';
import type { MeshInstance3DProperties } from './types';
import { findMesh } from '../testing/reactThreeTestInstance';
import { shaderTextOf, uniformScalar } from '../testing/surfaceUniforms';
import { loaderServing } from '../../../resources/testing/servingResourceLoader';
import { GEOMETRY_INSTANCE_DEFAULTS } from '../geometryinstance3d/types';
import './index.r3f';
import { registeredComponent } from '../../../r3f/testing/registeredComponent';
import { settleLoads } from '../../../r3f/testing/settleLoads';

const MeshInstance3D = registeredComponent('MeshInstance3D');

function makeNode(materialId: string, name = 'Mesh'): TscnNode {
  return {
    rawProperties: {},
    name,
    type: 'MeshInstance3D',
    children: [],
    properties: {
      ...GEOMETRY_INSTANCE_DEFAULTS,
      name,
      mesh: 'SubResource("box")',
      materialOverride: `SubResource("${materialId}")`,
      surfaceMaterialOverrides: new Map(),
    } as MeshInstance3DProperties,
  };
}

async function renderWith(node: TscnNode, internalResources: TscnInternalResource[], loader: ResourceLoader) {
  const renderer = await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={loader}>
      <SceneResourcesProvider internalResources={internalResources} externalResources={[]}>
        <MeshInstance3D node={node} />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  await settleLoads();
  return renderer;
}

describe('<MeshInstance3D> refraction material', () => {
  it('writes the refraction scale into the generated shader', async () => {
    const internal: TscnInternalResource[] = [
      { id: 'box', type: 'BoxMesh', data: {} },
      {
        id: 'mat',
        type: 'StandardMaterial3D',
        data: { refraction_enabled: 'true', refraction_scale: '0.2' } as Record<string, string>,
      },
    ];

    const renderer = await renderWith(makeNode('mat'), internal, loaderServing());

    expect(uniformScalar(findMesh(renderer.scene).material as THREE.Material, 'refraction')).toBeCloseTo(
      0.2,
      5
    );
  });

  it('writes no refraction for a material that leaves it off', async () => {
    const internal: TscnInternalResource[] = [
      { id: 'box', type: 'BoxMesh', data: {} },
      { id: 'mat', type: 'StandardMaterial3D', data: { roughness: '0.4' } as Record<string, string> },
    ];

    const renderer = await renderWith(makeNode('mat'), internal, loaderServing());

    expect(shaderTextOf(findMesh(renderer.scene).material as THREE.Material)).not.toContain('refraction');
  });
});
