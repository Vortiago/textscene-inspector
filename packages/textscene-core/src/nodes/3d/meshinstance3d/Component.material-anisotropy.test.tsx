import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoader } from '../../../index';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import type { TscnExternalResource, TscnInternalResource, TscnNode } from '../../../parser/types';
import type { MeshInstance3DProperties } from './types';
import { findMesh } from '../testing/reactThreeTestInstance';
import { samplerTextures, shaderTextOf, uniformScalar } from '../testing/surfaceUniforms';
import { loaderServing } from '../../../resources/testing/servingResourceLoader';
import { preloadResource } from '../../../resources/testing/preloadResource';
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

function tree(
  node: TscnNode,
  internal: TscnInternalResource[],
  external: TscnExternalResource[],
  loader: ResourceLoader
) {
  return (
    <ResourceLoaderProvider loader={loader}>
      <SceneResourcesProvider internalResources={internal} externalResources={external}>
        <MeshInstance3D node={node} />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
}

/** The material of the one surface, with `data` as the body of its StandardMaterial3D. */
async function materialWith(data: Record<string, string>, flowmap?: THREE.Texture): Promise<THREE.Material> {
  const loader = loaderServing();
  const path = 'res://textures/aniso_flow.png';
  if (flowmap) preloadResource(loader, 'texture', path, flowmap);
  const internal: TscnInternalResource[] = [
    { id: 'box', type: 'BoxMesh', data: {} },
    { id: 'mat', type: 'StandardMaterial3D', data },
  ];
  const external: TscnExternalResource[] = [{ id: '2', path, type: 'Texture2D' }];
  const renderer = await ReactThreeTestRenderer.create(tree(makeNode('mat'), internal, external, loader));
  await settleLoads();
  await renderer.update(tree(makeNode('mat'), internal, external, loader));
  await settleLoads();
  return findMesh(renderer.scene).material as THREE.Material;
}

describe('<MeshInstance3D> anisotropy material', () => {
  it('writes a positive anisotropy as the ratio of the generated shader', async () => {
    const material = await materialWith({ anisotropy_enabled: 'true', anisotropy: '0.8' });
    expect(uniformScalar(material, 'anisotropy_ratio')).toBeCloseTo(0.8, 5);
  });

  it('writes a negative anisotropy as a negative ratio, which picks the stretched axis', async () => {
    // `scene_forward_lights_inc.glsl:242-245`: the sign picks the stretched axis.
    const material = await materialWith({ anisotropy_enabled: 'true', anisotropy: '-0.8' });
    expect(uniformScalar(material, 'anisotropy_ratio')).toBeCloseTo(-0.8, 5);
  });

  it('writes no anisotropy for a material that leaves it off', async () => {
    const material = await materialWith({ roughness: '0.4' });
    expect(shaderTextOf(material)).not.toContain('ANISOTROPY');
  });

  it('binds anisotropy_flowmap as it is, for the shader to read the strength from its alpha', async () => {
    const flow = new THREE.DataTexture(new Uint8Array([128, 128, 0, 200]), 1, 1, THREE.RGBAFormat);
    flow.needsUpdate = true;

    const material = await materialWith(
      { anisotropy_enabled: 'true', anisotropy: '0.8', anisotropy_flowmap: 'ExtResource("2")' },
      flow
    );

    const [bound] = samplerTextures(material, 'texture_flowmap');
    expect(shaderTextOf(material)).toContain('vec3 anisotropy_tex = texture(texture_flowmap, base_uv).rga;');
    expect(shaderTextOf(material)).toContain('ANISOTROPY = anisotropy_ratio * anisotropy_tex.b;');
    expect(Array.from((bound!.image as { data: Uint8Array }).data)).toEqual([128, 128, 0, 200]);
  });
});
