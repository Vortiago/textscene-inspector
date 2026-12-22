import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { surfaceIndexOf } from './surfaceIndex';

function groupsOf(count: number): THREE.GeometryGroup[] {
  const geometry = new THREE.BufferGeometry();
  for (let index = 0; index < count; index++) geometry.addGroup(index * 3, 3, index);
  return geometry.groups;
}

describe('surfaceIndexOf', () => {
  it("gives a group's place among the geometry's groups", () => {
    const groups = groupsOf(4);

    expect(surfaceIndexOf(groups, groups[2]!)).toBe(2);
  });

  it('finds a group added after an earlier lookup', () => {
    const groups = groupsOf(2);
    surfaceIndexOf(groups, groups[0]!);
    groups.push({ start: 6, count: 3, materialIndex: 2 });

    expect(surfaceIndexOf(groups, groups[2]!)).toBe(2);
  });

  it('finds a group that another took the place of, in as many groups (edge case)', () => {
    const groups = groupsOf(3);
    surfaceIndexOf(groups, groups[2]!);
    groups.push(groups.shift()!);

    expect(groups.map((group) => surfaceIndexOf(groups, group))).toEqual([0, 1, 2]);
  });

  it('gives -1 for a group the geometry does not hold (edge case)', () => {
    expect(surfaceIndexOf(groupsOf(2), { start: 0, count: 3 })).toBe(-1);
  });
});
