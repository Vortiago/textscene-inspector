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
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { RIG_GLB } from '../../../resources/formats/glb/testing/rigGlb';
import type { TscnNode } from '../../../parser/types';
import { flattenGlbObjects } from './glbHierarchy';
import { applyGlbNodeOverrides } from './glbNodeOverrides';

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

/** Whether three draws `object`: no object from it to the root is hidden. */
function isDrawn(object: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) if (!node.visible) return false;
  return true;
}

afterEach(() => vi.restoreAllMocks());

describe('applyGlbNodeOverrides on a Skeleton3D', () => {
  it('hides the bones’ content and the skinned mesh with visible = false', async () => {
    const { root, entries, sword, body } = await loadRig();

    applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties: { visible: 'false' } })], entries);

    expect([isDrawn(sword), isDrawn(body)]).toEqual([false, false]);
  });

  it('leaves the node above it drawn', async () => {
    const { root, entries } = await loadRig();

    applyGlbNodeOverrides(root, [frameOverride(SKELETON, { rawProperties: { visible: 'false' } })], entries);

    expect(isDrawn(root.getObjectByName('Armature')!)).toBe(true);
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

    expect([isDrawn(sword), isDrawn(body)]).toEqual([false, true]);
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
  return createGLBMesh(bytes, {
    ...NO_SIDECAR,
    naming: { ...NO_SIDECAR.naming, importAsSkeletonBones: asBones },
  });
}

function worldPosition(root: THREE.Object3D, name: string) {
  return root.getObjectByName(name)!.getWorldPosition(new THREE.Vector3()).toArray();
}

describe('an imported skeleton pose', () => {
  const turn = 'Quaternion(0, 0, 0.5, 0.866025)';
  const rest = 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 0)';
  const move = frameOverride(SKELETON, { rawProperties: { 'bones/0/position': 'Vector3(0.5, 1, 0)' } });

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
