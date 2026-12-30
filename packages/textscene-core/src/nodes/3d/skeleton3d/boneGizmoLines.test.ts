import { describe, expect, it } from 'vitest';
import type { Transform3D } from '../../../godot/math/transform3d';
import { transform3DFromQuaternionScale } from '../../../godot/math/transform3d';
import { QUATERNION_IDENTITY } from '../../../godot/math/quaternion';
import { boneGizmoLines, type BoneGizmoLines } from './boneGizmoLines';
import { BonePoses, newBone } from './skeletonPose';

const OCTAHEDRON_SEGMENTS = 18;
const AXES_SEGMENTS = 3;

function at(x: number, y: number, z: number): Transform3D {
  return transform3DFromQuaternionScale(QUATERNION_IDENTITY, { x: 1, y: 1, z: 1 }, { x, y, z });
}

function linesOf(bones: { parent: number; rest: Transform3D }[]): BoneGizmoLines | null {
  const table = bones.map((bone, index) => ({ ...newBone(`b${index}`), ...bone }));
  return boneGizmoLines(new BonePoses(table, false).rig);
}

/** Each segment as its two ends, each end with its bone. */
function segments({ positions, bones }: BoneGizmoLines) {
  const vertex = (i: number) => ({
    at: Array.from(positions.subarray(i * 3, i * 3 + 3), (value) => Number(value.toFixed(4)) + 0),
    bone: bones[i],
  });
  return Array.from({ length: bones.length / 2 }, (_, i) => [vertex(i * 2), vertex(i * 2 + 1)] as const);
}

const CHAIN = [
  { parent: -1, rest: at(0, 0, 0) },
  { parent: 0, rest: at(0, 1, 0) },
  { parent: 1, rest: at(0, 2, 0) },
];

// skeleton_3d_editor_plugin.cpp:1784
describe('boneGizmoLines', () => {
  it('draws an octahedron and the axes at both ends for each child bone', () => {
    const lines = linesOf(CHAIN)!;
    expect(segments(lines)).toHaveLength(2 * (OCTAHEDRON_SEGMENTS + 2 * AXES_SEGMENTS));
  });

  it('puts the octahedron points a fifth along the bone and a tenth of its length off it', () => {
    const ring = segments(linesOf(CHAIN)!).slice(24 + 12, 24 + 18);
    const points = ring.map(([from]) => from.at);
    expect(points).toEqual([
      [-0.2, 1.4, 0],
      [0, 1.4, 0.2],
      [0.2, 1.4, 0],
      [0, 1.4, -0.2],
      [0, 1.4, 0.2],
      [0, 1.4, -0.2],
    ]);
  });

  it('moves the tip and the end axes with the child bone, and the rest with the parent', () => {
    const drawn = segments(linesOf(CHAIN)!).slice(0, 24);
    const octahedron = drawn.slice(0, OCTAHEDRON_SEGMENTS).flat();
    const tips = octahedron.filter(({ bone }) => bone === 1);
    expect(tips).toHaveLength(6);
    for (const tip of tips) expect(tip.at).toEqual([0, 1, 0]);
    const axisBones = drawn.slice(OCTAHEDRON_SEGMENTS).map((ends) => ends.map(({ bone }) => bone));
    expect(axisBones).toEqual([...Array(AXES_SEGMENTS).fill([0, 0]), ...Array(AXES_SEGMENTS).fill([1, 1])]);
  });

  it('draws each axis at a tenth of the bone length', () => {
    const [x, y, z] = segments(linesOf(CHAIN)!).slice(24 + 18, 24 + 21);
    expect([x, y, z].map((ends) => ends![1].at)).toEqual([
      [0.2, 1, 0],
      [0, 1.2, 0],
      [0, 1, 0.2],
    ]);
  });

  it('draws nothing where no bone has a child', () => {
    expect(linesOf([])).toBeNull();
    expect(linesOf([{ parent: -1, rest: at(0, 0, 0) }])).toBeNull();
  });

  it('draws the root axes for each child, and the end axes for the last child alone', () => {
    const lines = linesOf([
      { parent: -1, rest: at(0, 0, 0) },
      { parent: 0, rest: at(1, 0, 0) },
      { parent: 0, rest: at(0, 1, 0) },
    ])!;
    expect(segments(lines)).toHaveLength(2 * OCTAHEDRON_SEGMENTS + 3 * AXES_SEGMENTS);
    const endAxes = segments(lines).slice(-AXES_SEGMENTS);
    expect(endAxes.map(([from]) => from)).toEqual(Array(AXES_SEGMENTS).fill({ at: [0, 1, 0], bone: 2 }));
  });

  it('draws the children of a bone before their own children', () => {
    const lines = linesOf([
      { parent: -1, rest: at(0, 0, 0) },
      { parent: 0, rest: at(1, 0, 0) },
      { parent: 1, rest: at(1, 0, 0) },
      { parent: 0, rest: at(0, 1, 0) },
      { parent: 3, rest: at(0, 1, 0) },
    ])!;
    const tips = segments(lines).flatMap(([from, to]) => (from.bone === to.bone ? [] : [to.bone]));
    expect([...new Set(tips.filter((bone) => bone !== 0))]).toEqual([1, 3, 2, 4]);
  });

  it('takes the next basis row where the bone runs along the first', () => {
    const lines = linesOf([
      { parent: -1, rest: at(0, 0, 0) },
      { parent: 0, rest: at(1, 0, 0) },
    ])!;
    const spokeEnds = segments(lines).filter((_, i) => i < 12 && i % 2 === 0);
    expect(spokeEnds.map(([, point]) => point.at)).toEqual([
      [0.2, 0, 0],
      [0.2, 0, 0],
      [0.2, -0.1, 0],
      [0.2, 0.1, 0],
      [0.2, 0, -0.1],
      [0.2, 0, 0.1],
    ]);
  });

  it('takes the next row for a bone along X from a root at an offset no float holds exactly', () => {
    const lines = linesOf([
      { parent: -1, rest: at(0, -0.8, 0) },
      { parent: 0, rest: at(0.9, 0, 0) },
    ])!;
    const [[, onAxis]] = segments(lines) as [ReturnType<typeof segments>[0]];
    expect(onAxis.at).toEqual([0.18, -0.8, 0]);
  });

  it('collapses a bone of no length to a point', () => {
    const lines = linesOf([
      { parent: -1, rest: at(1, 2, 3) },
      { parent: 0, rest: at(0, 0, 0) },
    ])!;
    for (const { at: end } of segments(lines).flat()) expect(end).toEqual([1, 2, 3]);
  });
});
