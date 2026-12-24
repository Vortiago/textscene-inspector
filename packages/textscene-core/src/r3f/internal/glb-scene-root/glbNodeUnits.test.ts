import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { identityTransform3D } from '../../../godot/math/transform3d';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { applyRootScale } from '../../../resources/formats/glb/rootScale';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { flattenGlbObjects, glbRows } from './glbHierarchy';
import {
  bakeAbove,
  drawnFactorsOf,
  drawnLocalOf,
  glbRowOf,
  nodeBasisScale,
  nodeLocalOf,
  sceneSizeBelow,
} from './glbNodeUnits';
import { skinnedRigGlb } from '../../../resources/formats/glb/testing/skinnedRigGlb';

/** `Body` holds `Child`, under a root scale of `scale`. */
async function glbScaledBy(scale: number, bake = true) {
  const root = await createGLBMesh(
    nodesGlb([{ name: 'Body', mesh: 0, children: [1] }, { name: 'Child' }]),
    NO_SIDECAR
  );
  applyRootScale(root, { scale, bake });
  const rows = new Map(glbRows(flattenGlbObjects(root)).map((row) => [row.path, row]));
  return { root, body: rows.get('Body')!, child: rows.get('Body/Child')! };
}

/** The rows of a rig whose Skeleton3D is directly below the GLB root, imported at a baked scale of 2. */
async function bareRigDoubled() {
  const root = await createGLBMesh(skinnedRigGlb([0, 0, 0], { isBare: true }), NO_SIDECAR);
  applyRootScale(root, { scale: 2, bake: true });
  return flattenGlbObjects(root);
}

const local = { ...identityTransform3D(), origin: { x: 6, y: 0, z: 0 } };

describe('a GLB with a baked root scale of 2', () => {
  it('puts the bake in the basis of a node at the root', async () => {
    const { body } = await glbScaledBy(2);
    const drawn = drawnLocalOf(body, local);
    expect([drawn.basis_x.x, drawn.origin.x]).toEqual([2, 6]);
    expect(nodeLocalOf(body, drawn)).toEqual(local);
    expect(drawnFactorsOf(body)).toEqual({ position: 1, scale: 2 });
  });

  it('halves the offset of a node below another, whose space already holds the bake', async () => {
    const { child } = await glbScaledBy(2);
    const drawn = drawnLocalOf(child, local);
    expect([drawn.basis_x.x, drawn.origin.x]).toEqual([1, 3]);
    expect(nodeLocalOf(child, drawn)).toEqual(local);
    expect(drawnFactorsOf(child)).toEqual({ position: 0.5, scale: 1 });
  });
});

describe('glbRowOf', () => {
  it('finds the row of a node object', async () => {
    const { root } = await glbScaledBy(2);
    expect(glbRowOf(root.getObjectByName('Child')!)?.path).toBe('Body/Child');
  });

  it('finds none for an object the scene adds below a node', async () => {
    const { child } = await glbScaledBy(2);
    const added = new THREE.Object3D();
    child.object.add(added);
    expect(glbRowOf(added)).toBeUndefined();
  });

  it('finds none for an object outside a GLB', () => {
    expect(glbRowOf(new THREE.Object3D())).toBeUndefined();
  });
});

describe('bakeAbove', () => {
  it('gives the bake to a node below another', async () => {
    expect(bakeAbove((await glbScaledBy(2)).child)).toBe(2);
  });

  it('gives 1 to a node at the root, which holds the bake itself', async () => {
    expect(bakeAbove((await glbScaledBy(2)).body)).toBe(1);
  });

  it('gives 1 to a skinned mesh whose Skeleton3D is directly below the GLB root and draws no bake', async () => {
    const body = glbRows(await bareRigDoubled()).find(({ path }) => path === 'Skeleton3D/Body')!;
    expect(bakeAbove(body)).toBe(1);
  });
});

describe('nodeBasisScale', () => {
  it('takes the bake out of a node and out of its child', async () => {
    const { body, child } = await glbScaledBy(2);
    expect([body, child].map(({ object }) => nodeBasisScale(object))).toEqual([0.5, 0.5]);
  });

  it('is 1 for a Skeleton3D that is directly below the GLB root and draws no bake', async () => {
    const [skeleton] = glbRows(await bareRigDoubled());
    expect([skeleton!.path, nodeBasisScale(skeleton!.transform!)]).toEqual(['Skeleton3D', 1]);
  });

  it('takes the bake out of a BoneAttachment3D, which holds no transform of its own', async () => {
    const root = await createGLBMesh(
      nodesGlb(
        [
          { name: 'Armature', children: [1, 3] },
          { name: 'Hip', children: [2] },
          { name: 'Held', mesh: 0 },
          { name: 'Skinned', mesh: 0, skin: 0 },
        ],
        { skins: [{ joints: [1] }] }
      ),
      NO_SIDECAR
    );
    applyRootScale(root, { scale: 2, bake: true });
    const hip = glbRows(flattenGlbObjects(root)).find(({ kind }) => kind === 'boneAttachment')!;
    expect([hip.transform, nodeBasisScale(hip.object)]).toEqual([null, 0.5]);
  });

  it('is 1 for a node that a scene adds to the import, and outside a GLB', async () => {
    const { body } = await glbScaledBy(2);
    const added = new THREE.Group();
    body.object.add(added);
    expect([added, new THREE.Group()].map(nodeBasisScale)).toEqual([1, 1]);
  });
});

describe('sceneSizeBelow', () => {
  it('takes the bake back below a node', async () => {
    const { root } = await glbScaledBy(2);
    expect(sceneSizeBelow(flattenGlbObjects(root), 'Body')).toBe(0.5);
  });

  it('keeps the size below a path that names no node', async () => {
    const { root } = await glbScaledBy(2);
    expect(sceneSizeBelow(flattenGlbObjects(root), 'Missing')).toBe(1);
  });

  it('keeps the size below a Skeleton3D that is directly below the GLB root and draws no bake', async () => {
    expect(sceneSizeBelow(await bareRigDoubled(), 'Skeleton3D')).toBe(1);
  });
});

describe('a GLB drawn in the units of its nodes', () => {
  it.each([
    ['no scale', 1, true],
    ['the scale on its root', 2, false],
  ])('keeps the local with %s', async (_, scale, bake) => {
    const { body, child } = await glbScaledBy(scale, bake);
    for (const row of [body, child]) {
      expect(drawnLocalOf(row, local)).toEqual(local);
      expect(nodeLocalOf(row, local)).toEqual(local);
      expect(drawnFactorsOf(row)).toEqual({ position: 1, scale: 1 });
    }
  });
});
