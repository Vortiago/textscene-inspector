/**
 * The tracks of a clip sorted by what plays them. Which node a path names decides it: one subname
 * on a Skeleton3D is a bone, and the same path on any other node moves the node.
 */

import { describe, expect, it } from 'vitest';
import { AnimationInterpolation, AnimationUpdateMode } from '../../../godot/scene/animation.js';
import type { GodotAnimation } from './animationResolver';
import { splitTracks, type TrackScene } from './drivenTracks';
import type { GodotTrack } from './trackParser';

const SCENE: TrackScene = {
  scenePathOf: (targetPath) => (targetPath.startsWith('Away') ? null : `Root/${targetPath}`),
  isSkeleton: (scenePath) => scenePath === 'Root/Skeleton3D',
};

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

function clip(...tracks: GodotTrack[]): GodotAnimation {
  return { name: 'a', length: 5, loopMode: 0, step: 0.1, tracks };
}

const FADE = (overrides: Partial<GodotTrack> = {}) =>
  track({
    type: 'value',
    targetPath: 'Decal',
    subnames: [],
    property: 'modulate',
    keys: [
      { time: 0, transition: 1, value: [1, 1, 1, 1] },
      { time: 5, transition: 1, value: [1, 1, 1, 0] },
    ],
    ...overrides,
  });

describe('splitTracks', () => {
  it('gives a track with one subname on a Skeleton3D to the bones', () => {
    const driven = splitTracks(clip(track({})), SCENE);

    expect(driven.bones.map(({ skeletonPath, bone }) => [skeletonPath, bone])).toEqual([
      ['Root/Skeleton3D', 'b1'],
    ]);
    expect(driven.mixer.tracks).toEqual([]);
  });

  it('leaves a track with one subname on any other node to the mixer, as Godot moves the node', () => {
    const onNode = track({ targetPath: 'Mesh', subnames: ['b1'] });

    const driven = splitTracks(clip(onNode), SCENE);

    expect(driven.mixer.tracks).toEqual([onNode]);
    expect(driven.bones).toEqual([]);
  });

  it('leaves a track with two subnames on a Skeleton3D to the mixer, which moves the skeleton node', () => {
    const twoNames = track({ subnames: ['b1', 'x'] });

    expect(splitTracks(clip(twoNames), SCENE).mixer.tracks).toEqual([twoNames]);
  });

  it('leaves a track with no subname on a Skeleton3D to the mixer', () => {
    const none = track({ subnames: [] });

    expect(splitTracks(clip(none), SCENE).mixer.tracks).toEqual([none]);
  });

  it('keeps a track whose path leaves the scene with the mixer, whose builder warns and drops it', () => {
    const away = track({ targetPath: 'Away' });
    const awayFade = FADE({ targetPath: 'Away' });

    expect(splitTracks(clip(away, awayFade), SCENE).mixer.tracks).toEqual([away, awayFade]);
  });

  it('groups the tracks of one bone, in track order, and the tracks of two bones apart', () => {
    const rotation = track({
      type: 'rotation_3d',
      property: 'quaternion',
      keys: [{ time: 0, transition: 1, value: [0, 0, 0, 1] }],
    });
    const second = track({ subnames: ['b2'] });

    const { bones } = splitTracks(clip(track({}), rotation, second, track({})), SCENE);

    expect(bones.map(({ bone, positions, rotations }) => [bone, positions.length, rotations.length])).toEqual(
      [
        ['b1', 2, 1],
        ['b2', 1, 0],
      ]
    );
  });

  it('gives a continuous value track a sampler that lerps between the keys', () => {
    const { values, mixer } = splitTracks(clip(FADE()), SCENE);

    expect(mixer.tracks).toEqual([]);
    expect(values.map(({ path, property }) => [path, property])).toEqual([['Root/Decal', 'modulate']]);
    expect(values[0]!.sample(2.5, false)).toEqual([1, 1, 1, 0.5]);
  });

  it('pushes a self_modulate track as it pushes a modulate track', () => {
    const [tint] = splitTracks(clip(FADE({ property: 'self_modulate' })), SCENE).values;

    expect(tint!.key).toBe('Root/Decal:self_modulate');
    expect(tint!.sample(2.5, false)).toEqual([1, 1, 1, 0.5]);
  });

  it('holds the endpoint keys before the start and after the end of a value track', () => {
    const [fade] = splitTracks(clip(FADE()), SCENE).values;

    expect(fade!.sample(-1, false)).toEqual([1, 1, 1, 1]);
    expect(fade!.sample(10, false)).toEqual([1, 1, 1, 0]);
  });

  it('holds the earlier key for nearest interpolation, and for a discrete update mode', () => {
    const [nearest] = splitTracks(clip(FADE({ interp: 0 })), SCENE).values;
    const [discrete] = splitTracks(clip(FADE({ updateMode: AnimationUpdateMode.DISCRETE })), SCENE).values;

    expect(nearest!.sample(4, false)).toEqual([1, 1, 1, 1]);
    expect(discrete!.sample(4, false)).toEqual([1, 1, 1, 1]);
  });

  it('eases and splines a value track as Godot does: transition 2 bends the span and cubic leaves the line', () => {
    const eased = FADE({
      interp: 2,
      keys: [
        { time: 0, transition: 2, value: [0, 0, 0, 0] },
        { time: 2, transition: 1, value: [1, 1, 1, 1] },
        { time: 4, transition: 1, value: [0, 0, 0, 0] },
      ],
    });
    const [target] = splitTracks(clip(eased), SCENE).values;

    expect(target!.sample(1, false)![0]).not.toBeCloseTo(0.5, 2);
  });

  it('steps a discrete frame track and gives the stepped key as a one-tuple', () => {
    const frame = track({
      type: 'value',
      targetPath: 'Sprite',
      subnames: [],
      property: 'frame',
      updateMode: AnimationUpdateMode.DISCRETE,
      keys: [
        { time: 0, transition: 1, value: 0 },
        { time: 1, transition: 1, value: 3 },
      ],
    });
    const [target] = splitTracks(clip(frame), SCENE).values;

    expect(target!.sample(0.5, false)).toEqual([0]);
    expect(target!.sample(1.5, false)).toEqual([3]);
  });

  it('shows the key a discrete track last crossed while a ping-pong runs back', () => {
    const flipbook = (updateMode: number) =>
      track({
        type: 'value',
        targetPath: 'Sprite',
        subnames: [],
        property: 'frame',
        updateMode,
        keys: [
          { time: 0, transition: 1, value: 0 },
          { time: 1, transition: 1, value: 1 },
          { time: 2, transition: 1, value: 2 },
        ],
      });
    const sampleOf = (updateMode: number) => splitTracks(clip(flipbook(updateMode)), SCENE).values[0]!.sample;
    const discrete = sampleOf(AnimationUpdateMode.DISCRETE);
    const continuous = sampleOf(AnimationUpdateMode.CONTINUOUS);

    expect([discrete(1.5, false), discrete(1.5, true)]).toEqual([[1], [2]]);
    expect([continuous(1.4, false), continuous(1.4, true)]).toEqual([[1], [1]]);
  });

  it('returns null for a value track with no key to give', () => {
    const [target] = splitTracks(clip(FADE({ keys: [] })), SCENE).values;

    expect(target!.sample(1, false)).toBeNull();
  });

  // The values are what Godot 4.6.3 gives for the same keys.
  it.each([
    ['visible', AnimationInterpolation.NEAREST, [false, true, false], [0, 0, 1, 1, 1, 1, 0]],
    ['visible', AnimationInterpolation.LINEAR, [false, true, false], [0, 1, 1, 1, 1, 0, 0]],
    ['disabled', AnimationInterpolation.LINEAR, [false, true, false], [0, 1, 1, 1, 1, 0, 0]],
    ['frame', AnimationInterpolation.NEAREST, [0, 4, 1], [0, 0, 4, 4, 4, 4, 1]],
    ['frame', AnimationInterpolation.LINEAR, [0, 4, 1], [1, 2, 4, 3, 3, 2, 1]],
    ['frame', AnimationInterpolation.LINEAR, [0, 7, 7, 6], [2, 4, 7, 7, 7, 7, 7]],
    ['frame', AnimationInterpolation.CUBIC, [0, 7, 7, 6], [1, 3, 7, 8, 8, 7, 7]],
  ])('blends a continuous %s track at interpolation %i and rounds it', (property, interp, keys, played) => {
    const flips = track({
      type: 'value',
      targetPath: 'Decal',
      subnames: [],
      property,
      interp,
      updateMode: AnimationUpdateMode.CONTINUOUS,
      keys: keys.map((value, time) => ({ time, transition: 1, value })),
    });
    const [value] = splitTracks(clip(flips), SCENE).values;
    const times = [0.3, 0.5, 1, 1.4, 1.5, 1.6, 2];

    expect(times.map((time) => value!.sample(time, false)![0])).toEqual(played);
  });

  it.each([false, true])(
    'gives the key of a discrete track as it stands, moving back: %s',
    (isMovingBack) => {
      const shown = track({
        type: 'value',
        targetPath: 'Decal',
        subnames: [],
        property: 'visible',
        updateMode: AnimationUpdateMode.DISCRETE,
        keys: [{ time: 0, transition: 1, value: 0.25 }],
      });
      const [value] = splitTracks(clip(shown), SCENE).values;

      expect(value!.sample(0, isMovingBack)).toEqual([0.25]);
    }
  );

  it('gives the array of a held key where the property needs no cast', () => {
    const [fade] = splitTracks(clip(FADE({ interp: AnimationInterpolation.NEAREST })), SCENE).values;

    expect(fade!.sample(0.2, false)).toBe(fade!.sample(0.3, false));
  });

  it('keys each value by its node and property, once', () => {
    const [fade] = splitTracks(clip(FADE()), SCENE).values;

    expect(fade!.key).toBe('Root/Decal:modulate');
  });
});
