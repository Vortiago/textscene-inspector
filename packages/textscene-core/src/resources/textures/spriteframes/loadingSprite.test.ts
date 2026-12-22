import { describe, expect, it } from 'vitest';
import {
  animationAfterFrames,
  loadedSprite,
  LoadingSprite,
  replayedSprite,
  type SpriteWriteReading,
} from './loadingSprite';
import type { SpriteFramesAnimation } from './types';

function clip(name: string, frameCount: number): SpriteFramesAnimation {
  const frames = Array.from({ length: frameCount }, () => null);
  return { name, frames, durations: frames.map(() => 1), fps: 5, loop: true };
}

/** `run` has three frames, `idle` one, `empty` none. */
const FRAMES = new Map([
  ['run', clip('run', 3)],
  ['idle', clip('idle', 1)],
  ['empty', clip('empty', 0)],
]);
const FRAMES_TEXT = ['sprite_frames', 'SubResource("frames")'] as const;

describe('animationAfterFrames', () => {
  it('keeps a name the frames hold', () => {
    expect(animationAfterFrames(FRAMES, 'idle')).toBe('idle');
  });

  it('picks the first animation for a name the frames lack', () => {
    expect(animationAfterFrames(FRAMES, 'fly')).toBe('run');
  });

  it('gives no name for frames with no animation', () => {
    expect(animationAfterFrames(new Map(), 'idle')).toBe('');
  });
});

/** A write whose value is the value itself: a ref, a name or a number. */
const PLAIN: SpriteWriteReading<string | number | undefined> = {
  resourceRef: (value) => (typeof value === 'string' ? value : undefined),
  name: (value) => String(value),
  number: (value, fallback) => (typeof value === 'number' ? value : fallback),
};
const JUMP = new Map([['jump', clip('jump', 2)]]);

describe('replayedSprite', () => {
  it('picks from each SpriteFrames by its own ref', () => {
    const framesAt = (ref: string) => (ref === 'jump' ? JUMP : FRAMES);
    const writes = [
      ['sprite_frames', 'run'],
      ['animation', 'idle'],
      ['sprite_frames', 'jump'],
    ] as const;
    expect(replayedSprite(writes, PLAIN, framesAt).animation).toBe('jump');
  });

  it('holds no frames for a null SpriteFrames', () => {
    const writes = [['sprite_frames', undefined]] as const;
    expect(replayedSprite(writes, PLAIN, () => FRAMES).clip()).toBeUndefined();
  });

  it('truncates a fractional frame as set_frame takes an int', () => {
    const writes = [
      ['sprite_frames', 'run'],
      ['frame', 1.7],
    ] as const;
    expect(replayedSprite(writes, PLAIN, () => FRAMES).frame).toBe(1);
  });
});

describe('loadedSprite', () => {
  it.each([
    ['the first animation for no name', [FRAMES_TEXT], 'run', 0],
    ['a name written below the frames', [FRAMES_TEXT, ['animation', '&"idle"']], 'idle', 0],
    ['a name the frames lack, below them', [FRAMES_TEXT, ['animation', '&"fly"']], 'fly', 0],
    [
      'the first animation where a name above the frames cleared',
      [['animation', '&"idle"'], FRAMES_TEXT],
      'run',
      0,
    ],
    ['a frame written below the frames', [FRAMES_TEXT, ['frame', '2']], 'run', 2],
    ['no frame written above the frames', [['frame', '2'], FRAMES_TEXT], 'run', 0],
    ['the last frame for a frame past the end', [FRAMES_TEXT, ['frame', '9']], 'run', 2],
    [
      'the first frame after a later name',
      [FRAMES_TEXT, ['frame', '2'], ['animation', '&"idle"']],
      'idle',
      0,
    ],
    [
      'the first frame after a later SpriteFrames',
      [FRAMES_TEXT, ['frame', '2'], ['sprite_frames', 'ExtResource("b")']],
      'run',
      0,
    ],
    [
      'no name with null frames',
      [
        ['sprite_frames', 'null'],
        ['animation', '&"idle"'],
      ],
      '',
      0,
    ],
  ] as const)('holds %s', (_case, texts, animation, frame) => {
    const sprite = loadedSprite(texts, () => FRAMES);
    expect([sprite.animation, sprite.frame]).toEqual([animation, frame]);
  });

  it('keeps the default animation where the frames hold it', () => {
    const frames = new Map([...FRAMES, ['default', clip('default', 1)]]);
    expect(loadedSprite([FRAMES_TEXT], () => frames).animation).toBe('default');
  });

  it('holds no name for frames with no animation', () => {
    expect(loadedSprite([FRAMES_TEXT], () => new Map()).animation).toBe('');
  });

  it('keeps the frame of an unchanged SpriteFrames written again', () => {
    const sprite = loadedSprite([FRAMES_TEXT, ['frame', '2'], FRAMES_TEXT], () => FRAMES);
    expect(sprite.frame).toBe(2);
  });

  it('reads frame_progress at any point', () => {
    expect(loadedSprite([['frame_progress', '0.5'], FRAMES_TEXT], () => FRAMES).progress).toBe(0);
    expect(loadedSprite([FRAMES_TEXT, ['frame_progress', '0.5']], () => FRAMES).progress).toBe(0.5);
  });
});

describe('LoadingSprite', () => {
  it('drops a frame while no SpriteFrames is held', () => {
    const sprite = new LoadingSprite();
    sprite.setFrameAndProgress(2, 0.5);
    expect([sprite.frame, sprite.progress]).toEqual([0, 0]);
  });

  it('clamps a negative frame to the first', () => {
    const sprite = new LoadingSprite();
    sprite.setSpriteFrames('SubResource("frames")', FRAMES);
    sprite.setFrameAndProgress(-1, 0.5);
    expect([sprite.frame, sprite.progress]).toEqual([0, 0.5]);
  });

  it('clamps a frame past the end to the last frame of the animation', () => {
    const sprite = new LoadingSprite();
    sprite.setSpriteFrames('SubResource("frames")', FRAMES);
    sprite.setFrameAndProgress(9, 0);
    expect(sprite.frame).toBe(2);
  });

  it('gives the clip of its animation, and none once a null SpriteFrames is set', () => {
    const sprite = new LoadingSprite();
    sprite.setSpriteFrames('SubResource("frames")', FRAMES);
    const held = sprite.clip()?.name;
    sprite.setSpriteFrames(undefined, null);
    expect([held, sprite.clip()]).toEqual(['run', undefined]);
  });
});
