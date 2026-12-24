import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { join } from 'node:path';
import { readdirSync } from 'node:fs';
import { fileBytes } from '@textscene/dev-kit';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { skeletonGlb } from './rigScene.testkit';
import {
  gltfJsonText,
  requiredGltfExtensions,
  unsupportedRequiredGltfExtensions,
} from '../../../godot/import/gltf';
import { gltfImportNames } from '../../../godot/import/gltfImportNames';
import { makeNode, fixturesDir } from '../../../parser/testing/parserKit';
import '../../../nodes/node/index';
import {
  flattenGlbObjects,
  glbObjectName,
  glbParts,
  glbRowAt,
  glbRows,
  glbChildren,
  isNodeRow,
  rootOfEntries,
  seatAttached,
} from './glbHierarchy';
import { SCENE_ROOT_PATH } from '../../../utils/nodePath';
import { tagAsLoadedGlb } from '../../../resources/formats/glb/testing/loadedGlbTags';

function named<T extends THREE.Object3D>(obj: T, name: string): T {
  obj.name = name;
  return obj;
}

/** `object` as a glTF node named `gltfName`, which Godot spells otherwise. */
function godotNamed<T extends THREE.Object3D>(object: T, gltfName: string): T {
  const scene = new THREE.Group();
  scene.add(object);
  tagAsLoadedGlb(scene, { gltfNames: { [object.name]: gltfName } });
  scene.remove(object);
  return object;
}

describe('glbObjectName', () => {
  it("takes Godot's name for a glTF node", () => {
    expect(glbObjectName(godotNamed(named(new THREE.Mesh(), 'Cube001'), 'Cube.001'))).toBe('Cube_001');
  });

  it("takes three's name for an object no node names", () => {
    expect(glbObjectName(named(new THREE.Bone(), 'Hip'))).toBe('Hip');
  });

  it('takes the type for an unnamed object', () => {
    expect(glbObjectName(new THREE.Mesh())).toBe('Mesh');
  });
});

describe('flattenGlbObjects', () => {
  it('lists a node, then everything below it, before its next sibling', () => {
    const root = new THREE.Group();
    const first = named(new THREE.Group(), 'first');
    first.add(named(new THREE.Group(), 'inner'));
    root.add(first, named(new THREE.Group(), 'second'));

    expect(flattenGlbObjects(root).map((entry) => entry.relPath)).toEqual(['first', 'first/inner', 'second']);
  });
});

describe('rootOfEntries', () => {
  it('gives the root the entries stand below', () => {
    const root = new THREE.Group().add(named(new THREE.Mesh(), 'body'));
    expect(rootOfEntries(flattenGlbObjects(root))).toBe(root);
  });

  it('gives a root that holds no object', () => {
    const root = new THREE.Group();
    expect(rootOfEntries(flattenGlbObjects(root))).toBe(root);
  });

  it('is undefined for the empty list of a GLB that still loads', () => {
    expect(rootOfEntries([])).toBeUndefined();
  });
});

describe('one walk per GLB', () => {
  /** A GLB whose root counts each read of its children, which every walk of it starts with. */
  function countedRoot(): { root: THREE.Group; walks: () => number } {
    const root = new THREE.Group();
    root.add(named(new THREE.Mesh(), 'body'));
    const children = root.children;
    let reads = 0;
    Object.defineProperty(root, 'children', {
      get: () => {
        reads++;
        return children;
      },
    });
    return { root, walks: () => reads };
  }

  it('walks a GLB once for its objects and for each build of its rows', () => {
    const { root, walks } = countedRoot();
    flattenGlbObjects(root);
    const readsOfOneWalk = walks();
    const marker = { ...makeNode('Marker', 'Node'), glbTargetPath: 'body' };

    glbRows(flattenGlbObjects(root), [marker]);
    glbRows(flattenGlbObjects(root), [{ ...marker }]);
    glbRows(flattenGlbObjects(root));

    expect(walks()).toBe(readsOfOneWalk);
  });

  it('walks each of two GLBs once (edge case)', () => {
    const first = countedRoot();
    const second = countedRoot();
    flattenGlbObjects(first.root);
    flattenGlbObjects(second.root);
    expect(first.walks()).toBeGreaterThan(0);
    expect(second.walks()).toBe(first.walks());
  });
});

describe('glbRows', () => {
  it('keeps the authored name beside a bone without changing another instance of the model', async () => {
    const glb = nodesGlb([{ name: 'Hand' }], { skins: [{ joints: [0] }] });
    const root = await createGLBMesh(glb, NO_SIDECAR);
    const entries = flattenGlbObjects(root);
    const attached = [{ ...makeNode('Hand', 'Node'), glbTargetPath: 'Skeleton3D' }];
    const rows = glbRows(entries, attached);
    expect(glbRows(entries, attached)).toBe(rows);
    expect(rows.map((row) => row.path)).toEqual(['Skeleton3D', 'Skeleton3D/Hand@1']);
    expect(glbRows(entries).map((row) => row.path)).toEqual(['Skeleton3D', 'Skeleton3D/Hand']);
  });

  it('keeps generated suffixes distinct from literal names in either order', () => {
    for (const names of [
      ['Hand', 'Hand', 'Hand@1'],
      ['Hand@1', 'Hand', 'Hand'],
    ]) {
      const root = new THREE.Group();
      for (const name of names) root.add(named(new THREE.Bone(), name));
      const entries = flattenGlbObjects(root);
      expect(new Set(entries.map((entry) => entry.relPath)).size).toBe(3);
      expect(new Set(glbRows(entries).map((row) => row.path)).size).toBe(3);
    }
  });

  it('reserves the plain name for the attachment and nests bones under the disambiguated joint', async () => {
    const glb = nodesGlb(
      [{ name: 'Hand', children: [1, 2] }, { name: 'Sword', mesh: 0 }, { name: 'Finger.001' }],
      { skins: [{ joints: [0, 2] }] }
    );
    const rows = glbRows(flattenGlbObjects(await createGLBMesh(glb, NO_SIDECAR)));
    expect(rows.map(({ path, kind }) => [path, kind])).toEqual([
      ['Skeleton3D', 'skeleton'],
      ['Skeleton3D/Hand', 'boneAttachment'],
      ['Skeleton3D/Hand/Sword', 'node'],
      ['Skeleton3D/Hand@1', 'bone'],
      ['Skeleton3D/Hand@1/Finger.001', 'bone'],
    ]);
  });

  it('retains unskinned paths including primitives', async () => {
    const root = await createGLBMesh(nodesGlb([{ name: 'Multi', mesh: 1 }]), NO_SIDECAR);
    const entries = flattenGlbObjects(root);
    expect(glbRows(entries).map((row) => row.path)).toEqual(entries.map((entry) => entry.relPath));
  });

  it('has no rows for an empty graph', () => expect(glbRows([])).toEqual([]));

  it.each(
    readdirSync(fixturesDir(), { recursive: true, encoding: 'utf8' }).filter((path) => path.endsWith('.glb'))
  )('matches importer order for %s', async (path) => {
    using _load = vi.spyOn(THREE.TextureLoader.prototype, 'load').mockImplementation((_, onLoad) => {
      const texture = new THREE.Texture<HTMLImageElement>();
      onLoad?.(texture);
      return texture;
    });
    const data = fileBytes(join(fixturesDir(), path));
    const json = JSON.parse(gltfJsonText(data)!);
    if (unsupportedRequiredGltfExtensions(requiredGltfExtensions(json)).length) {
      await expect(createGLBMesh(data, NO_SIDECAR)).rejects.toThrow(/required extension/);
      return;
    }
    const scene = gltfImportNames(json, NO_SIDECAR.importOptions).scene;
    const root = await createGLBMesh(data, NO_SIDECAR);
    const rows = glbRows(flattenGlbObjects(root));
    expect(
      rows.filter((row) => row.kind !== 'bone' && row.kind !== 'part').map(({ path, kind }) => [path, kind])
    ).toEqual(scene.filter((node) => node.kind !== 'animationPlayer').map(({ path, kind }) => [path, kind]));
  });
});

describe('seatAttached', () => {
  const seatedAt = (path: string, index?: number) => {
    const children: unknown[] = ['Arm', 'Leg'];
    const node = { ...makeNode('Aim', 'Node'), glbTargetPath: path, ...(index !== undefined && { index }) };
    seatAttached([node], (at) => (at === 'Body' ? children : undefined));
    return children.map((child) => (child === node ? 'Aim' : child));
  };

  it('adds a node after the imported children', () => {
    expect(seatedAt('Body')).toEqual(['Arm', 'Leg', 'Aim']);
  });

  it('puts a node at its index', () => {
    expect(seatedAt('Body', 1)).toEqual(['Arm', 'Aim', 'Leg']);
  });

  it('leaves out a node whose path names no imported node', () => {
    expect(seatedAt('Missing')).toEqual(['Arm', 'Leg']);
  });
});

describe('glbChildren', () => {
  const childrenOf = async (attached: Parameters<typeof glbChildren>[2]) => {
    const glb = nodesGlb(
      [
        { name: 'Hand', children: [1] },
        { name: 'Sword', mesh: 0 },
        { name: 'Pair', mesh: 1 },
      ],
      { skins: [{ joints: [0] }] }
    );
    const children = glbChildren(flattenGlbObjects(await createGLBMesh(glb, NO_SIDECAR)), attached, attached);
    const nameOf = (child: NonNullable<ReturnType<typeof children.get>>[number]) =>
      'kind' in child ? child.path : child.name;
    return new Map(Array.from(children, ([path, below]) => [path, below.map(nameOf)]));
  };

  it('lists no bone and no primitive', async () => {
    const children = await childrenOf([]);
    expect(children.get(SCENE_ROOT_PATH)).toEqual(['Skeleton3D', 'Pair']);
    expect(children.get('Skeleton3D')).toEqual(['Skeleton3D/Hand']);
    expect(children.get('Pair')).toEqual([]);
  });

  it('puts an attached node at its index among the nodes', async () => {
    const children = await childrenOf([
      { ...makeNode('Aim', 'Node'), glbTargetPath: 'Skeleton3D', index: 0 },
    ]);
    expect(children.get('Skeleton3D')).toEqual(['Aim', 'Skeleton3D/Hand']);
  });

  it('leaves out a node whose path names no node', async () => {
    const aim = { ...makeNode('Aim', 'Node'), glbTargetPath: 'Missing' };
    const children = await childrenOf([aim]);
    expect(children.has('Missing')).toBe(false);
    expect([...children.values()].flat()).not.toContain('Aim');
  });
});

/** `Pair` holds two primitives and `Single` one. */
const pairGlb = () =>
  createGLBMesh(
    nodesGlb([
      { name: 'Pair', mesh: 1 },
      { name: 'Single', mesh: 0 },
    ]),
    NO_SIDECAR
  );

describe('glbRowAt', () => {
  it('finds a node by its path', async () => {
    const rows = glbRows(flattenGlbObjects(await pairGlb()));
    expect(glbRowAt(rows, 'Pair')).toMatchObject({ path: 'Pair', kind: 'node' });
  });

  it('finds a skeleton that no object stands for', async () => {
    const rows = glbRows(flattenGlbObjects(await skeletonGlb()));
    const { path } = rows.find(({ kind }) => kind === 'skeleton')!;
    expect(glbRowAt(rows, path)).toMatchObject({ path, kind: 'skeleton' });
  });

  it('is undefined for a path that names no row', async () => {
    const rows = glbRows(flattenGlbObjects(await pairGlb()));
    expect(glbRowAt(rows, 'Missing')).toBeUndefined();
  });
});

describe('isNodeRow', () => {
  it('is true for a glTF node, whatever it holds', async () => {
    const rows = glbRows(flattenGlbObjects(await pairGlb()));
    expect(isNodeRow(glbRowAt(rows, 'Pair')!)).toBe(true);
    expect(isNodeRow(glbRowAt(rows, 'Single')!)).toBe(true);
  });

  it('is false for a primitive', async () => {
    const rows = glbRows(flattenGlbObjects(await pairGlb()));
    expect(rows.filter(({ kind }) => kind === 'part').map(isNodeRow)).toEqual([false, false]);
  });

  it('is true for the skeleton and its attachments, and false for each bone', async () => {
    const rows = glbRows(flattenGlbObjects(await skeletonGlb()));
    const kinds = new Set(rows.filter((row) => !isNodeRow(row)).map(({ kind }) => kind));
    expect([...kinds]).toEqual(['bone']);
    expect(isNodeRow(rows.find(({ kind }) => kind === 'skeleton')!)).toBe(true);
  });
});

describe('glbParts', () => {
  const namesAt = (parts: ReturnType<typeof glbParts>, path: string) =>
    parts.get(path)?.map(({ name }) => name);

  it('lists the primitives of a mesh with more than one', async () => {
    const parts = glbParts(await pairGlb(), []);
    expect(parts.get('Pair')?.map(({ type }) => type)).toEqual(['GLBMesh', 'GLBMesh']);
    expect(namesAt(parts, 'Single')).toEqual([]);
  });

  it('nests each bone in its parent bone', async () => {
    const [skeleton] = [...glbParts(await skeletonGlb(), [])].filter(([, parts]) => parts.length > 0);
    const [armature] = skeleton![1];
    expect(armature).toMatchObject({ type: 'GLBBone', name: 'Armature', parts: [{ name: 'Hip' }] });
  });

  it('gives a primitive no name that a node of the instance has', async () => {
    const root = await pairGlb();
    const [first] = namesAt(glbParts(root, []), 'Pair')!;
    const added = { ...makeNode(first!, 'Node3D'), glbTargetPath: 'Pair' };
    expect(namesAt(glbParts(root, [added]), 'Pair')![0]).toBe(first + '@1');
  });

  it('is empty for a GLB with no node', () => {
    expect([...glbParts(new THREE.Group(), []).values()].flat()).toEqual([]);
  });
});
