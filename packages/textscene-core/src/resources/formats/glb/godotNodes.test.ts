import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ragdollBytes } from '../../testing/ragdollDemo';
import { cloneWithMaterials, createGLBMesh } from './glbProcessing';
import { nodesGlb } from './testing/nodesGlb';
import { skinnedRigGlb } from './testing/skinnedRigGlb';
import { RIG_GLB } from './testing/rigGlb';
import {
  bakeBoneTables,
  bakedBoneScale,
  localParts,
  replaceGlbObject,
  shareBoneTables,
  importedBoneTables,
  importedRigScene,
  godotBoneRest,
  godotFrames,
  godotNodeName,
  godotScene,
  godotNodePaths,
  godotJoint,
  isGodotSceneRoot,
} from './godotNodes';
import { NO_SIDECAR } from './testing/noSidecar';

function byName(root: THREE.Object3D, name: string): THREE.Object3D {
  const object = root.getObjectByName(name);
  if (!object) throw new Error(`expected an object named ${name}, got none`);
  return object;
}

describe('godotNodeName', () => {
  it('gives the name Godot imports a node under, where three spells it otherwise', async () => {
    const root = await createGLBMesh(nodesGlb([{ name: 'Cube.001' }, { name: 'Cube.001' }]), NO_SIDECAR);
    expect(godotNodeName(byName(root, 'Cube001'))).toBe('Cube_001');
    expect(godotNodeName(byName(root, 'Cube001_1'))).toBe('Cube_0012');
  });

  it('keeps the name on a clone', async () => {
    const root = await createGLBMesh(nodesGlb([{ name: 'Lamp.001' }]), NO_SIDECAR);
    expect(godotNodeName(byName(cloneWithMaterials(root), 'Lamp001'))).toBe('Lamp_001');
  });

  it('gives none for a primitive of a Group, which is no node', async () => {
    const root = await createGLBMesh(nodesGlb([{ name: 'Multi', mesh: 1 }]), NO_SIDECAR);
    expect(byName(root, 'Multi').children.map(godotNodeName)).toEqual([undefined, undefined]);
  });

  it('gives a skin joint its bone name, which keeps a dot, as a validated node name', async () => {
    const root = await createGLBMesh(nodesGlb([{ name: 'Hip.L' }], { skins: [{ joints: [0] }] }), NO_SIDECAR);
    const hip = byName(root, 'HipL');
    expect(godotNodeName(hip)).toBe('Hip_L');
    expect(godotNodePaths(hip)).toEqual([]);
  });

  it('names the mesh under a joint after the joint, as Godot names its MeshInstance3D', async () => {
    const glb = nodesGlb([{ name: 'Hand', mesh: 0 }], { skins: [{ joints: [0] }] });
    const mesh = byName(await createGLBMesh(glb, NO_SIDECAR), 'Hand').children[0]!.children[0]!;
    expect(godotNodeName(mesh)).toBe('Hand');
    expect(godotNodePaths(mesh)).toEqual(['Skeleton3D/Hand/Hand']);
  });

  it('names the camera under a joint after the joint, as Godot names its Camera3D', async () => {
    const glb = nodesGlb([{ name: 'Head', camera: 0 }], {
      skins: [{ joints: [0] }],
      cameras: [{ type: 'perspective', perspective: { yfov: 1, znear: 0.1 } }],
    });
    const camera = byName(await createGLBMesh(glb, NO_SIDECAR), 'Head').children[0]!.children[0]!;
    expect(godotNodeName(camera)).toBe('Head');
    expect(godotNodePaths(camera)).toEqual(['Skeleton3D/Head/Head']);
  });

  it('gives a skinned mesh its place below the Skeleton3D, where Godot moves it', async () => {
    const glb = nodesGlb([{ name: 'Hip' }, { name: 'Body', mesh: 0, skin: 0 }], { skins: [{ joints: [0] }] });
    expect(godotNodePaths(byName(await createGLBMesh(glb, NO_SIDECAR), 'Body'))).toEqual(['Skeleton3D/Body']);
  });

  it('gives the Skeleton3D to the object above it, and the BoneAttachment3D to its bone, as stand-ins', async () => {
    const root = await createGLBMesh(RIG_GLB, NO_SIDECAR);
    expect(godotFrames(byName(root, 'Armature'))).toEqual([
      { path: 'Armature/Skeleton3D', kind: 'skeleton' },
    ]);
    expect(godotFrames(byName(root, 'Hip'))).toEqual([
      { path: 'Armature/Skeleton3D/Hip', kind: 'boneAttachment' },
    ]);
    expect(godotNodePaths(byName(root, 'Hip'))).toEqual([]);
  });

  it('tells a bone the Skeleton3D it belongs to', async () => {
    const root = await createGLBMesh(RIG_GLB, NO_SIDECAR);
    expect(godotJoint(byName(root, 'Hip'))).toEqual({
      skeleton: 'Armature/Skeleton3D',
      index: 0,
      name: 'Hip',
    });
    expect(godotJoint(byName(root, 'Armature'))).toBeUndefined();
  });

  it('gives a node its path and the scene root its mark', async () => {
    const glb = nodesGlb([
      { name: 'A', children: [1] },
      { name: 'B', mesh: 0 },
    ]);
    const root = await createGLBMesh(glb, NO_SIDECAR);
    expect(godotNodePaths(byName(root, 'B'))).toEqual(['A/B']);
    expect([isGodotSceneRoot(root), isGodotSceneRoot(byName(root, 'B'))]).toEqual([true, false]);
  });

  it('assigns the path to a multi-primitive Group alone', async () => {
    const root = await createGLBMesh(nodesGlb([{ name: 'Multi', mesh: 1 }]), NO_SIDECAR);
    const group = byName(root, 'Multi');
    expect(godotNodePaths(group)).toEqual(['Multi']);
    expect(group.children.map(godotNodePaths)).toEqual([[], []]);
  });

  it('gives the mounting scene no imported name or path', async () => {
    const scene = new THREE.Object3D();
    scene.name = 'Mount';
    scene.add(await createGLBMesh(RIG_GLB, NO_SIDECAR));
    expect(godotNodeName(scene)).toBeUndefined();
    expect(godotNodePaths(scene)).toEqual([]);
    expect(isGodotSceneRoot(scene)).toBe(false);
  });
});

describe('godotBoneRest', () => {
  const SWORD_GLB = nodesGlb(
    [
      { name: 'Hip', children: [1] },
      { name: 'Sword', mesh: 0, translation: [1.5, 0.5, 0] },
    ],
    { skins: [{ joints: [0] }] }
  );
  const GODOT_44 = { ...NO_SIDECAR, naming: { ...NO_SIDECAR.naming, namingVersion: 1 } };

  it('keeps the glTF transform of a node Godot makes a bone, which the bone holds as its rest pose', async () => {
    const sword = byName(await createGLBMesh(SWORD_GLB, GODOT_44), 'Sword');
    expect(godotBoneRest(sword)?.position).toEqual([1.5, 0.5, 0]);
  });

  it('keeps it on a clone', async () => {
    const root = await createGLBMesh(SWORD_GLB, GODOT_44);
    expect(godotBoneRest(byName(cloneWithMaterials(root), 'Sword'))).toBeDefined();
  });

  it('gives none for a node that Godot keeps as a node, whose transform is its own', async () => {
    const sword = byName(await createGLBMesh(SWORD_GLB, NO_SIDECAR), 'Sword');
    expect(godotBoneRest(sword)).toBeUndefined();
  });
});

describe('importedBoneTables', () => {
  it('preserves the mannequin pelvis and thigh indices and parents', async () => {
    const model = await createGLBMesh(ragdollBytes('characters/mannequiny.glb'), NO_SIDECAR);
    const bones = importedBoneTables(model)!.get('root/root_001/Skeleton3D')!;
    expect(bones).toHaveLength(45);
    expect(bones.slice(0, 2)).toMatchObject([
      { name: 'pelvis', parent: -1 },
      { name: 'thigh.l', parent: 0 },
    ]);
  });
});

describe('shareBoneTables', () => {
  it('shares a single imported table across consumer roots', async () => {
    const source = await createGLBMesh(RIG_GLB, NO_SIDECAR);
    const copy = source.clone();
    shareBoneTables(source, copy);
    expect(importedBoneTables(copy)).toBe(importedBoneTables(source));
    expect(importedBoneTables(copy)?.get('Armature/Skeleton3D')?.[0]?.name).toBe('Hip');
  });
  it('ignores a source with no import data', () => {
    const clone = new THREE.Group();
    shareBoneTables(new THREE.Group(), clone);
    expect(importedBoneTables(clone)).toBeUndefined();
  });
  it('keeps a plain GLB without a table', async () => {
    const source = await createGLBMesh(nodesGlb([{ name: 'Box', mesh: 0 }]), NO_SIDECAR);
    const copy = source.clone();
    shareBoneTables(source, copy);
    expect(importedBoneTables(copy)).toBeUndefined();
  });
});

describe('replaceGlbObject', () => {
  it('keeps the sibling slot and transfers the children in order', () => {
    const parent = new THREE.Group();
    const object = new THREE.Group();
    const first = new THREE.Group();
    const last = new THREE.Group();
    object.add(first, last);
    parent.add(new THREE.Group(), object, new THREE.Group());
    const holder = replaceGlbObject(object, new THREE.Group());
    expect(parent.children[1]).toBe(holder);
    expect(holder.parent).toBe(parent);
    expect(holder.children).toEqual([first, last]);
    expect(first.parent).toBe(holder);
    expect(last.parent).toBe(holder);
    expect(object.parent).toBeNull();
    expect(object.children).toHaveLength(0);
  });
});

describe('separateSkeletonParent', () => {
  it('gives the placeholder and the mesh their own Godot paths', async () => {
    const glb = skinnedRigGlb([0, 0, 0], { carrier: 'child' });
    const body = byName(await createGLBMesh(glb, NO_SIDECAR), 'Body');
    expect(godotNodePaths(body.parent!)).toEqual(['Armature/Body']);
    expect(godotNodePaths(body)).toEqual(['Armature/Body/Skeleton3D/Body']);
  });
  it('keeps the root tag and skeleton table on the replacement root', async () => {
    const glb = skinnedRigGlb([0, 0, 0], { carrier: 'root' });
    const root = await createGLBMesh(glb, NO_SIDECAR);
    expect(isGodotSceneRoot(root)).toBe(true);
    expect(isGodotSceneRoot(byName(root, 'Body'))).toBe(false);
    expect(importedBoneTables(root)?.get('Skeleton3D')?.[0]?.name).toBe('Hip');
  });
});

describe('bakeBoneTables and bakedBoneScale', () => {
  const load = () =>
    createGLBMesh(
      nodesGlb([{ name: 'Hip', translation: [2, 3, 4], scale: [1, 2, 3] }], { skins: [{ joints: [0] }] }),
      NO_SIDECAR
    );
  const hip = (root: THREE.Object3D) => importedBoneTables(root)!.get('Skeleton3D')![0]!;
  it('scales both positions and leaves the basis and other instances intact', async () => {
    const root = await load();
    const copy = cloneWithMaterials(root);
    const before = hip(copy);
    bakeBoneTables(root, 2);
    expect(bakedBoneScale(root)).toBe(2);
    expect(hip(root).position).toEqual({ x: 4, y: 6, z: 8 });
    expect(hip(root).rest).toEqual({ ...before.rest, origin: hip(root).position });
    expect(hip(copy).position).toEqual({ x: 2, y: 3, z: 4 });
    expect(bakedBoneScale(copy)).toBe(1);
  });
  it('keeps a missing table absent', () => {
    const root = new THREE.Group();
    bakeBoneTables(root, 2);
    expect(importedBoneTables(root)).toBeUndefined();
    expect(bakedBoneScale(root)).toBe(1);
  });
  it('preserves the table at unit scale', async () => {
    const root = await load();
    const before = hip(root);
    bakeBoneTables(root, 1);
    expect(hip(root)).toEqual(before);
    expect(bakedBoneScale(root)).toBe(1);
  });
});

describe('localParts', () => {
  it('keeps the local quaternion and position after the object changes', () => {
    const object = new THREE.Object3D();
    object.position.set(1, 2, 3);
    object.quaternion.set(0, 1, 0, 0);
    const parts = localParts(object);
    object.position.setScalar(0);
    object.quaternion.identity();
    expect(parts.position).toEqual([1, 2, 3]);
    expect(parts.quaternion).toEqual([0, 1, 0, 0]);
  });
  it('preserves a singular and reflected scale without dividing by it', () => {
    const object = new THREE.Object3D();
    object.scale.set(0, -2, 1);
    expect(localParts(object).scale).toEqual([0, -2, 1]);
  });
  it('reads the identity on a new object', () => {
    expect(localParts(new THREE.Object3D())).toEqual({
      position: [0, 0, 0],
      quaternion: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
  });
});

describe('importedRigScene', () => {
  it('keeps importer paths with no corresponding Three node', async () => {
    const root = await createGLBMesh(RIG_GLB, NO_SIDECAR);
    expect(importedRigScene(root)?.map((node) => node.path)).toContain('Armature/Skeleton3D/Hip');
  });
  it('shares the imported hierarchy across a bake and clone', async () => {
    const root = await createGLBMesh(RIG_GLB, NO_SIDECAR);
    const before = importedRigScene(root);
    bakeBoneTables(root, 2);
    expect(importedRigScene(cloneWithMaterials(root))).toBe(before);
  });
  it('retains the bake without projecting an unrigged GLB', async () => {
    const root = await createGLBMesh(nodesGlb([{ name: 'Box', mesh: 0 }]), NO_SIDECAR);
    bakeBoneTables(root, 2);
    const copy = cloneWithMaterials(root);
    expect(bakedBoneScale(copy)).toBe(2);
    expect(importedBoneTables(copy)).toBeUndefined();
    expect(importedRigScene(copy)).toBeUndefined();
  });
});

it('retains the importer order on a plain clone', async () => {
  const root = await createGLBMesh(RIG_GLB, NO_SIDECAR);
  expect(godotScene(root.clone())).toEqual(importedRigScene(root));
  expect(godotScene(new THREE.Group())).toEqual([]);
});
