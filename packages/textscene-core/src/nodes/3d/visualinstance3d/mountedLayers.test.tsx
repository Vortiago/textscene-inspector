import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { TscnParser } from '../../../parser/TscnParser';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { NodeTree } from '../../../r3f/testing/NodeTree';
import { SceneStack } from '../../../r3f/testing/SceneStack';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import '../decal/index';
import '../decal/index.r3f';
import '../fogvolume/index';
import '../fogvolume/index.r3f';
import '../lightmapgi/index';
import '../lightmapgi/index.r3f';
import '../lights/arealight3d/index';
import '../lights/arealight3d/index.r3f';
import '../lights/directionallight3d/index';
import '../lights/directionallight3d/index.r3f';
import '../lights/omnilight3d/index';
import '../lights/omnilight3d/index.r3f';
import '../lights/spotlight3d/index';
import '../lights/spotlight3d/index.r3f';
import '../reflectionprobe/index';
import '../reflectionprobe/index.r3f';

// The test renderer has no WebGL context to build TSL nodes on, and no draw runs here.
vi.mock('../../../r3f/canvasRenderer/canvasNodesHandler', () => ({ useNodesHandler: () => 'ready' }));

afterEach(() => vi.restoreAllMocks());

/** The layers of each tagged object that a node of `type` with `lines` puts into the scene. */
async function mountedLayers(type: string, lines: string): Promise<number[]> {
  const scene = new TscnParser().parse(
    `[gd_scene format=3]\n\n[sub_resource type="LightmapGIData" id="Data_1"]\n\n` +
      `[node name="Seen" type="${type}"]\n${lines}`
  );
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack loader={createFakeResourceLoader().loader} scene={scene}>
      <NodeTree node={scene.nodes[0]!} path="Seen" />
    </SceneStack>
  );
  await settleLoads();
  const layers: number[] = [];
  (renderer.scene.instance as unknown as THREE.Scene).traverse(({ userData }) => {
    if ('godotLayers' in userData) layers.push(userData.godotLayers);
  });
  return layers;
}

const TYPES: [type: string, lines: string][] = [
  ['Decal', ''],
  ['FogVolume', ''],
  ['LightmapGI', 'light_data = SubResource("Data_1")\n'],
  ['ReflectionProbe', ''],
  ['AreaLight3D', ''],
  ['DirectionalLight3D', ''],
  ['OmniLight3D', ''],
  ['SpotLight3D', ''],
];

describe('the layers of a mounted node', () => {
  it.each(TYPES)('reach the object a %s draws with', async (type, lines) => {
    expect(await mountedLayers(type, `${lines}layers = 6\n`)).toEqual([6]);
  });
});
