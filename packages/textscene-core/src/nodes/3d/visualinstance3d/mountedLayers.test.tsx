import { describe, expect, it, vi } from 'vitest';
import type * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { TscnParser } from '../../../parser/TscnParser';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { NodeTree } from '../../../r3f/testing/NodeTree';
import { SceneStack } from '../../../r3f/testing/SceneStack';
import { isDecal } from '../../../r3f/decal/decalObject';
import { isFogVolume } from '../../../r3f/fog/fogVolumeObject';
import { isReflectionProbe } from '../../../r3f/reflectionProbe/reflectionProbeObject';
import { isLight } from '../../../shaders/shadows/isLight';
import { visualLayersOf } from '../../../r3f/visualLayers';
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

/** The layers of each `isDrawn` object that a node of `type` with `lines` puts into the scene. */
async function mountedLayers(
  type: string,
  isDrawn: (object: THREE.Object3D) => boolean,
  lines: string
): Promise<number[]> {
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
  (renderer.scene.instance as unknown as THREE.Scene).traverse((object) => {
    if (isDrawn(object)) layers.push(visualLayersOf(object));
  });
  return layers;
}

/** The scene's lightmaps read the plain object of their node. */
const isPlain = (object: THREE.Object3D) => object.type === 'Object3D' && !isLight(object);

const TYPES: [type: string, isDrawn: (object: THREE.Object3D) => boolean, lines: string][] = [
  ['Decal', isDecal, ''],
  ['FogVolume', isFogVolume, ''],
  ['LightmapGI', isPlain, 'light_data = SubResource("Data_1")\n'],
  ['ReflectionProbe', isReflectionProbe, ''],
  ['AreaLight3D', isLight, ''],
  ['DirectionalLight3D', isLight, ''],
  ['OmniLight3D', isLight, ''],
  ['SpotLight3D', isLight, ''],
];

describe('the layers of a mounted node', () => {
  it.each(TYPES)('reach the object a %s draws with', async (type, isDrawn, lines) => {
    expect(await mountedLayers(type, isDrawn, `${lines}layers = 6\n`)).toEqual([6]);
  });
});
