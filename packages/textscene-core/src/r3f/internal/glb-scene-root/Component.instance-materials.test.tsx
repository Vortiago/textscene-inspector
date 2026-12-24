/**
 * `material_override` and `material_overlay` on a mesh inside an instanced GLB, which Godot
 * imports as a MeshInstance3D: the override draws every surface in place of its material, and the
 * overlay draws every surface again (`render_forward_clustered.cpp:4206`, `:4228-4241`).
 */
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { subResource } from '../../../testing/subResource';
import type { TscnInternalResource, TscnNode } from '../../../parser/types';
import { NodeDispatcher } from '../../NodeDispatcher';
import { SceneStack } from '../../testing/SceneStack';
import { settleLoads } from '../../testing/settleLoads';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import type { ResourceLoader } from '../../../resources/ResourceLoader';
import { tagImportedMaterial } from '../../../resources/formats/glb/importedMaterials';
import { tagAsLoadedGlb } from '../../../resources/formats/glb/testing/loadedGlbTags';
import { BoundNodeMaterial } from '../../../shaders/uniforms/boundMaterial';
import { albedoHex } from '../../../nodes/3d/testing/surfaceUniforms';
import '../../nodes/index';
import { synthesiseGLBScene } from '../../../resources/glbRoot';
import { drawPlaceOf, godotSurfaceIndexOf } from '../../../shaders/pipeline/drawPlace';
import { drawSortDepth } from '../../../shaders/pipeline/drawDepth';
import { RepeatView } from '../../../shaders/pipeline/repeats/surfaceRepeat';
import { surfaceAtlasInputs } from '../../spatialShader/spatialSurface';
import { worldVertex } from './glbGraph.testkit';

const GLB_PATH = 'res://assets/town.glb';
/** The first load imports the translator, which takes seconds on a cold module cache. */
const TRANSLATOR_LOAD_TIMEOUT_MS = 20_000;
/** The glTF's own material: what draws where no override stands. */
const GLTF_COLOR = 0x123456;
const GLTF_ALBEDO = 'Color(0.070588, 0.203922, 0.337255, 1)';

const INTERNALS = [
  subResource('StandardMaterial3D', 'Mat_red', { albedo_color: 'Color(1, 0, 0, 1)' }),
  subResource('StandardMaterial3D', 'Mat_green', { albedo_color: 'Color(0, 1, 0, 1)' }),
  subResource('StandardMaterial3D', 'Mat_blue_alpha', {
    albedo_color: 'Color(0, 0, 1, 0.5)',
    transparency: '1',
  }),
  subResource('StandardMaterial3D', 'Mat_yellow_alpha_linked', {
    albedo_color: 'Color(1, 1, 0, 0.5)',
    transparency: '1',
    next_pass: 'SubResource("Mat_blue_alpha")',
  }),
  subResource('StandardMaterial3D', 'Mat_stencil_reader', {
    albedo_color: 'Color(0, 1, 1, 1)',
    stencil_mode: '3',
    stencil_flags: '1',
    stencil_compare: '5',
  }),
] as TscnInternalResource[];

function glbWithRoad(): THREE.Object3D {
  const root = new THREE.Group();
  root.name = 'Scene';
  const road = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: GLTF_COLOR })
  );
  road.name = 'road';
  root.add(road);
  return root;
}

/** Builds one primitive of the road, with any bone of it under `root`. */
type PrimitiveBuilder = (root: THREE.Object3D) => THREE.Mesh;

/** A road of two primitives, which arrives as a Group that holds the mesh `primitiveOf` builds for each. */
function glbWithTwoPrimitiveRoad(primitiveOf: PrimitiveBuilder): THREE.Object3D {
  const root = new THREE.Group();
  root.name = 'Scene';
  const road = new THREE.Group();
  road.name = 'road';
  const primitives = ['road_1', 'road_2'].map((name) => {
    const primitive = primitiveOf(root);
    primitive.name = name;
    road.add(primitive);
    return primitive;
  });
  root.add(road);
  tagAsLoadedGlb(root, { primitives });
  return root;
}

function boxPrimitive(): THREE.Mesh {
  return new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: GLTF_COLOR })
  );
}

/** A box on one bone under `root`, bound attached as GLTFLoader binds each primitive. */
function skinnedPrimitive(root: THREE.Object3D): THREE.SkinnedMesh {
  const { geometry, material } = boxPrimitive();
  const vertexCount = geometry.getAttribute('position').count;
  const firstBoneAlone = Array.from({ length: vertexCount }, () => [1, 0, 0, 0]).flat();
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(vertexCount * 4, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(firstBoneAlone, 4));
  const mesh = new THREE.SkinnedMesh(geometry, material);
  const bone = new THREE.Bone();
  root.add(bone);
  mesh.bind(new THREE.Skeleton([bone]), new THREE.Matrix4());
  return mesh;
}

/** Seeds `glb` as the GLB file, its meshes importing as a StandardMaterial3D of the glTF's colour. */
function seedGlb(fake: ReturnType<typeof createFakeResourceLoader>, glb: THREE.Object3D): void {
  fake.glbMeshes.seed(GLB_PATH, glb);
  glb.traverse((object) => {
    if (object instanceof THREE.Mesh)
      tagImportedMaterial(object.material, { properties: { albedo_color: GLTF_ALBEDO }, textures: {} });
  });
}

const GLB_SCENE = synthesiseGLBScene(GLB_PATH);

/** The instancing node, with one override of the GLB's road that sets `rawProperties`. */
function townWithRoad(rawProperties: Record<string, string>): TscnNode {
  return {
    rawProperties: {},
    name: 'town',
    type: 'Node3D',
    instance: 'ExtResource("glb_1")',
    children: [
      {
        name: 'road',
        type: 'Node',
        children: [],
        overridesExistingNode: true,
        rawProperties,
        properties: { name: 'road' } as Record<string, unknown>,
      },
    ],
    properties: { name: 'town' } as Record<string, unknown>,
  };
}

/** The GLB road mesh and every extra draw it holds, each once it draws. */
async function roadDraws(rawProperties: Record<string, string>): Promise<THREE.Mesh[]> {
  const expectedDraws = 'material_overlay' in rawProperties ? 2 : 1;
  const fake = createFakeResourceLoader();
  fake.scenes.seed(GLB_PATH, GLB_SCENE);
  seedGlb(fake, glbWithRoad());
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack
      loader={fake.loader}
      scene={{
        internalResources: INTERNALS,
        externalResources: [{ id: 'glb_1', path: GLB_PATH, type: 'PackedScene' }],
      }}
    >
      <NodeDispatcher nodes={[townWithRoad(rawProperties)]} />
    </SceneStack>
  );
  const draws = () => {
    const road = renderer.scene.findAllByType('Mesh').find((mesh) => mesh.instance.name === 'road')!
      .instance as THREE.Mesh;
    const beside = road.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh);
    return [road, ...beside];
  };
  await vi.waitFor(
    async () => {
      await settleLoads();
      expect(draws()).toHaveLength(expectedDraws);
      expect(draws().every((mesh) => mesh.material instanceof BoundNodeMaterial)).toBe(true);
    },
    { timeout: TRANSLATOR_LOAD_TIMEOUT_MS }
  );
  return draws();
}

/** Waits until the meshes under `road`, in surface order or sorted, draw the `expected` albedos. */
async function expectAlbedosUnder(road: THREE.Object3D, expected: readonly number[], isSorted = false) {
  const albedos = () => {
    const drawn = (road.getObjectsByProperty('isMesh', true) as THREE.Mesh[]).map((mesh) =>
      mesh.material instanceof BoundNodeMaterial ? albedoOf(mesh) : undefined
    );
    return isSorted ? drawn.sort((a, b) => (a ?? -1) - (b ?? -1)) : drawn;
  };
  await vi.waitFor(
    async () => {
      await settleLoads();
      expect(albedos()).toEqual(expected);
    },
    { timeout: TRANSLATOR_LOAD_TIMEOUT_MS }
  );
}

/** The GLB with the two-primitive road, seeded in a loader. */
function twoPrimitiveRoadLoader(primitiveOf: PrimitiveBuilder = boxPrimitive) {
  const fake = createFakeResourceLoader();
  fake.scenes.seed(GLB_PATH, GLB_SCENE);
  seedGlb(fake, glbWithTwoPrimitiveRoad(primitiveOf));
  return fake.loader;
}

function townStack(loader: ResourceLoader, rawProperties: Record<string, string>) {
  return (
    <SceneStack
      loader={loader}
      scene={{
        internalResources: INTERNALS,
        externalResources: [{ id: 'glb_1', path: GLB_PATH, type: 'PackedScene' }],
      }}
    >
      <NodeDispatcher nodes={[townWithRoad(rawProperties)]} />
    </SceneStack>
  );
}

function roadOf(renderer: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>): THREE.Group {
  return renderer.scene.findAll((node) => node.instance.name === 'road')[0]!.instance as THREE.Group;
}

/** After the override of the two-primitive road moves from red to green, with an overlay beside each. */
async function expectAlbedosAfterOverrideChange(expected: readonly number[]): Promise<void> {
  const loader = twoPrimitiveRoadLoader();
  const stack = (override: string) =>
    townStack(loader, {
      material_override: `SubResource("${override}")`,
      material_overlay: 'SubResource("Mat_blue_alpha")',
    });
  const renderer = await ReactThreeTestRenderer.create(stack('Mat_red'));
  await renderer.update(stack('Mat_green'));
  await expectAlbedosUnder(roadOf(renderer), expected, true);
}

/** The albedo of each primitive of the two-primitive road, in surface order. */
async function expectPrimitiveAlbedos(rawProperties: Record<string, string>, expected: readonly number[]) {
  const renderer = await ReactThreeTestRenderer.create(townStack(twoPrimitiveRoadLoader(), rawProperties));
  await expectAlbedosUnder(roadOf(renderer), expected);
}

function albedoOf(mesh: THREE.Mesh): number {
  return parseInt(albedoHex(mesh.material as THREE.Material), 16);
}

describe('GLBSceneRoot: instance materials on a GLB mesh', () => {
  it('draws material_override in place of the glTF material', async () => {
    const [road, ...beside] = await roadDraws({ material_override: 'SubResource("Mat_red")' });

    expect(albedoOf(road!)).toBe(0xff0000);
    expect(beside).toEqual([]);
  });

  it('takes material_override in front of surface_material_override/0', async () => {
    const [road] = await roadDraws({
      'surface_material_override/0': 'SubResource("Mat_green")',
      material_override: 'SubResource("Mat_red")',
    });

    expect(albedoOf(road!)).toBe(0xff0000);
  });

  it('puts surface_material_override/N on surface N alone', async () => {
    await expectPrimitiveAlbedos({ 'surface_material_override/1': 'SubResource("Mat_green")' }, [
      GLTF_COLOR,
      0x00ff00,
    ]);
  });

  it('puts each surface override on its own surface', async () => {
    await expectPrimitiveAlbedos(
      {
        'surface_material_override/0': 'SubResource("Mat_red")',
        'surface_material_override/1': 'SubResource("Mat_green")',
      },
      [0xff0000, 0x00ff00]
    );
  });

  it('keeps the surface override where material_override is null', async () => {
    const [road] = await roadDraws({
      'surface_material_override/0': 'SubResource("Mat_green")',
      material_override: 'null',
    });

    expect(albedoOf(road!)).toBe(0x00ff00);
  });

  it('draws material_overlay as one more draw of the road, over its own material', async () => {
    const [road, overlay, ...rest] = await roadDraws({ material_overlay: 'SubResource("Mat_blue_alpha")' });

    expect(albedoOf(road!)).toBe(GLTF_COLOR);
    expect(albedoOf(overlay!)).toBe(0x0000ff);
    expect(overlay!.geometry).toBe(road!.geometry);
    expect(rest).toEqual([]);
  });

  it('places an alpha-pass overlay a pass past its surface, which the alpha pass draws first', async () => {
    const [road, overlay] = await roadDraws({
      material_override: 'SubResource("Mat_blue_alpha")',
      material_overlay: 'SubResource("Mat_blue_alpha")',
    });

    expect(drawPlaceOf(overlay!).pass).toBeGreaterThan(drawPlaceOf(road!).pass);
  });

  it('draws an overlay that reads the stencil, as every other leaf draws its overlay', async () => {
    const [, overlay] = await roadDraws({ material_overlay: 'SubResource("Mat_stencil_reader")' });

    expect(albedoOf(overlay!)).toBe(0x00ffff);
  });

  it('leaves an overlay outside the alpha pass at the order of the surface', async () => {
    const [road, overlay] = await roadDraws({ material_overlay: 'SubResource("Mat_green")' });

    expect(overlay!.renderOrder).toBe(road!.renderOrder);
  });

  it('draws the overlay over the override too', async () => {
    const [road, overlay] = await roadDraws({
      material_override: 'SubResource("Mat_red")',
      material_overlay: 'SubResource("Mat_blue_alpha")',
    });

    expect([albedoOf(road!), albedoOf(overlay!)]).toEqual([0xff0000, 0x0000ff]);
  });

  it("places a next_pass link at its surface's index, as the surface's own draw", async () => {
    const overrides = { 'surface_material_override/1': 'SubResource("Mat_yellow_alpha_linked")' };
    const renderer = await ReactThreeTestRenderer.create(townStack(twoPrimitiveRoadLoader(), overrides));
    const second = roadOf(renderer).getObjectByName('road_2')!;
    await expectAlbedosUnder(second, [0xffff00, 0x0000ff]);

    const draws = second.getObjectsByProperty('isMesh', true);
    expect(draws.map((draw) => godotSurfaceIndexOf(draw, null))).toEqual([1, 1]);
  });

  it.each(['rigid', 'skinned'])(
    'sorts a %s primitive and its overlay by both primitives after bone edits',
    async (kind) => {
      let first = true;
      const loader = twoPrimitiveRoadLoader((root) => {
        const rigid = first && kind === 'rigid';
        first = false;
        return rigid ? boxPrimitive() : skinnedPrimitive(root);
      });
      const renderer = await ReactThreeTestRenderer.create(
        townStack(loader, {
          material_overlay: 'SubResource("Mat_blue_alpha")',
        })
      );
      const road = roadOf(renderer);
      const near = road.getObjectByName('road_1') as THREE.Mesh;
      const far = road.getObjectByName('road_2') as THREE.SkinnedMesh;
      await vi.waitFor(async () => {
        await settleLoads();
        expect(near.children).toHaveLength(1);
      });
      const overlay = near.children[0] as THREE.Mesh;
      const view = new RepeatView();
      view.lookThrough(new THREE.PerspectiveCamera());
      for (const distance of [12, 8]) {
        far.skeleton.bones[0]!.position.z = -distance;
        renderer.scene.instance.updateMatrixWorld(true);
        // Read just one part and its pass. The camera can leave the moving primitive out of its list.
        for (const draw of [near, overlay]) {
          expect(drawSortDepth(draw, draw.geometry, view)).toBeCloseTo(distance / 2);
          const bounds = surfaceAtlasInputs.bounds(draw)!;
          expect(bounds.min.z).toBeCloseTo(-distance - 0.5);
          expect(bounds.max.z).toBeCloseTo(0.5);
        }
      }
    }
  );

  it.each([
    ['overlay', 'material_overlay', 'Mat_blue_alpha'],
    ['next_pass link', 'surface_material_override/0', 'Mat_yellow_alpha_linked'],
  ])('draws the %s of a skinned primitive where the primitive draws', async (_pass, property, material) => {
    const stack = townStack(twoPrimitiveRoadLoader(skinnedPrimitive), {
      [property]: `SubResource("${material}")`,
    });
    const renderer = await ReactThreeTestRenderer.create(stack);
    const firstPrimitive = roadOf(renderer).children[0]!;
    await vi.waitFor(async () => {
      await settleLoads();
      expect(firstPrimitive.children).toHaveLength(1);
    });
    renderer.scene.instance.position.set(3, 0, 0);
    renderer.scene.instance.updateMatrixWorld(true);

    const [primitive, pass] = [firstPrimitive, firstPrimitive.children[0]] as THREE.SkinnedMesh[];
    expect(worldVertex(pass!, 0)).toEqual(worldVertex(primitive!, 0));
  });

  it('keeps the overlay on its own draws when the override of a road of two primitives changes', async () => {
    await expectAlbedosAfterOverrideChange([0x0000ff, 0x0000ff, 0x00ff00, 0x00ff00]);
  });
});
