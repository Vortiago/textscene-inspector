/**
 * GLB processing helpers. `Object3D.clone(true)` copies the hierarchy but not
 * materials, so `cloneWithMaterials` must clone them or a change bleeds between instances.
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { cloneWithMaterials, createGLBMesh, disposeClonedMaterials } from './glbProcessing';
// Statically, so the identity check below is immune to the `vi.resetModules()` calls in
// this file: a dynamic import after a reset yields a fresh instance.
import * as processingShim from '../../processing/glbProcessing';
import { importedProperties } from './importedMaterials';
import { glbOfChunks, jsonChunk, triangleGlb } from './testing/triangleGlb';
import { NO_SIDECAR } from './testing/noSidecar';
import { GLTF_MODE_LINES } from '../../../godot/import/gltf';
import { DEFAULT_TEXTURE_IMPORT } from '../../../godot/import/textureImport';
import { decodeImagesOnPage } from '../image/pageImageDecoder';
import { nodesGlb } from './testing/nodesGlb';
import { castsFrom } from '../../../r3f/testing/threePasses';
import { blendShapesGlb } from './testing/blendShapesGlb';
import { importedBlendShapeIndices } from './meshInstances';
import { selfContainedGlb } from './gltfResources';

/**
 * Locate a repo-relative asset by walking up from cwd. The cwd differs between a
 * `--filter` run (package dir) and a recursive `pnpm test` run.
 */
function findRepoAsset(relative: string): string {
  let dir = process.cwd();
  // Walk up to the filesystem root (where dirname is a fixed point).
  for (let parent = dirname(dir); parent !== dir; dir = parent, parent = dirname(dir)) {
    const candidate = resolve(dir, relative);
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`Asset not found walking up from ${process.cwd()}: ${relative}`);
}

describe('the lazily loaded GLTFLoader', () => {
  it('lets a fresh module clone before it builds any mesh', async () => {
    vi.resetModules();
    const fresh = await import('./glbProcessing');
    const mesh = new THREE.Object3D();

    expect(fresh.cloneWithMaterials(mesh)).not.toBe(mesh);
  });

  it('does not cache a failed module load: the next mesh retries and succeeds', async () => {
    vi.resetModules();
    vi.doMock('three/addons/loaders/GLTFLoader.js', () => {
      throw new Error('simulated chunk load failure');
    });
    try {
      const fresh = await import('./glbProcessing');
      // Vitest wraps a throwing mock factory in its own error message, so assert
      // only that the load rejects. The retry below is the contract.
      await expect(fresh.createGLBMesh(triangleGlb(), NO_SIDECAR)).rejects.toThrow();

      vi.doUnmock('three/addons/loaders/GLTFLoader.js');
      const mesh = await fresh.createGLBMesh(triangleGlb(), NO_SIDECAR);
      expect(fresh.cloneWithMaterials(mesh)).not.toBe(mesh);
    } finally {
      vi.doUnmock('three/addons/loaders/GLTFLoader.js');
    }
  });
});

describe('createGLBMesh', () => {
  it('surfaces a GLB’s embedded animation clips on the returned object', async () => {
    // This GLB carries Blender-exported clips, which a Godot import exposes on the
    // model's AnimationPlayer.
    const glbPath = findRepoAsset('scenes/demos/3d/platformer/player/player.glb');
    // A copy into this realm's Uint8Array, since a Node Buffer fails GLTFLoader's
    // `instanceof ArrayBuffer` under the vmThreads pool.
    const arrayBuffer = new Uint8Array(readFileSync(glbPath)).buffer;

    const object = await createGLBMesh(arrayBuffer, NO_SIDECAR);
    const names = object.animations.map((c) => c.name);

    expect(names).toEqual(expect.arrayContaining(['idle', 'run', 'jump', 'walk', 'falling']));
  });

  it("starts each blend shape at weight 0, not at the glTF mesh's default weight", async () => {
    const glbPath = findRepoAsset('scenes/fixtures/meshes/unit-morph-quad.glb');
    const root = await createGLBMesh(new Uint8Array(readFileSync(glbPath)).buffer, NO_SIDECAR);
    const weights: number[] = [];
    root.traverse((object) => weights.push(...((object as THREE.Mesh).morphTargetInfluences ?? [])));
    expect(weights).toEqual([0]);
  });
});

describe('createGLBMesh blend shape defaults', () => {
  it.each([{ meshWeights: [1] }, { nodeWeights: [0.5] }])('starts at zero with %j', async (options) => {
    const root = await createGLBMesh(blendShapesGlb(options), NO_SIDECAR);
    const mesh = root.getObjectByName('Quad') as THREE.Mesh;

    expect(mesh.morphTargetInfluences).toEqual([0]);
  });

  it('stores the authored name and the missing name’s fallback on the imported mesh', async () => {
    const root = await createGLBMesh(
      blendShapesGlb({ targetNames: ['lift', ''], targetCount: 2 }),
      NO_SIDECAR
    );
    const mesh = root.getObjectByName('Quad')!;

    expect(importedBlendShapeIndices(mesh)).toEqual({ lift: 0, morph_1: 1 });
  });

  it.each(['GLB', 'packed glTF'])('keeps file order in dictionary names from %s', async (format) => {
    const dictionary = '{"2":true,"1":false}';
    const marker = 'x'.repeat(dictionary.length - 2);
    const glb = blendShapesGlb({ targetNames: [marker] });
    const length = new DataView(glb).getUint32(12, true);
    const json = new Uint8Array(glb, 20, length);
    const encoder = new TextEncoder();
    const text = new TextDecoder().decode(json);
    const nameMarker = JSON.stringify(marker);
    json.set(encoder.encode(dictionary), text.indexOf(nameMarker));

    let source = glb;
    let buffered = glb;
    if (format === 'packed glTF') {
      const document = JSON.parse(text);
      document.buffers[0].uri = 'quad.bin';
      source = encoder.encode(JSON.stringify(document).replace(nameMarker, dictionary)).buffer;
      buffered = (await selfContainedGlb(source, async () => glb.slice(20 + length + 8))).glb;
    }
    const root = await createGLBMesh(buffered, { ...NO_SIDECAR, source });

    expect(importedBlendShapeIndices(root.getObjectByName('Quad')!)).toEqual({
      '{ "2"_ true, "1"_ false }': 0,
    });
  });
});

describe('createGLBMesh with GODOT_single_root', () => {
  const SINGLE_ROOT = { extensionsUsed: ['GODOT_single_root'] };

  it('makes glTF node 0 the root, at its own transform', async () => {
    const glb = nodesGlb(
      [
        { name: 'RootNode', translation: [1, 0, 0], children: [1] },
        { name: 'Child', mesh: 0 },
      ],
      SINGLE_ROOT
    );
    const root = await createGLBMesh(glb, NO_SIDECAR);
    expect([root.name, root.parent, root.position.x]).toEqual(['RootNode', null, 1]);
    expect(root.children.map((child) => child.name)).toEqual(['Child']);
  });

  it('refuses a file with no nodes, as Godot does', async () => {
    await expect(createGLBMesh(nodesGlb([], SINGLE_ROOT), NO_SIDECAR)).rejects.toThrow('has no nodes');
  });

  it('keeps every root under the scene without the extension', async () => {
    const root = await createGLBMesh(nodesGlb([{ name: 'A' }, { name: 'B' }]), NO_SIDECAR);
    expect(root.children.map((child) => child.name)).toEqual(['A', 'B']);
  });
});

describe('createGLBMesh lights', () => {
  const SUN = {
    extensionsUsed: ['KHR_lights_punctual'],
    extensions: { KHR_lights_punctual: { lights: [{ type: 'directional', intensity: 2 }] } },
  };

  it('holds a light at the three intensity of a Godot energy equal to its glTF intensity', async () => {
    const glb = nodesGlb([{ name: 'Sun', extensions: { KHR_lights_punctual: { light: 0 } } }], SUN);
    const lights: THREE.Light[] = [];
    (await createGLBMesh(glb, NO_SIDECAR)).traverse((object) => {
      if ((object as THREE.Light).isLight) lights.push(object as THREE.Light);
    });
    expect(lights.map((light) => light.intensity)).toEqual([2 * Math.PI]);
  });
});

describe('createGLBMesh surface materials', () => {
  async function importedMetallic(material?: Record<string, unknown>): Promise<string | undefined> {
    const object = await createGLBMesh(triangleGlb({ material }), NO_SIDECAR);
    const mesh = object.getObjectByProperty('isMesh', true) as THREE.Mesh;
    return importedProperties(mesh.material as THREE.Material)?.metallic;
  }

  it('gives a primitive with no material a non-metallic one, as Godot makes a new StandardMaterial3D', async () => {
    // `gltf_document.cpp:1929-1935`.
    expect(await importedMetallic()).toBeUndefined();
  });

  it("keeps a material's own metallic factor", async () => {
    expect(await importedMetallic({ pbrMetallicRoughness: { metallicFactor: 0.25 } })).toBe('0.25');
  });

  it('applies the glTF default metallic factor of 1 to a pbr block that names none (edge case)', async () => {
    expect(await importedMetallic({ pbrMetallicRoughness: {} })).toBe('1.0');
  });

  it('imports a line with the material of its primitive', async () => {
    const materials = [{}, { pbrMetallicRoughness: { metallicFactor: 0.25 } }];
    const glb = triangleGlb({ primitive: { mode: GLTF_MODE_LINES, material: 1 }, document: { materials } });
    const line = (await createGLBMesh(glb, NO_SIDECAR)).getObjectByProperty('isLine', true) as THREE.Line;

    expect(importedProperties(line.material as THREE.Material)?.metallic).toBe('0.25');
  });

  it('leaves the mipmaps off on an emissive map of a line whose import has none', async () => {
    using _load = vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation((_, onLoad) => {
      const texture = new THREE.Texture<HTMLImageElement>();
      onLoad?.(texture);
      return texture;
    });
    const withoutMipmaps = async () => ({
      source: 'RGBA8' as const,
      options: DEFAULT_TEXTURE_IMPORT,
      roughnessNormal: null,
    });
    const glb = triangleGlb({
      material: { emissiveTexture: { index: 0 } },
      primitive: { mode: GLTF_MODE_LINES },
      document: { textures: [{ source: 0 }], images: [{ bufferView: 0, mimeType: 'image/png' }] },
    });
    const root = await createGLBMesh(glb, { ...NO_SIDECAR, imageImport: withoutMipmaps });

    const { material } = root.getObjectByProperty('isLine', true) as THREE.Line;
    expect((material as THREE.MeshStandardMaterial).emissiveMap).toMatchObject({
      generateMipmaps: false,
      minFilter: THREE.LinearFilter,
    });
  });
});

describe('createGLBMesh with a URI the GLB names', () => {
  /** One triangle whose positions live in the buffer `uri` names. */
  function triangleNaming(uri: string): ArrayBuffer {
    return glbOfChunks([
      jsonChunk({
        asset: { version: '2.0' },
        scenes: [{ nodes: [0] }],
        scene: 0,
        nodes: [{ mesh: 0 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
        accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
        bufferViews: [{ buffer: 0, byteLength: 36 }],
        buffers: [{ uri, byteLength: 36 }],
      }),
    ]);
  }

  function texturedTriangle(imageUri: string): ArrayBuffer {
    return glbOfChunks([
      jsonChunk({
        asset: { version: '2.0' },
        scenes: [{ nodes: [0] }],
        scene: 0,
        nodes: [{ mesh: 0 }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
        materials: [{ pbrMetallicRoughness: { baseColorTexture: { index: 0 } } }],
        textures: [{ source: 0 }],
        images: [{ uri: imageUri }],
        accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3' }],
        bufferViews: [{ buffer: 0, byteLength: 36 }],
        buffers: [{ uri: positionsDataUri(), byteLength: 36 }],
      }),
    ]);
  }

  const positionsDataUri = () =>
    `data:application/octet-stream;base64,${Buffer.from(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]).buffer).toString('base64')}`;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reads a data URI', async () => {
    const object = await createGLBMesh(triangleNaming(positionsDataUri()), NO_SIDECAR);

    const mesh = object.getObjectByProperty('isMesh', true) as THREE.Mesh;
    expect(mesh.geometry.getAttribute('position').count).toBe(3);
  });

  it('refuses a remote URI without a fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    await expect(
      createGLBMesh(triangleNaming('https://attacker.example/beacon.bin'), NO_SIDECAR)
    ).rejects.toThrow('refuses https://attacker.example/beacon.bin');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('asks the page to decode no image URI a glTF does not carry, in a render worker', async () => {
    const onPage = vi.fn(() => Promise.reject(new Error('expected no page decode')));
    decodeImagesOnPage(onPage);
    try {
      await createGLBMesh(texturedTriangle('https://attacker.example/beacon.png'), NO_SIDECAR).catch(
        () => {}
      );
    } finally {
      decodeImagesOnPage(null);
    }
    expect(onPage).not.toHaveBeenCalled();
  });

  it('refuses a relative URI, which would resolve against the page', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    await expect(createGLBMesh(triangleNaming('tri.bin'), NO_SIDECAR)).rejects.toThrow('refuses tri.bin');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('cloneWithMaterials', () => {
  it('keeps a clip bound to a glTF node with no name', async () => {
    const triangle = { bufferView: 0, componentType: 5126, type: 'VEC3' };
    // The numbers of the triangle, 0 0 0 1 0 0, hold the times 0 and 1 and the positions x 0 and x 1.
    const times = { bufferView: 0, byteOffset: 8, componentType: 5126, count: 2, type: 'SCALAR' };
    const template = await createGLBMesh(
      nodesGlb([{ name: '' }], {
        accessors: [{ ...triangle, count: 3 }, times, { ...triangle, count: 2 }],
        animations: [
          {
            name: 'move',
            channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }],
            samplers: [{ input: 1, output: 2 }],
          },
        ],
      }),
      NO_SIDECAR
    );
    const clone = cloneWithMaterials(template);
    const mixer = new THREE.AnimationMixer(clone);
    mixer.clipAction(template.animations[0]!).play();
    mixer.update(0.5);
    expect(clone.children[0]!.position.x).toBeCloseTo(0.5, 6);
  });

  function makeSource(): {
    root: THREE.Group;
    meshSingle: THREE.Mesh;
    meshArray: THREE.Mesh;
  } {
    const root = new THREE.Group();
    root.name = 'root';

    const meshSingle = new THREE.Mesh(
      new THREE.BoxGeometry(),
      new THREE.MeshStandardMaterial({ color: 0xff0000 })
    );
    meshSingle.name = 'single';
    root.add(meshSingle);

    const nested = new THREE.Group();
    nested.name = 'nested';
    const meshArray = new THREE.Mesh(new THREE.BoxGeometry(), [
      new THREE.MeshBasicMaterial({ color: 0x00ff00 }),
      new THREE.MeshBasicMaterial({ color: 0x0000ff }),
    ]);
    meshArray.name = 'array';
    nested.add(meshArray);
    root.add(nested);

    return { root, meshSingle, meshArray };
  }

  function findMesh(root: THREE.Object3D, name: string): THREE.Mesh {
    const found = root.getObjectByName(name);
    if (!(found instanceof THREE.Mesh)) {
      throw new Error(`Expected Mesh named ${name}`);
    }
    return found;
  }

  it('clones the object graph: new instances at every level, structure preserved', () => {
    const { root, meshSingle, meshArray } = makeSource();
    const cloned = cloneWithMaterials(root);

    expect(cloned).not.toBe(root);
    expect(cloned.uuid).not.toBe(root.uuid);
    expect(cloned.children).toHaveLength(2);

    const clonedSingle = findMesh(cloned, 'single');
    const clonedArray = findMesh(cloned, 'array');
    expect(clonedSingle.uuid).not.toBe(meshSingle.uuid);
    expect(clonedArray.uuid).not.toBe(meshArray.uuid);
  });

  it('casts and receives shadows, as Godot’s import mounts each surface with cast_shadow ON', () => {
    const clonedSingle = findMesh(cloneWithMaterials(makeSource().root), 'single');
    expect(clonedSingle.castShadow).toBe(true);
    expect(clonedSingle.receiveShadow).toBe(true);
    expect(castsFrom(clonedSingle)).toBe(true);
  });

  it('clones single-material references (different uuid)', () => {
    const { root, meshSingle } = makeSource();
    const cloned = cloneWithMaterials(root);
    const clonedSingle = findMesh(cloned, 'single');

    const sourceMat = meshSingle.material as THREE.MeshStandardMaterial;
    const clonedMat = clonedSingle.material as THREE.MeshStandardMaterial;
    expect(clonedMat).not.toBe(sourceMat);
    expect(clonedMat.uuid).not.toBe(sourceMat.uuid);
  });

  it('mutating the clone single material leaves the source untouched', () => {
    const { root, meshSingle } = makeSource();
    const cloned = cloneWithMaterials(root);
    const clonedMat = findMesh(cloned, 'single').material as THREE.MeshStandardMaterial;

    clonedMat.color.set(0x123456);
    clonedMat.metalness = 0.9;

    const sourceMat = meshSingle.material as THREE.MeshStandardMaterial;
    expect(sourceMat.color.getHex()).toBe(0xff0000);
    expect(sourceMat.metalness).not.toBe(0.9);
  });

  it('clones material arrays element-wise into a new array', () => {
    const { root, meshArray } = makeSource();
    const cloned = cloneWithMaterials(root);
    const clonedArrayMesh = findMesh(cloned, 'array');

    const sourceMats = meshArray.material as THREE.MeshBasicMaterial[];
    const clonedMats = clonedArrayMesh.material as THREE.MeshBasicMaterial[];

    expect(Array.isArray(clonedMats)).toBe(true);
    expect(clonedMats).toHaveLength(2);
    expect(clonedMats).not.toBe(sourceMats);
    expect(clonedMats[0]!.uuid).not.toBe(sourceMats[0]!.uuid);
    expect(clonedMats[1]!.uuid).not.toBe(sourceMats[1]!.uuid);
  });

  it('mutating a clone array material leaves the source array untouched', () => {
    const { root, meshArray } = makeSource();
    const cloned = cloneWithMaterials(root);
    const clonedMats = findMesh(cloned, 'array').material as THREE.MeshBasicMaterial[];

    clonedMats[0]!.color.set(0xffffff);
    clonedMats[1]!.opacity = 0.1;

    const sourceMats = meshArray.material as THREE.MeshBasicMaterial[];
    expect(sourceMats[0]!.color.getHex()).toBe(0x00ff00);
    expect(sourceMats[1]!.opacity).toBe(1);
  });

  it('parenting the clone does not steal the source from its parent (single-parent rule)', () => {
    const { root } = makeSource();
    const parentA = new THREE.Group();
    const parentB = new THREE.Group();
    parentA.add(root);

    const cloned = cloneWithMaterials(root);
    parentB.add(cloned);

    expect(root.parent).toBe(parentA);
    expect(cloned.parent).toBe(parentB);
  });

  it('rebinds a SkinnedMesh to the cloned skeleton (not the source bones)', () => {
    // A plain Object3D.clone(true) leaves the cloned SkinnedMesh.skeleton
    // pointing at the source bones, so animating one instance deforms another
    // (or the template). A skeleton-aware clone rebinds to the cloned bones.
    const root = new THREE.Group();
    root.name = 'armature';
    const bone = new THREE.Bone();
    bone.name = 'b0';
    root.add(bone);
    const skinned = new THREE.SkinnedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    skinned.name = 'skin';
    root.add(skinned);
    skinned.bind(new THREE.Skeleton([bone]));

    const cloned = cloneWithMaterials(root);
    const clonedSkin = findMesh(cloned, 'skin') as THREE.SkinnedMesh;
    const clonedBone = cloned.getObjectByName('b0');

    expect(clonedSkin.skeleton.bones[0]).not.toBe(bone);
    expect(clonedSkin.skeleton.bones[0]).toBe(clonedBone);
  });

  it('carries GLB-embedded clips onto the clone (so a per-consumer clone stays animatable)', () => {
    const { root } = makeSource();
    const clip = new THREE.AnimationClip('idle', 1, [
      new THREE.VectorKeyframeTrack('single.position', [0, 1], [0, 0, 0, 0, 1, 0]),
    ]);
    root.animations = [clip];

    const cloned = cloneWithMaterials(root);

    // Clips are stateless (the mixer holds playback state) and bind by name. The clone
    // has the same node names, so it shares the clip reference.
    expect(cloned.animations).toContain(clip);
  });
});

describe('disposeClonedMaterials', () => {
  function findMesh(root: THREE.Object3D, name: string): THREE.Mesh {
    const found = root.getObjectByName(name);
    if (!(found instanceof THREE.Mesh)) {
      throw new Error(`Expected Mesh named ${name}`);
    }
    return found;
  }

  it('disposes a single-material mesh clone without touching its (shared) geometry', () => {
    const source = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    source.name = 'single';
    const clone = cloneWithMaterials(source);
    const clonedMesh = findMesh(clone, 'single');
    const materialSpy = vi.spyOn(clonedMesh.material as THREE.Material, 'dispose');
    const geometrySpy = vi.spyOn(clonedMesh.geometry, 'dispose');

    disposeClonedMaterials(clone);

    expect(materialSpy).toHaveBeenCalledTimes(1);
    expect(geometrySpy).not.toHaveBeenCalled();
  });

  it('disposes every material in a material-array mesh clone', () => {
    const source = new THREE.Mesh(new THREE.BoxGeometry(), [
      new THREE.MeshBasicMaterial(),
      new THREE.MeshBasicMaterial(),
    ]);
    source.name = 'array';
    const clone = cloneWithMaterials(source);
    const clonedMesh = findMesh(clone, 'array');
    const mats = clonedMesh.material as THREE.Material[];
    const spies = mats.map((m) => vi.spyOn(m, 'dispose'));

    disposeClonedMaterials(clone);

    spies.forEach((spy) => expect(spy).toHaveBeenCalledTimes(1));
  });

  it('owns and frees a non-Mesh surface slot, the same slots the sidecar writer reaches', () => {
    // A glTF's non-triangle primitives arrive as Points/Line and carry a material of
    // their own. The clone and both disposers walk material slots, not `isMesh`, so a
    // clone can neither share the template's material nor leak its own copy.
    const source = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial());
    source.name = 'points';
    const clone = cloneWithMaterials(source);
    const clonedPoints = clone.getObjectByName('points') as THREE.Points;
    const clonedMaterial = clonedPoints.material as THREE.Material;
    expect(clonedMaterial).not.toBe(source.material);

    const sourceSpy = vi.spyOn(source.material as THREE.Material, 'dispose');
    const cloneSpy = vi.spyOn(clonedMaterial, 'dispose');

    disposeClonedMaterials(clone);

    expect(cloneSpy).toHaveBeenCalledTimes(1);
    expect(sourceSpy).not.toHaveBeenCalled();
  });

  it('does not dispose the SOURCE material (only the clone owns the disposed instance)', () => {
    const source = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    source.name = 'single';
    const clone = cloneWithMaterials(source);
    const sourceMaterialSpy = vi.spyOn(source.material as THREE.Material, 'dispose');

    disposeClonedMaterials(clone);

    expect(sourceMaterialSpy).not.toHaveBeenCalled();
  });
});

describe('processing/ re-export shim', () => {
  it('serves the one module instance, so the lazy GLTFLoader cache stays shared', () => {
    // `useResource` and the r3f GLB hooks import the shim path. A second instance
    // would load GLTFLoader a second time.
    expect(processingShim.cloneWithMaterials).toBe(cloneWithMaterials);
    expect(processingShim.disposeClonedMaterials).toBe(disposeClonedMaterials);
  });
});
