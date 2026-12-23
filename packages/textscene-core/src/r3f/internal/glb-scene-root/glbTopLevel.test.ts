import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { TscnNode } from '../../../parser/types';
import { anchorTopLevelNodes, releaseTopLevelNodes } from './glbTopLevel';
import { buildTestGlbGraph } from './glbGraph.testkit';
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
    root.updateMatrixWorld(true);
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
