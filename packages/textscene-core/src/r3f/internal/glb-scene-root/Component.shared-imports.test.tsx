import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { TscnNode, TscnScene } from '../../../parser/types';
import { NodeDispatcher } from '../../NodeDispatcher';
import { SceneStack } from '../../testing/SceneStack';
import { settleLoads } from '../../testing/settleLoads';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { GLB_SCENE_ROOT_TYPE } from '../../../resources/glbSceneRoot';
import { tagImportedMaterial } from '../../../resources/formats/glb/importedMaterials';
import { INSTANTIABLE_SCENE } from '../../../parser/sceneDefaults.testkit';
import { BoundNodeMaterial } from '../../../shaders/uniforms/boundMaterial';
import '../../nodes/index';

const GLB_PATH = 'res://room.glb';
/** The first load imports the translator, which takes seconds on a cold module cache. */
const TRANSLATOR_LOAD_TIMEOUT_MS = 20_000;
const ALBEDO = 'Color(0.5, 0.25, 0.125, 1)';

const GLB_SCENE: TscnScene = {
  ...INSTANTIABLE_SCENE,
  nodes: [
    {
      rawProperties: {},
      name: 'room',
      type: GLB_SCENE_ROOT_TYPE,
      children: [],
      properties: { glbPath: GLB_PATH } as Record<string, unknown>,
    },
  ],
  externalResources: [],
  internalResources: [],
};

/** Seeds a glTF room of two meshes, `wall` and `floor`, that share one imported material. */
function seedRoom(fake: ReturnType<typeof createFakeResourceLoader>, textured: boolean): void {
  const material = new THREE.MeshStandardMaterial();
  const root = new THREE.Group();
  root.name = 'Scene';
  for (const name of ['wall', 'floor']) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), material);
    mesh.name = name;
    root.add(mesh);
  }
  fake.glbMeshes.seed(GLB_PATH, root);
  // After the seed, whose glTF tagging imports the material as the default one.
  if (textured) material.map = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const textures: Record<string, number> = textured ? { albedo_texture: 0 } : {};
  tagImportedMaterial(material, { properties: { albedo_color: ALBEDO }, textures });
}

function roomInstance(name: string): TscnNode {
  return {
    rawProperties: {},
    name,
    type: 'Node3D',
    instance: 'ExtResource("glb_1")',
    children: [],
    properties: { name } as Record<string, unknown>,
  };
}

/** The material each surface draws with, once all of them draw, for `count` instances of the room. */
async function drawnMaterials(count: number, textured: boolean): Promise<THREE.Material[]> {
  const fake = createFakeResourceLoader();
  fake.scenes.seed(GLB_PATH, GLB_SCENE);
  seedRoom(fake, textured);
  const names = Array.from({ length: count }, (_, i) => `room${i}`);
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack
      scene={{ externalResources: [{ id: 'glb_1', path: GLB_PATH, type: 'PackedScene' }] }}
      loader={fake.loader}
    >
      <NodeDispatcher nodes={names.map(roomInstance)} />
    </SceneStack>
  );
  const materials = () =>
    renderer.scene
      .findAll((node) => node.instance instanceof THREE.Mesh)
      .map((node) => (node.instance as THREE.Mesh).material as THREE.Material);
  await vi.waitFor(
    async () => {
      await settleLoads();
      expect(materials()).toHaveLength(count * 2);
      expect(materials().every((material) => material instanceof BoundNodeMaterial)).toBe(true);
    },
    { timeout: TRANSLATOR_LOAD_TIMEOUT_MS }
  );
  const drawn = materials();
  await renderer.unmount();
  return drawn;
}

// A resource that is not local to scene is shared by every instance (packed_scene.cpp:703).
describe('GLBSceneRoot: imported materials shared between instances', () => {
  it.each([
    ['an untextured', false],
    ['a textured', true],
  ])('draws every surface of %s material, in every instance, with one build', async (_, textured) => {
    const materials = await drawnMaterials(3, textured);

    expect(new Set(materials).size).toBe(1);
  });
});
