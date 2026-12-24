import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { TscnNode } from '../../../parser/types';
import { cloneWithMaterials, createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { skinnedRigGlb } from '../../../resources/formats/glb/testing/skinnedRigGlb';
import { updateAsDrawnFrame } from '../../testing/drawnFrame';
import { anchorTopLevelNodes, releaseTopLevelNodes } from './glbTopLevel';
import { buildTestGlbGraph, worldVertex } from './glbGraph.testkit';
import { flattenGlbObjects } from './glbHierarchy';

const heading = (top_level: string, name = 'Body'): TscnNode => ({
  name,
  type: '',
  rawProperties: { top_level },
  properties: {},
  children: [],
  overridesExistingNode: true,
});

/** `Body` beside `Other` in a GLB at x 10. */
function glbAtTen() {
  const root = buildTestGlbGraph(['Body', 'Other']);
  root.position.x = 10;
  const body = root.children[0]!;
  const worldX = () => {
    updateAsDrawnFrame(root);
    return new THREE.Vector3().setFromMatrixPosition(body.matrixWorld).x;
  };
  const names = () => root.children.map(({ name }) => name);
  return { root, entries: flattenGlbObjects(root), body, worldX, names };
}

describe('anchorTopLevelNodes', () => {
  it('stands a top_level node in world space', () => {
    const { entries, worldX } = glbAtTen();
    anchorTopLevelNodes(entries, [heading('true')], null);
    expect(worldX()).toBe(0);
  });

  it('takes the last of two headings', () => {
    const { entries, worldX } = glbAtTen();
    anchorTopLevelNodes(entries, [heading('true'), heading('false')], null);
    expect(worldX()).toBe(10);
  });

  it('leaves the imported node that has the name of a typed deep child', () => {
    const root = buildTestGlbGraph(['Body/Arm']);
    const arm = root.getObjectByName('Arm')!;
    const added = { ...heading('true', 'Arm'), instanceSubPath: 'Body', overridesExistingNode: false };
    anchorTopLevelNodes(flattenGlbObjects(root), [added], null);
    expect(arm.parent).toBe(root.children[0]);
  });

  it('measures from the world the scene draws in', () => {
    const { entries, worldX } = glbAtTen();
    const world = new THREE.Object3D();
    world.position.x = 3;
    world.updateMatrixWorld();
    anchorTopLevelNodes(entries, [heading('true')], world);
    expect(worldX()).toBe(3);
  });
});

describe('releaseTopLevelNodes', () => {
  it('puts a node back below its parent', () => {
    const { root, entries, body, worldX } = glbAtTen();
    anchorTopLevelNodes(entries, [heading('true')], null);
    releaseTopLevelNodes(entries);
    expect(body.parent).toBe(root);
    expect(worldX()).toBe(10);
  });

  it('puts two siblings back in their order', () => {
    const { entries, names } = glbAtTen();
    anchorTopLevelNodes(entries, [heading('true'), heading('true', 'Other')], null);
    releaseTopLevelNodes(entries);
    expect(names()).toEqual(['Body', 'Other']);
  });

  it('moves nothing where no node is top_level', () => {
    const { entries, body, names } = glbAtTen();
    anchorTopLevelNodes(entries, [heading('false')], null);
    const { parent } = body;
    releaseTopLevelNodes(entries);
    expect(body.parent).toBe(parent);
    expect(names()).toEqual(['Body', 'Other']);
  });
});

/** `Armature` holds the skeleton of the skinned `Body` in a GLB at x 10. */
async function rigAtTen() {
  const root = cloneWithMaterials(await createGLBMesh(skinnedRigGlb([0, 0, 0]), NO_SIDECAR));
  root.position.x = 10;
  const entries = flattenGlbObjects(root);
  const body = root.getObjectByName('Body') as THREE.SkinnedMesh;
  const drawWith = (...headings: TscnNode[]) => {
    releaseTopLevelNodes(entries);
    anchorTopLevelNodes(entries, headings, null);
    updateAsDrawnFrame(root);
  };
  const boundsAfter = (...headings: TscnNode[]) => {
    drawWith(...headings);
    if (!body.boundingSphere) body.computeBoundingSphere();
    return body.boundingSphere!;
  };
  return { root, body, drawWith, boundsAfter };
}

it('leaves a top_level skinned mesh in its place while its armature moves', async () => {
  const { root, body, drawWith } = await rigAtTen();
  drawWith({ ...heading('true'), instanceSubPath: 'Armature/Skeleton3D' });
  expect(worldVertex(body, 0).toArray()).toEqual([0, 0, 0]);
  root.getObjectByName('Armature')!.position.set(0, 7, 0);
  updateAsDrawnFrame(root);
  expect(worldVertex(body, 0).toArray()).toEqual([0, 0, 0]);
});

describe('the bounds three sorts a skinned mesh by', () => {
  const isAtOrigin = (bounds: THREE.Sphere) => bounds.containsPoint(new THREE.Vector3(0.25, 0.25, 0));

  it('follow a node that a heading makes top_level', async () => {
    const { boundsAfter } = await rigAtTen();
    expect(isAtOrigin(boundsAfter())).toBe(false);
    expect(isAtOrigin(boundsAfter(heading('true', 'Armature')))).toBe(true);
  });

  it('follow a node that a heading no longer makes top_level', async () => {
    const { boundsAfter } = await rigAtTen();
    expect(isAtOrigin(boundsAfter(heading('true', 'Armature')))).toBe(true);
    expect(isAtOrigin(boundsAfter())).toBe(false);
  });

  it('stay through an edit that leaves the same nodes top_level', async () => {
    const { boundsAfter } = await rigAtTen();
    const bounds = boundsAfter(heading('true', 'Armature'));
    expect(boundsAfter(heading('true', 'Armature'))).toBe(bounds);
  });
});
