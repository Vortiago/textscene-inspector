import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { instancesAt } from './meshInstances';

describe('instancesAt: the buffer a translated draw reads', () => {
  const instances = instancesAt([
    new THREE.Matrix4().makeTranslation(1, 2, 3),
    new THREE.Matrix4().makeScale(2, 2, 2),
  ]);

  it('holds 3D transforms alone, as a GridMap octant MultiMesh does', () => {
    expect(instances.multiMesh.format).toEqual({ is2D: false, usesColors: false, usesCustomData: false });
  });

  it('writes each matrix as its three rows', () => {
    expect(Array.from(instances.multiMesh.rows())).toEqual([
      1, 0, 0, 1, 0, 1, 0, 2, 0, 0, 1, 3, 2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0,
    ]);
  });
});
