/**
 * `surface_material_override/N` on a mesh inside an instanced GLB, from an `ExtResource` `.tres`
 * or a `[sub_resource]` of the overriding scene. Godot treats both alike
 * (`MeshInstance3D::set_surface_override_material` takes a `Ref<Material>`).
 */
import { parseTresFile } from '../../../parser/parsedResource';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { TscnNode, TscnScene } from '../../../parser/types';
import { NodeDispatcher } from '../../NodeDispatcher';
import { SceneStack } from '../../testing/SceneStack';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import type { ResourceLoader } from '../../../resources/ResourceLoader';
import { GLB_SCENE_ROOT_TYPE } from '../../../resources/glbSceneRoot';
import { tagImportMaterial } from '../../../resources/formats/glb/glbProcessing';
import { tagImportedMaterial } from '../../../resources/formats/glb/importedMaterials';
import { albedoHex, uniformScalar } from '../../../nodes/3d/testing/surfaceUniforms';
import { untilTranslated } from '../../../nodes/3d/testing/translatedMaterial';

import '../../nodes/index';
import { MAGENTA_HEX } from '../../../nodes/3d/meshinstance3d/testing/magenta';
import { INSTANTIABLE_SCENE } from '../../../parser/sceneDefaults.testkit';

const GLB_PATH = 'res://assets/town.glb';
const TRES_PATH = 'res://assets/road.tres';
const MISSING_TEXTURE_PATH = 'res://assets/missing.png';
const NORMAL_PATH = 'res://assets/normal.png';
/** The glTF's own material, as sRGB `0x123456`: what survives when an override is dropped. */
const GLTF_HEX = '123456';
const GLTF_ALBEDO = 'Color(0.070588, 0.203922, 0.337255, 1)';

/** `importPath` tags the road's material as the GLB processor does for an import sidecar remap. */
function makeFakeGlb(importPath?: string): THREE.Object3D {
  const root = new THREE.Group();
  root.name = 'Scene';
  const material = new THREE.MeshStandardMaterial();
  if (importPath) tagImportMaterial(material, importPath);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), material);
  mesh.name = 'road';
  root.add(mesh);
  return root;
}

/** The road as the glTF imports it, tagged after the seed, which imports each material as the default. */
function seedGlb(fake: ReturnType<typeof createFakeResourceLoader>, importPath?: string): void {
  const glb = makeFakeGlb(importPath);
  fake.glbMeshes.seed(GLB_PATH, glb);
  const road = glb.getObjectByName('road') as THREE.Mesh;
  tagImportedMaterial(road.material as THREE.Material, {
    properties: { albedo_color: GLTF_ALBEDO },
    textures: {},
  });
}

function makeSynthesisedGlbScene(): TscnScene {
  return {
    ...INSTANTIABLE_SCENE,
    nodes: [
      {
        rawProperties: {},
        name: 'town',
        type: GLB_SCENE_ROOT_TYPE,
        children: [],
        properties: { glbPath: GLB_PATH } as Record<string, unknown>,
      },
    ],
    externalResources: [],
    internalResources: [],
  };
}

/** The instancing node, with one override child carrying only a material, or none without a ref. */
function makeTownNode(materialRef: string | undefined): TscnNode {
  return {
    rawProperties: {},
    name: 'town',
    type: 'Node3D',
    instance: 'ExtResource("glb_1")',
    children:
      materialRef === undefined
        ? []
        : [
            {
              name: 'road',
              type: 'Node',
              children: [],
              overridesExistingNode: true,
              rawProperties: { 'surface_material_override/0': materialRef },
              properties: { name: 'road' } as Record<string, unknown>,
            },
          ],
    properties: { name: 'town' } as Record<string, unknown>,
  };
}

async function render(loader: ResourceLoader, materialRef: string | undefined) {
  return ReactThreeTestRenderer.create(
    <SceneStack
      loader={loader}
      scene={{
        internalResources: [
          {
            id: 'Mat_road',
            type: 'StandardMaterial3D',
            data: { albedo_color: 'Color(0, 1, 0, 1)', roughness: '0.25' },
          },
          {
            id: 'Mat_missing_texture',
            type: 'StandardMaterial3D',
            data: {
              albedo_texture: 'ExtResource("tex_missing")',
              normal_enabled: 'true',
              normal_texture: 'ExtResource("tex_normal")',
            },
          },
        ],
        externalResources: [
          { id: 'glb_1', path: GLB_PATH, type: 'PackedScene' },
          { id: 'tres_1', path: TRES_PATH, type: 'Material' },
          { id: 'tex_missing', path: MISSING_TEXTURE_PATH, type: 'Texture2D' },
          { id: 'tex_normal', path: NORMAL_PATH, type: 'Texture2D' },
        ],
      }}
    >
      <NodeDispatcher nodes={[makeTownNode(materialRef)]} />
    </SceneStack>
  );
}

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

function roadMesh(renderer: Renderer): THREE.Mesh {
  const mesh = renderer.scene.findAllByType('Mesh').find((m) => m.instance.name === 'road');
  expect(mesh, 'the GLB road mesh should be rendered').toBeDefined();
  return mesh!.instance as THREE.Mesh;
}

/** The road's material, once the translator draws it. */
async function translatedRoad(renderer: Renderer): Promise<THREE.Material> {
  return (await untilTranslated(roadMesh(renderer))).material as THREE.Material;
}

function seeded(importPath?: string) {
  const fake = createFakeResourceLoader();
  fake.scenes.seed(GLB_PATH, makeSynthesisedGlbScene());
  seedGlb(fake, importPath);
  return fake;
}

const RED_TRES =
  '[gd_resource type="StandardMaterial3D" format=3]\n\n[resource]\nalbedo_color = Color(1, 0, 0, 1)\n';

describe('GLBSceneRoot — surface_material_override on a GLB-internal mesh', () => {
  it('applies a material that arrived as an ExtResource .tres', async () => {
    const fake = seeded();
    fake.resources.seed(
      TRES_PATH,
      parseTresFile(
        '[gd_resource type="StandardMaterial3D" format=3]\n\n[resource]\nalbedo_color = Color(1, 0, 0, 1)\n'
      )
    );

    const renderer = await render(fake.loader, 'ExtResource("tres_1")');
    expect(albedoHex(await translatedRoad(renderer))).toBe('ff0000');
  });

  it('applies a material that arrived as a [sub_resource] of the scene', async () => {
    const renderer = await render(seeded().loader, 'SubResource("Mat_road")');

    const material = await translatedRoad(renderer);
    // A dropped override leaves the glTF's own material, which looks deliberately authored.
    expect(albedoHex(material)).toBe('00ff00');
    expect(uniformScalar(material, 'roughness')).toBeCloseTo(0.25, 5);
  });

  it('draws nothing while a .tres override still loads', async () => {
    const renderer = await render(seeded().loader, 'ExtResource("tres_1")');
    expect(roadMesh(renderer).material).toMatchObject({ visible: false });
  });

  it('draws the magenta placeholder when the override names a texture that cannot load', async () => {
    const fake = seeded();
    fake.textures.seed(MISSING_TEXTURE_PATH, null);
    fake.textures.seed(NORMAL_PATH, new THREE.DataTexture(new Uint8Array(4), 1, 1));

    const renderer = await render(fake.loader, 'SubResource("Mat_missing_texture")');
    expect(albedoHex(await translatedRoad(renderer))).toBe(MAGENTA_HEX);
  });

  it("draws nothing until the override's other textures arrive, then the placeholder", async () => {
    const fake = seeded();
    fake.textures.seed(MISSING_TEXTURE_PATH, null);
    const renderer = await render(fake.loader, 'SubResource("Mat_missing_texture")');
    expect(roadMesh(renderer).material).toMatchObject({ visible: false });

    await ReactThreeTestRenderer.act(async () =>
      fake.textures._resolve(NORMAL_PATH, new THREE.DataTexture(new Uint8Array(4), 1, 1))
    );

    expect(albedoHex(await translatedRoad(renderer))).toBe(MAGENTA_HEX);
  });

  it('leaves the glTF material alone when the reference names nothing', async () => {
    const renderer = await render(seeded().loader, 'SubResource("Mat_absent")');
    expect(albedoHex(await translatedRoad(renderer))).toBe(GLTF_HEX);
  });
});

/**
 * An import sidecar's material remap: the processor tags the surface with its `.tres`, and the
 * scene root draws that material through the one material path.
 */
describe('GLBSceneRoot — import sidecar material remap', () => {
  it('draws the .tres the sidecar remaps a surface to', async () => {
    const fake = seeded(TRES_PATH);
    fake.resources.seed(TRES_PATH, parseTresFile(RED_TRES));

    const renderer = await render(fake.loader, undefined);
    expect(albedoHex(await translatedRoad(renderer))).toBe('ff0000');
  });

  it('draws nothing while the remapped .tres still loads', async () => {
    const renderer = await render(seeded(TRES_PATH).loader, undefined);
    expect(roadMesh(renderer).material).toMatchObject({ visible: false });
  });

  it('lets a surface_material_override win over the sidecar remap', async () => {
    const fake = seeded(TRES_PATH);
    fake.resources.seed(TRES_PATH, parseTresFile(RED_TRES));

    const renderer = await render(fake.loader, 'SubResource("Mat_road")');
    expect(albedoHex(await translatedRoad(renderer))).toBe('00ff00');
  });
});
