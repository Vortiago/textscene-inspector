import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import type { TscnNode } from '../../../parser/types';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { skinnedRigGlb } from '../../../resources/formats/glb/testing/skinnedRigGlb';
import { flattenGlbObjects } from './glbHierarchy';
import { hiddenGlbNodes, writeGlbVisibility } from './glbVisibility';
import type { AnimatedVisible } from './useAnimatedGlbVisibility';

const HIDDEN = { extensions: { KHR_node_visibility: { visible: false } } };
const MODEL = nodesGlb([
  { name: 'Hidden', mesh: 0, ...HIDDEN },
  { name: 'Shown', mesh: 0 },
]);
const RIG = skinnedRigGlb([0, 0, 0], { bodyChild: true });
const SKELETON = 'Armature/Skeleton3D';

function heading(path: string, visible: string): TscnNode {
  const cut = path.lastIndexOf('/');
  return {
    name: path.slice(cut + 1),
    type: '',
    ...(cut > 0 && { instanceSubPath: path.slice(0, cut) }),
    overridesExistingNode: true,
    properties: {},
    rawProperties: { visible },
    children: [],
  };
}

async function load(data: ArrayBuffer) {
  const root = await createGLBMesh(data, NO_SIDECAR);
  return { root, entries: flattenGlbObjects(root), named: (name: string) => root.getObjectByName(name)! };
}

describe('hiddenGlbNodes', () => {
  it('holds each node that the import hides', async () => {
    const { root, entries, named } = await load(MODEL);
    expect([...hiddenGlbNodes(root, entries, [])]).toEqual([named('Hidden')]);
  });

  it('follows the last heading that writes visible', async () => {
    const { root, entries, named } = await load(MODEL);
    const headings = [heading('Hidden', 'true'), heading('Shown', 'true'), heading('Shown', 'false')];
    expect([...hiddenGlbNodes(root, entries, headings)]).toEqual([named('Shown')]);
  });

  it('names a Skeleton3D by its path', async () => {
    const { root, entries } = await load(RIG);
    expect([...hiddenGlbNodes(root, entries, [heading(SKELETON, 'false')])]).toEqual([SKELETON]);
  });

  it('holds nothing for a heading that writes no bool', async () => {
    const { root, entries } = await load(RIG);
    expect(hiddenGlbNodes(root, entries, [heading('Armature', '"yes"')]).size).toBe(0);
  });

  it('takes a number other than zero as shown', async () => {
    const { root, entries } = await load(MODEL);
    expect(hiddenGlbNodes(root, entries, [heading('Hidden', '3')]).size).toBe(0);
  });
});

describe('writeGlbVisibility', () => {
  const visibleOf = (named: (name: string) => THREE.Object3D, names: string[]) =>
    names.map((name) => named(name).visible);
  const NONE: AnimatedVisible = new Map();

  it('hides what is hidden, and shows it again', async () => {
    const { root, entries, named } = await load(MODEL);
    writeGlbVisibility(root, entries, new Set([named('Shown')]), NONE);
    expect(visibleOf(named, ['Hidden', 'Shown'])).toEqual([true, false]);
    writeGlbVisibility(root, entries, new Set(), NONE);
    expect(visibleOf(named, ['Hidden', 'Shown'])).toEqual([true, true]);
  });

  it('hides the skinned mesh below a hidden Skeleton3D, and not the node that holds its children', async () => {
    const { root, entries, named } = await load(RIG);
    writeGlbVisibility(root, entries, new Set([SKELETON]), NONE);
    expect(visibleOf(named, ['Body', 'Cap', 'Armature'])).toEqual([false, true, true]);
  });

  it('takes a pushed value over the hidden one', async () => {
    const { root, entries, named } = await load(MODEL);
    const pushed: AnimatedVisible = new Map([
      [named('Hidden'), true],
      [named('Shown'), false],
    ]);
    writeGlbVisibility(root, entries, new Set([named('Hidden')]), pushed);
    expect(visibleOf(named, ['Hidden', 'Shown'])).toEqual([true, false]);
  });

  it('hides the root when the set holds it', async () => {
    const { root, entries } = await load(MODEL);
    writeGlbVisibility(root, entries, new Set([root]), NONE);
    expect(root.visible).toBe(false);
  });
});
