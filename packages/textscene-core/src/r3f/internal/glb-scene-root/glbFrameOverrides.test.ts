/**
 * An instancing scene's override of a Skeleton3D or BoneAttachment3D, which three has no object for.
 * The importer's rig is Armature > Skeleton3D > [Body, Hip (a BoneAttachment3D) > Sword].
 */

import { fileBytes } from '@textscene/dev-kit';
import { join } from 'node:path';
import { fixturesDir } from '../../../parser/testing/parserKit';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import * as logger from '@textscene/utils/logger';
import { cloneWithMaterials, createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { AS_BONES, NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { RIG_GLB } from '../../../resources/formats/glb/testing/rigGlb';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { skinnedRigGlb } from '../../../resources/formats/glb/testing/skinnedRigGlb';
import { godotMatrixWorld } from '../../../resources/formats/glb/skinnedMeshSpace';
import type { TscnNode } from '../../../parser/types';
import { applyRootScale } from '../../../resources/formats/glb/rootScale';
import { importedBoneTables } from '../../../resources/formats/glb/godotNodes';
import { visibleInTree } from '../../visibleInTree';
import { worldPosition, worldVertex } from './glbGraph.testkit';
import { flattenGlbObjects, glbSceneRootChildren } from './glbHierarchy';
import { applyGlbNodeOverrides, splitAttachedChildren, resolveGlbAttachments } from './glbNodeOverrides';

const SKELETON = 'Armature/Skeleton3D';
const ATTACHMENT = 'Armature/Skeleton3D/Hip';

const frameOverride = (path: string, extra: Partial<TscnNode>): TscnNode => {
  const at = path.lastIndexOf('/');
  return {
    rawProperties: {},
    type: '',
    name: path.slice(at + 1),
    instanceSubPath: at < 0 ? '' : path.slice(0, at),
    properties: {},
    children: [],
    overridesExistingNode: true,
    ...extra,
  };
};

const moveBy = (x: number, y: number, z: number) => ({
  transform: {
    basis_x: { x: 1, y: 0, z: 0 },
    basis_y: { x: 0, y: 1, z: 0 },
    basis_z: { x: 0, y: 0, z: 1 },
    origin: { x, y, z },
  },
});

async function loadRig() {
  const root = await createGLBMesh(RIG_GLB, NO_SIDECAR);
  const named = (name: string) => root.getObjectByName(name)!;
  return {
    root,
    entries: flattenGlbObjects(root),
    hip: named('Hip'),
    sword: named('Sword'),
    body: named('Body'),
  };
}

afterEach(() => vi.restoreAllMocks());

describe('applyGlbNodeOverrides on a Skeleton3D', () => {
  it('keeps the small rotation change that Godot applies to the 3D platformer enemy', async () => {
    // demos/3d/platformer/enemy/enemy.tscn:447–448 and its glTF body joint.
    const glb = nodesGlb(
      [
        { name: 'Armature', children: [1] },
        {
          name: 'Hip',
          rotation: [0.7071068286895752, -2.4853670765878633e-7, -1.9540824780506227e-7, 0.7071067094802856],
        },
      ],
      { skins: [{ joints: [1] }] }
    );
    const root = await createGLBMesh(glb, NO_SIDECAR);
    const hip = root.getObjectByName('Hip')!;
    const rawProperties = {
      'bones/0/rotation': 'Quaternion(0.70710677, -2.4853694e-07, -1.9540794e-07, 0.70710677)',
    };
    hip.updateMatrix();
    expect(hip.matrix.elements[5]).toBeLessThan(-1e-7);
    applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties })]);
    expect(hip.matrix.elements[5]).toBeCloseTo(0, 9);
  });
  it('hides the bones’ content and the skinned mesh with visible = false', async () => {
    const { root, entries, sword, body } = await loadRig();

    applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties: { visible: 'false' } })], entries);

    expect([visibleInTree(sword), visibleInTree(body)]).toEqual([false, false]);
  });

  it('leaves the node above it drawn', async () => {
    const { root, entries } = await loadRig();

    applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties: { visible: 'false' } })], entries);

    expect(visibleInTree(root.getObjectByName('Armature')!)).toBe(true);
  });

  it('moves the bones with its transform', async () => {
    const { root, entries, hip } = await loadRig();

    const applied = applyGlbNodeOverrides(
      root,
      [frameOverride(SKELETON, { properties: moveBy(0, 2, 0) })],
      entries
    );
    root.updateMatrixWorld(true);

    expect(hip.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([0, 2, 0]);
    expect(applied.has('Skeleton3D')).toBe(true);
  });

  it('warns only for motion_scale, once per frame', async () => {
    const { root, entries } = await loadRig();
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);
    const rawProperties = { motion_scale: '2', show_rest_only: 'true', 'bones/0/enabled': 'false' };
    const overrides = [frameOverride(SKELETON, { rawProperties })];

    applyGlbNodeOverrides(root, overrides, entries);
    applyGlbNodeOverrides(root, overrides, entries);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toContain('motion_scale');
    expect(warn.mock.calls[0]![0]).toContain('#1035');
    expect(warn.mock.calls[0]![0]).toContain('#1039');
  });

  it('stays quiet for a property that changes no drawing', async () => {
    const { root, entries } = await loadRig();
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);

    applyGlbNodeOverrides(
      root,
      [frameOverride(SKELETON, { rawProperties: { animate_physical_bones: 'false' } })],
      entries
    );

    expect(warn).not.toHaveBeenCalled();
  });
});

describe('applyGlbNodeOverrides on a BoneAttachment3D', () => {
  it('hides what hangs on the bone and nothing else with visible = false', async () => {
    const { root, entries, sword, body } = await loadRig();

    applyGlbNodeOverrides(
      root,
      [frameOverride(ATTACHMENT, { rawProperties: { visible: 'false' } })],
      entries
    );

    expect([visibleInTree(sword), visibleInTree(body)]).toEqual([false, true]);
  });

  it('warns that its transform is replaced by the bone’s pose, and moves nothing', async () => {
    const { root, entries, sword } = await loadRig();
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);

    applyGlbNodeOverrides(root, [frameOverride(ATTACHMENT, { properties: moveBy(0, 2, 0) })], entries);
    root.updateMatrixWorld(true);

    expect(sword.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([0, 0, 0]);
    expect(warn.mock.calls[0]![0]).toContain('bone_attachment_3d.cpp:311');
  });

  it('warns for bone_name and names the issue', async () => {
    const { root, entries } = await loadRig();
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);

    applyGlbNodeOverrides(
      root,
      [frameOverride(ATTACHMENT, { rawProperties: { bone_name: '"Hand"' } })],
      entries
    );

    expect(warn.mock.calls[0]![0]).toContain('#980');
  });
});

describe('applyGlbNodeOverrides on a path no node or frame has', () => {
  it('still warns that it matches nothing', async () => {
    const { root, entries } = await loadRig();
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);

    applyGlbNodeOverrides(
      root,
      [frameOverride('Armature/Skeleton3D/Ghost', { rawProperties: { visible: 'false' } })],
      entries
    );

    expect(warn.mock.calls[0]![0]).toContain('matches nothing');
  });

  it('stays quiet about a Skeleton3D, which is a node of the imported scene', async () => {
    const { root, entries } = await loadRig();
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined);

    applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties: { visible: 'true' } })], entries);

    expect(warn).not.toHaveBeenCalled();
  });
});

async function loadSkeleton(asBones = false) {
  const file = asBones ? 'unit-glb-skeleton-bones.glb' : 'unit-glb-skeleton.glb';
  const bytes = fileBytes(join(fixturesDir(), 'meshes', file));
  return createGLBMesh(bytes, asBones ? AS_BONES : NO_SIDECAR);
}

describe('an imported skeleton pose', () => {
  const turn = 'Quaternion(0, 0, 0.5, 0.866025)';
  const rest = 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 0)';
  const move = frameOverride(SKELETON, { rawProperties: { 'bones/0/position': 'Vector3(0.5, 1, 0)' } });

  it('keeps the skeleton when line segments replace the root of a single-root GLB', async () => {
    const glb = nodesGlb([{ name: 'Outline', mesh: 0, children: [1] }, { name: 'Hip' }], {
      extensionsUsed: ['GODOT_single_root'],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, mode: 3 }] }],
      skins: [{ joints: [1] }],
    });
    const root = cloneWithMaterials(await createGLBMesh(glb, NO_SIDECAR));
    expect(root).toBeInstanceOf(THREE.LineSegments);
    applyGlbNodeOverrides(root, [frameOverride('Skeleton3D', { rawProperties: move.rawProperties })]);
    expect(worldPosition(root, 'Hip')).toEqual([0.5, 1, 0]);
  });
  it('places Hip at the overridden position', async () => {
    const root = await loadSkeleton();
    applyGlbNodeOverrides(root, [move]);
    expect(worldPosition(root, 'Hip')).toEqual([0.5, 1, 0]);
  });

  it.each<Record<string, string>>([{ show_rest_only: 'true' }, { 'bones/0/enabled': 'false' }])(
    'uses the import rest for %j',
    async (flags) => {
      const root = await loadSkeleton();
      const rawProperties = { 'bones/0/rotation': turn, ...flags };
      applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties })]);
      expect(worldPosition(root, 'Sword')).toEqual([1.5, 0.5, 0]);
    }
  );

  it.each([
    ['false', 0],
    ['true', 2],
  ] as const)('uses an edited rest with show_rest_only = %s', async (show, height) => {
    const root = await loadSkeleton();
    const rawProperties = { 'bones/0/rest': rest, show_rest_only: show };
    applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties })]);
    expect(worldPosition(root, 'Hip')).toEqual([0, height, 0]);
  });

  it('rotates Sword with Hip when the skeleton is a direct child of the GLB root', async () => {
    const root = await loadSkeleton(true);
    const rawProperties = { 'bones/1/rotation': turn };
    applyGlbNodeOverrides(root, [frameOverride('Skeleton3D', { rawProperties })]);
    expect(worldPosition(root, 'Sword')).toEqual([expect.closeTo(0.317), expect.closeTo(1.549), 0]);
  });

  it('restores an import after the scene removes its bone overrides', async () => {
    const root = await loadSkeleton();
    applyGlbNodeOverrides(root, [move]);
    applyGlbNodeOverrides(root, []);
    expect(worldPosition(root, 'Hip')).toEqual([0, 0, 0]);
  });

  it('can reparent Hip under a bone the scene adds', async () => {
    const root = await loadSkeleton();
    const rawProperties = {
      'bones/1/name': '"Lift"',
      'bones/1/position': 'Vector3(0, 2, 0)',
      'bones/0/parent': '1',
    };
    applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties })]);
    expect(worldPosition(root, 'Hip')).toEqual([0, 2, 0]);
  });

  it('keeps writes from an earlier heading on the same skeleton', async () => {
    const root = await loadSkeleton();
    const rawProperties = { 'bones/0/scale': 'Vector3(2, 1, 1)' };
    applyGlbNodeOverrides(root, [move, frameOverride(SKELETON, { rawProperties })]);
    expect(worldPosition(root, 'Sword')).toEqual([3.5, 1.5, 0]);
  });

  it.each(['first', 'last'])('poses a mesh that also has its own transform, written %s', async (order) => {
    const root = await loadSkeleton(true);
    const rawProperties = { 'bones/2/position': 'Vector3(0.5, 0.5, 0)' };
    const pose = frameOverride('Skeleton3D', { rawProperties });
    const mesh = frameOverride('Skeleton3D/Sword/Sword', { properties: moveBy(0, 2, 0) });
    applyGlbNodeOverrides(root, order === 'first' ? [mesh, pose] : [pose, mesh]);
    expect(worldPosition(root, 'Sword')).toEqual([0.5, 2.5, 0]);
  });

  it('poses the skinned mesh and its rider in only the addressed clone', async () => {
    const source = await loadSkeleton();
    const first = cloneWithMaterials(source);
    const second = cloneWithMaterials(source);
    applyGlbNodeOverrides(first, [move]);
    const body = first.getObjectByName('Body') as THREE.SkinnedMesh;
    expect(body.skeleton.bones[0]!.position.toArray()).toEqual([0.5, 1, 0]);
    expect(worldPosition(first, 'Sword')).toEqual([2, 1.5, 0]);
    expect(worldPosition(second, 'Sword')).toEqual([1.5, 0.5, 0]);
    expect(worldPosition(source, 'Sword')).toEqual([1.5, 0.5, 0]);
  });
});

describe('changing an imported pose', () => {
  const pose = (rawProperties: Record<string, string>) => frameOverride('Skeleton3D', { rawProperties });
  const mesh = frameOverride('Skeleton3D/Sword/Sword', { properties: moveBy(0, 2, 0) });

  it('keeps a node on a root skeleton beside its bones in the display tree', async () => {
    const root = await loadSkeleton(true);
    const child = {
      name: 'X',
      type: 'Node3D',
      instanceSubPath: 'Skeleton3D',
      properties: {},
      rawProperties: {},
      children: [],
    };
    const { attached, rest } = splitAttachedChildren(root, [child]);
    expect(glbSceneRootChildren(root, attached, rest).map(({ name }) => name)).toEqual(['Armature', 'X']);
    const placed = resolveGlbAttachments(flattenGlbObjects(root), [child]);
    expect(placed.attached[0]!.host).toBe(root.getObjectByName('Armature')!.parent);
  });

  it('keeps baked positions in the table and reads bone edits in scene units', async () => {
    const source = await loadSkeleton(true);
    applyRootScale(source, { scale: 2, bake: true });
    const root = cloneWithMaterials(source);
    applyGlbNodeOverrides(root, [pose({ show_rest_only: 'true' })]);
    expect(worldPosition(root, 'Sword')).toEqual([3, 1, 0]);
    expect(importedBoneTables(root)!.get('Skeleton3D')![2]!.position.x).toBe(3);
    applyGlbNodeOverrides(root, [
      pose({ 'bones/1/rest': 'Transform3D(1,0,0,0,1,0,0,0,1,0,2,0)', show_rest_only: 'true' }),
    ]);
    expect(worldPosition(root, 'Sword')).toEqual([3, 3, 0]);
    applyGlbNodeOverrides(root, [
      pose({ 'bones/2/position': 'Vector3(1,2,3)', 'bones/0/scale': 'Vector3(2,1,1)' }),
    ]);
    expect(worldPosition(root, 'Sword')).toEqual([2, 2, 3]);
    applyGlbNodeOverrides(root, []);
    expect(worldPosition(root, 'Sword')).toEqual([3, 1, 0]);
  });

  it('detaches Sword from a collapsed Hip and restores the parent on reset', async () => {
    const root = await loadSkeleton(true);
    const sword = root.getObjectByName('Sword')!;
    applyGlbNodeOverrides(root, []);
    const hip = sword.parent!.parent;
    applyGlbNodeOverrides(root, [pose({ 'bones/1/scale': 'Vector3(0, 1, 1)', 'bones/2/parent': '-1' })]);
    expect(worldPosition(root, 'Sword')).toEqual([1.5, 0.5, 0]);
    applyGlbNodeOverrides(root, []);
    expect(sword.parent!.parent).toBe(hip);
  });

  it('discards a previous mesh edit when a bone edit replaces it', async () => {
    const root = cloneWithMaterials(await loadSkeleton(true));
    applyGlbNodeOverrides(root, [mesh]);
    applyGlbNodeOverrides(root, [pose({ 'bones/2/position': 'Vector3(0.5, 0.5, 0)' })]);
    applyGlbNodeOverrides(root, []);
    expect(worldPosition(root, 'Sword')).toEqual([1.5, 0.5, 0]);
  });

  it('moves the skinned vertices with Armature and keeps the mesh in skeleton space', async () => {
    const root = cloneWithMaterials(await loadSkeleton(true));
    const body = root.getObjectByName('Body') as THREE.SkinnedMesh;
    root.updateMatrixWorld(true);
    const before = worldVertex(body, 0);
    applyGlbNodeOverrides(root, [pose({ 'bones/0/position': 'Vector3(1, 2, 0)' })]);
    root.updateMatrixWorld(true);
    const after = worldVertex(body, 0);
    expect(after.sub(before).toArray()).toEqual([1, 2, 0]);
    expect(godotMatrixWorld(body, new THREE.Matrix4()).elements.slice(12, 15)).toEqual([0, 0, 0]);
  });

  it.each([
    ['0', 0],
    ['-1', -0.5],
  ] as const)(
    'keeps the skinned vertex finite when Armature collapses and Hip has parent %s',
    async (parent, x) => {
      const root = cloneWithMaterials(await loadSkeleton(true));
      const body = root.getObjectByName('Body') as THREE.SkinnedMesh;
      applyGlbNodeOverrides(root, []);
      const imported = body.parent;
      applyGlbNodeOverrides(root, [pose({ 'bones/0/scale': 'Vector3(0, 1, 1)', 'bones/1/parent': parent })]);
      root.updateMatrixWorld(true);
      const vertex = worldVertex(body, 0);
      expect(vertex.toArray()).toEqual([x, -1, 0.5]);
      applyGlbNodeOverrides(root, []);
      expect(body.parent).toBe(imported);
    }
  );

  it('keeps the shear of a rotated mesh on a scaled joint', async () => {
    const root = cloneWithMaterials(await loadSkeleton(true));
    const transform = {
      ...moveBy(0, 0, 0).transform,
      basis_x: { x: 0.8, y: -0.6, z: 0 },
      basis_y: { x: 0.6, y: 0.8, z: 0 },
    };
    const rotated = frameOverride('Skeleton3D/Sword/Sword', { properties: { transform } });
    applyGlbNodeOverrides(root, [pose({ 'bones/2/scale': 'Vector3(2, 1, 1)' }), rotated]);
    root.updateMatrixWorld(true);
    const matrix = root.getObjectByName('Sword')!.matrixWorld;
    expect(matrix.elements.slice(0, 2)).toEqual([expect.closeTo(1.6), expect.closeTo(0.6)]);
  });

  it.each(['root', 'child'] as const)(
    'keeps the placeholder when the skinned %s contains its own skeleton',
    async (carrier) => {
      const glb = skinnedRigGlb([0, 0, 0], { carrier });
      const source = await createGLBMesh(glb, NO_SIDECAR);
      const root = cloneWithMaterials(source);
      const body = root.getObjectByName('Body') as THREE.SkinnedMesh;
      applyGlbNodeOverrides(root, []);
      expect(root.getObjectByName('Body')?.uuid).toBe(body.uuid);
      expect(body.parent).not.toBeNull();
      root.updateMatrixWorld(true);
      expect(worldVertex(body, 1).toArray()).toEqual([2, 0, 0]);
      const hip = frameOverride(carrier === 'root' ? 'Skeleton3D' : 'Armature/Body/Skeleton3D', {
        rawProperties: { 'bones/0/position': 'Vector3(0,2,0)' },
      });
      applyGlbNodeOverrides(root, [hip]);
      root.updateMatrixWorld(true);
      expect(worldVertex(body, 1).toArray()).toEqual([2, 2, 0]);
      applyGlbNodeOverrides(root, []);
      expect(worldPosition(root, 'Hip')).toEqual([1, 0, 0]);
    }
  );

  it('leaves the children of an ordinary skinned mesh visible at the original transform', async () => {
    const source = await createGLBMesh(skinnedRigGlb([2, 3, 0], { bodyChild: true }), NO_SIDECAR);
    const root = cloneWithMaterials(source);
    applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties: { visible: 'false' } })]);
    expect(visibleInTree(root.getObjectByName('Body')!)).toBe(false);
    expect(visibleInTree(root.getObjectByName('Cap')!)).toBe(true);
    expect(worldPosition(root, 'Cap')).toEqual([2, 3, 0]);
    const node = {
      name: 'Badge',
      type: 'Node3D',
      instanceSubPath: 'Armature/Body',
      properties: {},
      rawProperties: {},
      children: [],
    };
    const { attached } = resolveGlbAttachments(flattenGlbObjects(root), [node]);
    expect(attached[0]!.host).toBe(root.getObjectByName('Cap')!.parent);
    expect(visibleInTree(attached[0]!.host)).toBe(true);
  });

  it('moves the child joint of a skinned mesh without moving the mesh', async () => {
    const glb = skinnedRigGlb([0, 0, 0], { bodyChild: true });
    const root = cloneWithMaterials(await createGLBMesh(glb, AS_BONES));
    const body = root.getObjectByName('Body')!;
    const update = body.updateMatrix;
    applyGlbNodeOverrides(root, [pose({ 'bones/2/position': 'Vector3(5, 0, 0)' })]);
    expect(worldPosition(root, 'Cap')).toEqual([5, 0, 0]);
    expect(worldPosition(root, 'Body')).toEqual([0, 0, 0]);
    applyGlbNodeOverrides(root, []);
    expect(body.updateMatrix).toBe(update);
  });

  const rotation = new THREE.Quaternion()
    .setFromEuler(new THREE.Euler(0.82, Math.PI / 2 - 0.0004, 1.3))
    .toArray();
  it('restores the imported quaternion even near gimbal lock', async () => {
    const root = cloneWithMaterials(await loadSkeleton());
    root.getObjectByName('Hip')!.quaternion.fromArray(rotation);
    const original = worldPosition(root, 'Sword');
    applyGlbNodeOverrides(root, [
      frameOverride(SKELETON, { rawProperties: { 'bones/0/position': 'Vector3(0,2,0)' } }),
    ]);
    applyGlbNodeOverrides(root, []);
    expect(worldPosition(root, 'Sword')).toEqual(original);
  });

  it('keeps a pose quaternion near gimbal lock', async () => {
    const root = await loadSkeleton();
    const rawProperties = { 'bones/0/rotation': 'Quaternion(' + rotation.join(', ') + ')' };
    applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties })]);
    expect(root.getObjectByName('Hip')!.matrix.elements[4]).toBeCloseTo(-0.0003854334, 7);
  });
});
