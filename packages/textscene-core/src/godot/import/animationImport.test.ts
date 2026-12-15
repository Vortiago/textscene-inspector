import { describe, expect, it } from 'vitest';
import { AnimationLoopMode } from '../scene/animation.js';
import { importedClip, slicesOf, type ClipImportOptions } from './animationImport.js';

const SUFFIXES_ON: ClipImportOptions = {
  useNameSuffixes: true,
  sidecarLoopModes: new Map(),
  fps: 30,
  slices: new Map(),
};
const SUFFIXES_OFF: ClipImportOptions = { ...SUFFIXES_ON, useNameSuffixes: false };

describe('importedClip, the loop mode the glTF importer set', () => {
  it('keeps LOOP_NONE and the name of a clip the glTF importer did not loop', () => {
    expect(importedClip({ name: 'walk', loops: false }, SUFFIXES_OFF)).toEqual({
      name: 'walk',
      loopMode: AnimationLoopMode.NONE,
    });
  });

  it('keeps LOOP_LINEAR and the name of a clip the glTF importer looped, when name suffixes are off', () => {
    expect(importedClip({ name: 'Walk_Loop', loops: true }, SUFFIXES_OFF)).toEqual({
      name: 'Walk_Loop',
      loopMode: AnimationLoopMode.LINEAR,
    });
  });
});

describe('importedClip, the name suffix rule', () => {
  it.each([
    ['Walk_Loop', 'Walk'],
    ['run-cycle', 'run'],
    ['walk_loop_mode', 'walk'],
    ['walk$loop', 'walk'],
    ['walk_loop_001', 'walk_001'],
  ])('strips the suffix of %s to %s and loops it', (name, stripped) => {
    expect(importedClip({ name, loops: false }, SUFFIXES_ON)).toEqual({
      name: stripped,
      loopMode: AnimationLoopMode.LINEAR,
    });
  });

  it('loops a name that contains $loop mid-name and removes the marker', () => {
    expect(importedClip({ name: 'a$loopb', loops: false }, SUFFIXES_ON)).toEqual({
      name: 'ab',
      loopMode: AnimationLoopMode.LINEAR,
    });
  });

  it('loops Walk$LOOP and keeps its marker, because Godot removes the marker case-sensitively', () => {
    expect(importedClip({ name: 'Walk$LOOP', loops: false }, SUFFIXES_ON)).toEqual({
      name: 'Walk$LOOP',
      loopMode: AnimationLoopMode.LINEAR,
    });
  });

  it('leaves a plain name alone', () => {
    expect(importedClip({ name: 'walk', loops: false }, SUFFIXES_ON)).toEqual({
      name: 'walk',
      loopMode: AnimationLoopMode.NONE,
    });
  });
});

describe('importedClip, the sidecar entry', () => {
  it('replaces the mode of a clip with an entry under its final name', () => {
    const options = {
      ...SUFFIXES_ON,
      sidecarLoopModes: new Map([['Walk', AnimationLoopMode.PINGPONG]]),
    };
    expect(importedClip({ name: 'Walk_Loop', loops: true }, options)).toEqual({
      name: 'Walk',
      loopMode: AnimationLoopMode.PINGPONG,
    });
  });

  it('reads an entry without a loop mode as LOOP_NONE, even for a clip the glTF importer looped', () => {
    const options = {
      ...SUFFIXES_OFF,
      sidecarLoopModes: new Map([['Walk_Loop', AnimationLoopMode.NONE]]),
    };
    expect(importedClip({ name: 'Walk_Loop', loops: true }, options).loopMode).toBe(AnimationLoopMode.NONE);
  });

  it('ignores an entry under a name the clip no longer has', () => {
    const options = {
      ...SUFFIXES_ON,
      sidecarLoopModes: new Map([['Walk_Loop', AnimationLoopMode.NONE]]),
    };
    expect(importedClip({ name: 'Walk_Loop', loops: true }, options).loopMode).toBe(AnimationLoopMode.LINEAR);
  });
});

describe('slicesOf', () => {
  const entry = { 'slices/amount': 2, 'slice_2/name': 'mid', 'slice_2/end_frame': 45 };

  it.each([
    [15, 45, 30],
    [12, 36, 24],
  ])('cuts frames %i to %i at %i fps', (start, end, fps) => {
    expect(slicesOf({ ...entry, 'slice_2/start_frame': start, 'slice_2/end_frame': end }, fps)).toEqual([
      { name: 'mid', from: 0.5, to: 1.5, loopMode: AnimationLoopMode.NONE },
    ]);
  });

  it('stores frame boundaries as float32 seconds', () => {
    expect(slicesOf({ ...entry, 'slice_2/start_frame': 7, 'slice_2/end_frame': 23 }, 30)[0]).toMatchObject({
      from: Math.fround(7 / 30),
      to: Math.fround(23 / 30),
    });
  });

  it.each(['', 'a/b', 'a:b', 'a,b', 'a[b'])('rejects the animation name "%s"', (name) => {
    expect(slicesOf({ ...entry, 'slice_2/name': name }, 30)).toEqual([]);
  });

  it.each([45, 46])('drops a slice starting at %i and ending at 45', (start) => {
    expect(slicesOf({ ...entry, 'slice_2/start_frame': start }, 30)).toEqual([]);
  });

  it.each([undefined, 0, 1])('ignores slices beyond amount %s', (amount) => {
    expect(slicesOf({ ...entry, 'slices/amount': amount }, 30)).toEqual([]);
  });

  it('reads each numbered name only under its canonical key', () => {
    expect(slicesOf({ ...entry, 'slice_02/name': 'zero', 'slice_+2/name': 'plus' }, 30)).toEqual([
      { name: 'mid', from: 0, to: 1.5, loopMode: 0 },
    ]);
  });

  it('reads a sparse list without visiting every missing index', () => {
    expect(slicesOf({ ...entry, 'slices/amount': 1e20 }, 30)).toEqual([
      { name: 'mid', from: 0, to: 1.5, loopMode: 0 },
    ]);
  });
});
