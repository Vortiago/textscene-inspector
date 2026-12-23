import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import * as logger from '@textscene/utils/logger';
import { ClipBakeBudget } from './applyClipSlices';
import { sliceClip } from './testing/sliceClip';
import { clipLoopMode } from '../../../r3f/animation/clipLoopMode';

const move = new THREE.AnimationClip('move', 2, [
  new THREE.VectorKeyframeTrack('Box.position', [0, 1, 2], [0, 0, 0, 10, 0, 0, 0, 0, 0]),
  new THREE.VectorKeyframeTrack('Box.scale', [0.5, 1.5], [1, 1, 1, 3, 3, 3]),
]);

function cut(name: string, first: number, last: number, fps = 30, loopMode = 0) {
  return { name, from: Math.fround(first / fps), to: Math.fround(last / fps), loopMode };
}

describe('sliceClip against Godot 4.6.3 with the optimizer off', () => {
  it.each([
    {
      slice: cut('first', 0, 30, 30, 1),
      fps: 30,
      duration: 1,
      count: 31,
      last: 1,
      times: [0, 0.1, 0.25, 0.5, 0.75, 1],
      position: [0, 1, 2.5, 5, 7.5, 10],
      scale: [1, 1, 1, 1, 1.5, 2],
    },
    {
      slice: cut('mid', 15, 45, 30, 2),
      fps: 30,
      duration: 1,
      count: 31,
      last: 1,
      times: [0, 0.1, 0.25, 0.5, 0.75, 1],
      position: [5, 6, 7.5, 10, 7.5, 5],
      scale: [1, 1.2, 1.5, 2, 2.5, 3],
    },
    {
      slice: cut('past', 45, 90),
      fps: 30,
      duration: 1.5,
      count: 16,
      last: 0.5,
      times: [0, 0.1, 0.25, 0.5, 1, 1.5],
      position: [5, 4, 2.5, 0, 0, 0],
      scale: [3, 3, 3, 3, 3, 3],
    },
    {
      slice: cut('beyond', 70, 80),
      fps: 30,
      duration: 1 / 3,
      count: 2,
      last: 1 / 3,
      times: [0, 0.1, 0.25, 1 / 3],
      position: [0, 0, 0, 0],
      scale: [3, 3, 3, 3],
    },
    {
      slice: cut('a', 12, 36, 24),
      fps: 24,
      duration: 1,
      count: 25,
      last: 1,
      times: [0, 0.5, 1],
      position: [5, 10, 5],
      scale: [1, 2, 3],
    },
    {
      slice: cut('odd', 7, 23),
      fps: 30,
      duration: 16 / 30,
      count: 17,
      last: 16 / 30,
      times: [0, 0.1, 0.25, 0.5, 16 / 30],
      position: [2.3333, 3.3333, 4.8333, 7.3333, 7.6667],
      scale: [1, 1, 1, 1.4667, 1.5333],
    },
  ])('bakes $slice.name', ({ slice, fps, duration, count, last, times, position, scale }) => {
    const clip = sliceClip(move, [slice], fps)[0]!;
    expect(clip.name).toBe(slice.name);
    expect(clip.duration).toBeCloseTo(duration, 4);
    expect(clipLoopMode(clip)).toBe(slice.loopMode);
    expect(clip.tracks.map((track) => track.name)).toEqual(['Box.position', 'Box.scale']);
    for (const [i, track] of clip.tracks.entries()) {
      expect(track).toBeInstanceOf(THREE.VectorKeyframeTrack);
      expect(track.times).toHaveLength(count);
      expect(track.times[0]).toBe(0);
      expect(track.times.at(-1)).toBeCloseTo(last, 4);
      const interpolant = track.InterpolantFactoryMethodLinear();
      const expected = i === 0 ? position : scale;
      for (const [j, time] of times.entries()) {
        expect(interpolant.evaluate(time)[0]).toBeCloseTo(expected[j]!, 4);
      }
    }
  });
});

describe('sliceClip sampling', () => {
  it('uses spherical interpolation at the cut and outputs a unit quaternion', () => {
    const track = new THREE.QuaternionKeyframeTrack('Box.quaternion', [0, 1], [0, 0, 0, 1, 0, 1, 0, 0]);
    const clip = new THREE.AnimationClip('turn', 1, [track]);
    const rotation = sliceClip(clip, [cut('turn', 1, 3, 4)], 4)[0]!.tracks[0]!;
    expect(rotation).toBeInstanceOf(THREE.QuaternionKeyframeTrack);
    const q = new THREE.Quaternion().fromArray(rotation.values);
    expect(q.length()).toBeCloseTo(1, 6);
    expect(q.y).toBeCloseTo(Math.sin(Math.PI / 8), 6);
    expect(q.w).toBeCloseTo(Math.cos(Math.PI / 8), 6);
  });

  it('bakes a stepped morph track linearly through the off-frame clip end', () => {
    const track = new THREE.NumberKeyframeTrack(
      'Box.morphTargetInfluences',
      [0, 0.375],
      [0, 1],
      THREE.InterpolateDiscrete
    );
    const clip = new THREE.AnimationClip('grow', -1, [track]);
    const weight = sliceClip(clip, [cut('grow', 0, 4, 4)], 4)[0]!.tracks[0]!;
    expect(weight).toBeInstanceOf(THREE.NumberKeyframeTrack);
    expect(weight.getInterpolation()).toBe(THREE.InterpolateLinear);
    expect([...weight.times]).toEqual([0, 0.25, 0.375]);
    expect([...weight.values]).toEqual([0, 0, 1]);
  });

  it('retains only the endpoint when the slice starts at the clip end', () => {
    const clip = sliceClip(move, [cut('tail', 60, 90)], 30)[0]!;
    expect([...clip.tracks[0]!.times]).toEqual([0]);
    expect([...clip.tracks[1]!.values]).toEqual([3, 3, 3]);
  });

  it('keeps the final frame before an off-grid endpoint closer to that frame', () => {
    const source = new THREE.AnimationClip('short', 0.3125, move.tracks);
    const clip = sliceClip(source, [cut('tail', 0, 4, 4)], 4)[0]!;
    expect([...clip.tracks[0]!.times]).toEqual([0, 0.25, 0.3125]);
  });

  it('identifies an invalid sample rate', () => {
    expect(() => sliceClip(move, [cut('short', 0, 1)], 0)).toThrow(/positive animation\/fps, got 0/);
  });

  it('identifies an unsafe start frame separately from the budget', () => {
    expect(() => sliceClip(move, [cut('far', 1e18, 2e18)], 30)).toThrow(/far.*safe integer frames.*30 fps/);
  });

  it('rejects excessive frame ranges before allocating the bake', () => {
    expect(() => sliceClip(move, [cut('huge', 0, 1e12, 1e12)], 1e12)).toThrow(RangeError);
  });
});

describe('asset bake budget', () => {
  it.each(['first', 'b'])('checks both sources before sampling a → %s and b → last', (target) => {
    const tracks = Array.from({ length: 300 }, () => move.tracks[0]!);
    const sources = [
      new THREE.AnimationClip('a', 240, tracks),
      new THREE.AnimationClip('b', target === 'b' ? 1 : 240, tracks),
    ];
    const options = {
      useNameSuffixes: true,
      fps: 90,
      sidecarLoopModes: new Map([['a', 1]]),
      slices: new Map([
        ['a', [cut(target, 0, 21600, 90)]],
        ['b', [cut('last', 0, 21600, 90)]],
      ]),
    };
    const warn = vi.spyOn(logger, 'warn');
    const evaluate = vi.spyOn(THREE.Interpolant.prototype, 'evaluate').mockImplementationOnce(() => {
      throw new Error('sampled before checking the asset budget');
    });
    try {
      const mesh = new THREE.Group();
      mesh.animations = sources;
      new ClipBakeBudget().apply(mesh, options, 'asset.gltf');
      expect(mesh.animations).toBe(sources);
      expect(sources.map(clipLoopMode)).toEqual([0, 0]);
      expect(evaluate).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/asset.gltf.*last.*38925002.*33554432/));
    } finally {
      warn.mockRestore();
      evaluate.mockRestore();
    }
  });
});
