import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { identityTransform3D, type Transform3D } from '../../../godot/math/transform3d';
import type { TscnNode } from '../../../parser/types';
import { cloneWithMaterials, createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { flattenGlbObjects } from './glbHierarchy';
import { NO_MOVES, type GlbNodeMoves } from './glbNodeMoves';
import { writeGlbTransforms } from './glbTransformWriter';

const shifted = (x: number): Transform3D => ({ ...identityTransform3D(), origin: { x, y: 0, z: 0 } });

const heading = (x: number): TscnNode => ({
  name: 'Body',
  type: '',
  rawProperties: {},
  properties: { transform: shifted(x) },
  children: [],
  overridesExistingNode: true,
});

const movedTo = (x: number): GlbNodeMoves => new Map([['Body', { local: shifted(x), isCarried: false }]]);

const bodyGlb = () =>
  createGLBMesh(nodesGlb([{ name: 'Body', mesh: 0, translation: [1.5, 0, 0] }]), NO_SIDECAR);

function cloneOf(glb: THREE.Object3D) {
  const root = cloneWithMaterials(glb);
  return { entries: flattenGlbObjects(root), body: root.getObjectByName('Body')! };
}

describe('writeGlbTransforms', () => {
  it('takes a relay over any heading, and the last heading over an earlier one', async () => {
    const { entries, body } = cloneOf(await bodyGlb());
    writeGlbTransforms(entries, [heading(3), heading(4)], NO_MOVES);
    expect(body.position.x).toBe(4);
    writeGlbTransforms(entries, [heading(3)], movedTo(7));
    expect(body.position.x).toBe(7);
    writeGlbTransforms(entries, [], NO_MOVES);
    expect(body.position.x).toBe(1.5);
  });

  it('keeps the pose a clip holds while the written value stays equal', async () => {
    const { entries, body } = cloneOf(await bodyGlb());
    writeGlbTransforms(entries, [heading(3)], NO_MOVES);
    body.position.x = 9;
    writeGlbTransforms(entries, [heading(3)], NO_MOVES);
    expect(body.position.x).toBe(9);
  });

  it('writes one clone of a file and leaves the other', async () => {
    const glb = await bodyGlb();
    const [moved, still] = [cloneOf(glb), cloneOf(glb)];
    writeGlbTransforms(moved.entries, [], movedTo(7));
    writeGlbTransforms(still.entries, [], NO_MOVES);
    expect([moved.body.position.x, still.body.position.x]).toEqual([7, 1.5]);
    writeGlbTransforms(moved.entries, [], NO_MOVES);
    expect(moved.body.position.x).toBe(1.5);
  });

  it('writes nothing for a GLB that still loads', () => {
    expect(() => writeGlbTransforms([], [heading(3)], NO_MOVES)).not.toThrow();
  });
});
