import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ANIM_MIN_LENGTH } from '../../../godot/scene/animation';
import { createGLBMesh } from './glbProcessing';
import {
  dropUnimportedContent,
  godotNodeName,
  isGodotSceneRoot,
  isImportedRootVisible,
  tagGodotNodes,
} from './godotNodes';
import { isMeshInstance, tagMeshInstances } from './meshInstances';
import { nodesGlb } from './testing/nodesGlb';
import { NO_SIDECAR } from './testing/noSidecar';

describe('dropUnimportedContent', () => {
  /** Body is glTF node 0 with a mesh, and Gem below it is glTF node 1 with one. */
  function bodyAndGem() {
    const [body, gem] = [new THREE.Mesh(), new THREE.Mesh()];
    body.name = 'Body';
    body.position.set(1, 2, 3);
    body.add(gem);
    const associations = new Map([
      [body, { nodes: 0, meshes: 0 }],
      [gem, { nodes: 1, meshes: 0 }],
    ]);
    return { body, gem, associations };
  }

  function tagged(root: THREE.Object3D, associations: Map<THREE.Mesh, { nodes: number; meshes: number }>) {
    tagMeshInstances(root, associations);
    tagGodotNodes(root, associations, {
      nodes: [{ name: 'Body' }, { name: 'Gem' }],
      scene: [],
      isRootVisible: false,
    });
    return root;
  }

  const gemAlone = { contentClasses: new Map([[1, 'MeshInstance3D']]) };

  it('takes a mesh the scene holds no node for out of the tree', () => {
    const { body, gem, associations } = bodyAndGem();
    body.remove(gem);
    const root = tagged(new THREE.Group().add(body), associations);
    expect(dropUnimportedContent(root, associations, gemAlone)).toBe(root);
    expect(root.children).toHaveLength(0);
  });

  it('leaves an empty node with the children of such a mesh at its place', () => {
    const { body, gem, associations } = bodyAndGem();
    const root = tagged(new THREE.Group().add(body), associations);
    dropUnimportedContent(root, associations, gemAlone);
    const placeholder = root.children[0]!;
    expect(isMeshInstance(placeholder)).toBe(false);
    expect(godotNodeName(placeholder)).toBe('Body');
    expect(placeholder.position.toArray()).toEqual([1, 2, 3]);
    expect(gem.parent).toBe(placeholder);
  });

  it('gives what a root mesh holds of the import to its replacement', () => {
    const { body, associations } = bodyAndGem();
    const clip = new THREE.AnimationClip('idle');
    body.animations = [clip];
    const root = dropUnimportedContent(tagged(body, associations), associations, gemAlone);
    expect(root).not.toBe(body);
    expect(isGodotSceneRoot(root)).toBe(true);
    expect(isImportedRootVisible(root)).toBe(false);
    expect(root.animations[0]).toBe(clip);
  });

  it('drops the skinned mesh of a skeleton that the loaded scene leaves out', async () => {
    const glb = nodesGlb([{ name: 'Body', mesh: 0, skin: 0 }, { name: 'Hip' }], {
      scenes: [{ nodes: [0] }],
      skins: [{ joints: [1] }],
    });
    expect((await createGLBMesh(glb, NO_SIDECAR)).children).toHaveLength(0);
  });

  it('keeps the mesh alone of a node that names a camera and a light too', async () => {
    const extensions = { KHR_lights_punctual: { light: 0 } };
    const glb = nodesGlb([{ name: 'Lamp', mesh: 0, camera: 0, extensions }], {
      cameras: [{ type: 'perspective', perspective: { yfov: 1, znear: 0.1 } }],
      extensionsUsed: ['KHR_lights_punctual'],
      extensions: { KHR_lights_punctual: { lights: [{ type: 'point' }] } },
    });
    const lamp = (await createGLBMesh(glb, NO_SIDECAR)).getObjectByName('Lamp');
    expect(lamp?.children.map(isMeshInstance)).toEqual([true]);
  });
});

// gltf_document.cpp:5463-5464
describe('a clip of a glTF with a node outside the loaded scene', () => {
  const [INPUT_AT_0_AND_1, INPUT_AT_0, VALUES] = [1, 2, 3];
  const channel = (sampler: number, node: number) => ({ sampler, target: { node, path: 'translation' } });

  /** The scene lists `Body`, node 0, and not `Door`, node 1. Sampler 0 ends at 0 s, sampler 1 at 1 s. */
  async function clipOf(channels: ReturnType<typeof channel>[], extra = {}, namingVersion = 2) {
    const floats = (byteOffset: number, count: number, type: string) => ({
      bufferView: 0,
      byteOffset,
      componentType: 5126,
      count,
      type,
    });
    const samplers = [INPUT_AT_0, INPUT_AT_0_AND_1].map((input) => ({ input, output: VALUES }));
    const glb = nodesGlb([{ name: 'Body', mesh: 0 }, { name: 'Door' }], {
      scenes: [{ nodes: [0] }],
      accessors: [
        { ...floats(0, 3, 'VEC3'), min: [0, 0, 0], max: [1, 1, 0] },
        floats(8, 2, 'SCALAR'),
        floats(8, 1, 'SCALAR'),
        floats(0, 2, 'VEC3'),
      ],
      animations: [{ name: 'move', channels, samplers }],
      ...extra,
    });
    const importOptions = { ...NO_SIDECAR.importOptions, namingVersion };
    return (await createGLBMesh(glb, { ...NO_SIDECAR, importOptions })).animations[0]!;
  }

  it('drops the track of that node', async () => {
    const { tracks } = await clipOf([channel(0, 0), channel(1, 1)]);
    expect(tracks.map(({ name }) => name)).toEqual(['Body.position']);
  });

  it('ends at the last key of a node that the scene holds', async () => {
    expect((await clipOf([channel(0, 0), channel(1, 1)])).duration).toBe(ANIM_MIN_LENGTH);
    expect((await clipOf([channel(1, 0), channel(0, 1)])).duration).toBe(1);
  });

  // skin_tool.cpp:649
  it('ends at the last key of a bone outside the scene, whose track it drops', async () => {
    const { tracks, duration } = await clipOf([channel(0, 0), channel(1, 1)], { skins: [{ joints: [1] }] });
    expect([tracks.map(({ name }) => name), duration]).toEqual([['Body.position'], 1]);
  });

  it('keeps the track of that node in the scene that Godot 4.4 imports', async () => {
    const { tracks, duration } = await clipOf([channel(0, 0), channel(1, 1)], {}, 1);
    expect([tracks.map(({ name }) => name), duration]).toEqual([['Body.position', 'Door.position'], 1]);
  });

  it('stays, with no track, where each of its nodes is outside the scene (edge case)', async () => {
    const clip = await clipOf([channel(1, 1)]);
    expect([clip.name, clip.tracks]).toEqual(['move', []]);
  });
});
