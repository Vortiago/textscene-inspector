/**
 * The GLB processor honours an Import sidecar's per-node `mesh_instance/layers`.
 *
 * `resource_importer_scene.cpp:1836` calls `set_layer_mask` on the imported mesh
 * instance, so the mask belongs to the asset and no scene mentions it. Decals read
 * it: Godot projects one only where `cull_mask & layers` is non-zero.
 */
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import * as THREE from 'three';
import * as logger from '@textscene/utils/logger';
import { FileEventBus } from '../FileEventBus';
import { ResourceEventBus } from '../ResourceEventBus';
import { createGLBProcessor } from './createGLBProcessor';
import { DependencyGraph } from '../dependencyGraph';
import { visualLayersOf } from '../../r3f/visualLayers';
import { nodesGlb } from '../formats/glb/testing/nodesGlb';

const GLTF_PATH = 'res://town/lamp/scene.gltf';
/**
 * The witness path, verbatim from the vendored sidecar: a space, which Godot keeps and three
 * replaces, and the full chain the Sketchfab export really carries.
 */
const NODE_PATH = 'Sketchfab_model/root/GLTF_SceneRootNode/Lowpoly lamp_105/Object_4';

const SIDECAR = `[remap]

importer="scene"

[params]

nodes/root_scale=1.0
_subresources={
"nodes": {
"PATH:${NODE_PATH}": {
"mesh_instance/layers": 2
}
}
}
`;

/**
 * The vendored lamp's node chain, leaf-mesh included, under a named scene: the scene
 * name is what a first-segment lookup that admitted the root could latch onto.
 */
function nestedGltf(leafName: string): ArrayBuffer {
  const gltf = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ name: 'Sketchfab_Scene', nodes: [0] }],
    nodes: [
      { name: 'Sketchfab_model', children: [1] },
      { name: 'root', children: [2] },
      { name: 'GLTF_SceneRootNode', children: [3] },
      { name: 'Lowpoly lamp_105', children: [4] },
      { name: leafName, mesh: 0 },
    ],
    meshes: [{ name: 'lamp', primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
    ],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 36 }],
    buffers: [
      {
        byteLength: 36,
        uri: 'data:application/octet-stream;base64,AAAAAAAAAAAAAAAAAACAPwAAAAAAAAAAAAAAAAAAgD8AAAAA',
      },
    ],
  };
  return new TextEncoder().encode(JSON.stringify(gltf)).buffer as ArrayBuffer;
}

async function loadWith(
  files: Record<string, string>,
  leafName = 'Object_4',
  asset = nestedGltf(leafName)
): Promise<THREE.Object3D> {
  const fileEventBus = new FileEventBus({
    loadResource: vi.fn(async (path: string) => (path === GLTF_PATH ? asset : (files[path] ?? null))),
  });
  const eventBus = new ResourceEventBus();
  const processor = createGLBProcessor(fileEventBus, eventBus, new DependencyGraph());
  const loaded = eventBus.once<THREE.Object3D>('glb', 'loaded', GLTF_PATH, 5000);
  processor.request(GLTF_PATH);
  return loaded;
}

function theMesh(root: THREE.Object3D): THREE.Object3D {
  let found: THREE.Object3D | undefined;
  root.traverse((node) => {
    if ((node as THREE.Mesh).isMesh) found = node;
  });
  return found!;
}

describe('createGLBProcessor — import sidecar node layers', () => {
  it('stamps the sidecar mask on the node its path names', async () => {
    const root = await loadWith({ [`${GLTF_PATH}.import`]: SIDECAR });
    expect(visualLayersOf(theMesh(root))).toBe(2);
  });

  it('matches the name Godot gives a node, not the one three gives it', async () => {
    // Godot imports `Object.4` as `Object_4`, and three loads it as `Object4`.
    const root = await loadWith({ [`${GLTF_PATH}.import`]: SIDECAR }, 'Object.4');
    expect(visualLayersOf(theMesh(root))).toBe(2);
  });

  it("names the nodes by the sidecar's naming version", async () => {
    // Before 4.2 the importer takes an unnamed mesh's fallback twice, so it is `Mesh2`.
    const sidecar = SIDECAR.replace('Object_4"', 'Mesh2"').replace(
      '[params]\n',
      '[params]\n\ngltf/naming_version=0'
    );
    const root = await loadWith({ [`${GLTF_PATH}.import`]: sidecar }, '');
    expect(visualLayersOf(theMesh(root))).toBe(2);
  });

  it("leaves Godot's default when no sidecar exists", async () => {
    expect(visualLayersOf(theMesh(await loadWith({})))).toBe(1);
  });

  it("leaves Godot's default when the path matches no node", async () => {
    const root = await loadWith({
      [`${GLTF_PATH}.import`]: SIDECAR.replace('Object_4"', 'Object_9"'),
    });
    expect(visualLayersOf(theMesh(root))).toBe(1);
  });

  it('stamps the mesh of a node that holds a camera too', async () => {
    const asset = nodesGlb([{ name: 'Viewer', mesh: 0, camera: 0 }], {
      cameras: [{ type: 'perspective', perspective: { yfov: 1, znear: 0.1 } }],
    });
    const root = await loadWith({ [`${GLTF_PATH}.import`]: SIDECAR.replace(NODE_PATH, 'Viewer') }, '', asset);
    expect(visualLayersOf(theMesh(root))).toBe(2);
  });

  it('warns of a path that names a node with no mesh', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    onTestFinished(() => warn.mockRestore());
    await loadWith({ [`${GLTF_PATH}.import`]: SIDECAR.replace('/Object_4"', '"') });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("Lowpoly lamp_105' names no mesh"));
  });

  describe('in a skinned glTF', () => {
    /** Armature holds the joint Hip and the skinned mesh Body, which Godot moves under the Skeleton3D. */
    const RIG = nodesGlb(
      [{ name: 'Armature', children: [1, 2] }, { name: 'Hip' }, { name: 'Body', mesh: 0, skin: 0 }],
      { skins: [{ joints: [1] }] }
    );
    const sidecarFor = (nodePath: string) => SIDECAR.replace(NODE_PATH, nodePath);

    it("crosses a level Godot's importer synthesised and three's did not", async () => {
      const root = await loadWith(
        { [`${GLTF_PATH}.import`]: sidecarFor('Armature/Skeleton3D/Body') },
        '',
        RIG
      );
      expect(visualLayersOf(theMesh(root))).toBe(2);
    });

    it('leaves the default for the place the glTF holds a mesh Godot moved', async () => {
      const root = await loadWith({ [`${GLTF_PATH}.import`]: sidecarFor('Armature/Body') }, '', RIG);
      expect(visualLayersOf(theMesh(root))).toBe(1);
    });
  });
});
