/**
 * The bone tracks of a clip and the poses they write at a time. The sampling itself is tested
 * against Godot in `animationTrackSampler.test.ts`; these tests read what a clip hands the skeletons.
 */

import { describe, expect, it } from 'vitest';
import type { AnimatedPose } from '../../3d/skeleton3d/skeletonPose';
import { boneTracksOf, sampleBonePoses, type BoneTrackSource } from './boneTracks';
import type { GodotTrack } from './trackParser';

const SKELETON = 'Root/Skeleton3D';
const ANIMATION = { length: 1, loopMode: 0 };

function track(overrides: Partial<GodotTrack>): GodotTrack {
  return {
    type: 'position_3d',
    targetPath: 'Skeleton3D',
    subnames: ['b1'],
    property: 'position',
    interp: 1,
    loopWrap: true,
    keys: [
      { time: 0, transition: 1, value: [0, 0, 0] },
      { time: 1, transition: 1, value: [2, 4, 6] },
    ],
    ...overrides,
  };
}

const rotation = (bone: string): GodotTrack =>
  track({
    type: 'rotation_3d',
    property: 'quaternion',
    subnames: [bone],
    keys: [
      { time: 0, transition: 1, value: [0, 0, 0, 1] },
      { time: 1, transition: 1, value: [0, 0, 1, 0] },
    ],
  });

/** The tracks, each on the skeleton `Root/<its target path>`. */
function sources(...tracks: GodotTrack[]): BoneTrackSource[] {
  return tracks.map((t) => ({ track: t, skeletonPath: `Root/${t.targetPath}` }));
}

describe('boneTracksOf', () => {
  it('groups the tracks that name one bone, in track order', () => {
    const grouped = boneTracksOf(sources(track({}), rotation('b1'), track({})), ANIMATION);

    expect(grouped.map(({ skeletonPath, bone }) => [skeletonPath, bone])).toEqual([[SKELETON, 'b1']]);
    expect(grouped[0]!.positions).toHaveLength(2);
    expect(grouped[0]!.rotations).toHaveLength(1);
  });

  it('keeps the bones of one skeleton, and two skeletons, apart', () => {
    const grouped = boneTracksOf(
      sources(track({}), track({ subnames: ['b2'] }), track({ targetPath: 'Other' })),
      ANIMATION
    );

    expect(grouped.map(({ skeletonPath, bone }) => [skeletonPath, bone])).toEqual([
      [SKELETON, 'b1'],
      [SKELETON, 'b2'],
      ['Root/Other', 'b1'],
    ]);
  });

  it('sorts a track into position, rotation or scale by its property', () => {
    const [bone] = boneTracksOf(sources(track({}), rotation('b1'), track({ property: 'scale' })), ANIMATION);

    expect([bone!.positions.length, bone!.rotations.length, bone!.scales.length]).toEqual([1, 1, 1]);
  });
});

describe('sampleBonePoses', () => {
  const step = { delta: 0.25, restarts: false };
  const posesOf = (time: number, ...tracks: GodotTrack[]) => {
    const poses = new Map<string, AnimatedPose>();
    sampleBonePoses(boneTracksOf(sources(...tracks), ANIMATION), time, poses, step, new Map());
    return poses;
  };

  it('writes each sampled part to its bone, and leaves a part no track keys out of the pose', () => {
    const pose = posesOf(0.5, track({})).get(SKELETON)!.bones.get('b1')!;

    expect(pose).toEqual({ position: [{ x: 1, y: 2, z: 3 }] });
  });

  it('gathers the parts of one bone, and the bones of one skeleton', () => {
    const poses = posesOf(0, track({}), rotation('b1'), rotation('b2'));

    expect([...poses.get(SKELETON)!.bones.keys()]).toEqual(['b1', 'b2']);
    const keyedParts = Object.entries(poses.get(SKELETON)!.bones.get('b1')!).filter(([, tracks]) => tracks);
    expect(keyedParts.map(([part]) => part)).toEqual(['position', 'rotation']);
  });

  it('keeps one value for each track of a part, for the accumulation of two tracks on one bone', () => {
    const second = track({ keys: [{ time: 0, transition: 1, value: [1, 1, 1] }] });

    expect(posesOf(0, track({}), second).get(SKELETON)!.bones.get('b1')!.position).toEqual([
      { x: 0, y: 0, z: 0 },
      { x: 1, y: 1, z: 1 },
    ]);
  });

  it('keeps the skeletons apart', () => {
    const poses = posesOf(0, track({}), track({ targetPath: 'Other' }));

    expect(poses.get(SKELETON)!.step).toBe(step);
    expect([...poses.keys()]).toEqual([SKELETON, 'Root/Other']);
  });

  it('writes nothing for a track whose every key lies past the clip length', () => {
    const late = track({ keys: [{ time: 5, transition: 1, value: [1, 1, 1] }] });

    expect(posesOf(0.5, late).size).toBe(0);
  });

  it('rounds key values to float32, which is what Animation stores', () => {
    const exact = track({ keys: [{ time: 0, transition: 1, value: [0.1, 0, 0] }] });

    expect(posesOf(0, exact).get(SKELETON)!.bones.get('b1')!.position![0]!.x).toBe(Math.fround(0.1));
  });

  it('reuses the pose of a bone between samples, and hands each sample a new map for the skeleton', () => {
    const tracks = boneTracksOf(sources(track({})), ANIMATION);
    const first = new Map<string, AnimatedPose>();
    const second = new Map<string, AnimatedPose>();

    const playback = new Map<string, AnimatedPose['playback']>();
    sampleBonePoses(tracks, 0, first, step, playback);
    const firstPose = first.get(SKELETON)!.bones.get('b1');
    sampleBonePoses(tracks, 1, second, step, playback);
    expect(second.get(SKELETON)!.playback).toBe(first.get(SKELETON)!.playback);

    expect(second.get(SKELETON)).not.toBe(first.get(SKELETON));
    expect(second.get(SKELETON)!.bones.get('b1')).toBe(firstPose);
    expect(firstPose!.position).toEqual([{ x: 2, y: 4, z: 6 }]);
  });
});
