import { describe, expect, it } from 'vitest';
import { useRef } from 'react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { gridMapOctants, useOctantInstance } from './octantInstance';
import type { CulledInstance } from '../../../r3f/visibilityRange/culledInstance';

const cell = (x: number, item = 0) => ({ x, y: 0, z: 0, item, rot: 0 });

describe('gridMapOctants', () => {
  it('puts the cells of one item in one octant together', () => {
    const octants = gridMapOctants([cell(0), cell(7), cell(8)], 8);

    expect(octants.map((octant) => octant.cells.map((c) => c.x))).toEqual([[0, 7], [8]]);
  });

  it('keeps the items of one octant apart', () => {
    expect(gridMapOctants([cell(0, 0), cell(1, 1)], 8).map((octant) => octant.itemId)).toEqual([0, 1]);
  });

  it('gives no octant for no cells', () => {
    expect(gridMapOctants([], 8)).toEqual([]);
  });
});

describe('useOctantInstance', () => {
  async function mountedInstance(matrices: THREE.Matrix4[]): Promise<CulledInstance> {
    const geometries = [new THREE.BoxGeometry(2, 2, 2)];
    let instance: CulledInstance | undefined;
    function Octant() {
      const gridMapRef = useRef<THREE.Group>(null);
      instance = useOctantInstance(gridMapRef, geometries, matrices);
      return <group ref={gridMapRef} position={[0, 5, 0]} />;
    }
    const renderer = await ReactThreeTestRenderer.create(<Octant />);
    renderer.scene.instance.updateMatrixWorld(true);
    return instance!;
  }

  it("measures every cell's mesh at the GridMap's pose", async () => {
    const instance = await mountedInstance([
      new THREE.Matrix4(),
      new THREE.Matrix4().makeTranslation(10, 0, 0),
    ]);
    const box = new THREE.Box3();

    instance.worldBox(box);

    expect([box.min.toArray(), box.max.toArray()]).toEqual([
      [-1, 4, -1],
      [11, 6, 1],
    ]);
  });

  it("picks LODs at Godot's default bias of 1", async () => {
    expect((await mountedInstance([new THREE.Matrix4()])).lod.bias).toBe(1);
  });

  it('cannot be measured before a mesh loads', async () => {
    expect((await mountedInstance([])).isPlaced).toBe(false);
  });
});
