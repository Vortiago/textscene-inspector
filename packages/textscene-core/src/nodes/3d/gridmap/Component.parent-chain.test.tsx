import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { Node3D } from '../../base/node3d/Component';
import { parseNode3D } from '../../base/node3d/parser';
import type { TscnNode } from '../../../parser/types';
import { cellMatrices, renderInstancedTile } from './testing/gridMapCorpus';

const QUARTER_TURN_UP_5 = 'Transform3D(0, 0, 1, 0, 1, 0, -1, 0, 0, 0, 5, 0)';
const DOUBLED_ALONG_10 = 'Transform3D(2, 0, 0, 0, 2, 0, 0, 0, 2, 10, 0, 0)';
const MOVED_3 = 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 3)';

function node3D(name: string, transform: string): TscnNode {
  const attributes = { name, type: 'Node3D' };
  return {
    name,
    type: 'Node3D',
    children: [],
    rawProperties: {},
    properties: parseNode3D({ type: 'node', attributes }, { transform }),
  };
}

function TwoNode3Ds({ children }: { children: ReactNode }) {
  return (
    <Node3D node={node3D('Outer', QUARTER_TURN_UP_5)}>
      <Node3D node={node3D('Inner', DOUBLED_ALONG_10)}>{children}</Node3D>
    </Node3D>
  );
}

describe('<GridMap> below two Node3Ds', () => {
  // Godot 4.6.3: `grid.global_transform * grid.map_to_local(cell)` over the same three transforms.
  it('draws each cell through both transforms and its own, the outer one last', async () => {
    const tile = await renderInstancedTile({
      cells: '0, 0, 0, 1, 0, 0',
      gridMapProperties: { transform: MOVED_3 },
      wrapper: TwoNode3Ds,
    });

    const places = cellMatrices(tile).map((cell) =>
      new THREE.Vector3().setFromMatrixPosition(cell.premultiply(tile.matrixWorld)).round().toArray()
    );

    expect(places).toEqual([
      [8, 7, -12],
      [8, 7, -16],
    ]);
  });
});
