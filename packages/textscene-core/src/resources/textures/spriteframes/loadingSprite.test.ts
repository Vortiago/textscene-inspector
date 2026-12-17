import { describe, expect, it } from 'vitest';
import { animationAfterFrames, loadedSprite, LoadingSprite } from './loadingSprite';
import type { SpriteFramesAnimation } from './types';

const names = (...keys: string[]) => new Map(keys.map((name) => [name, null]));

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
  it.each([
    ['keeps a name the frames hold', names('run', 'default'), 'default', 'default'],
    ['picks the first animation for a name the frames lack', names('run', 'idle'), 'default', 'run'],
    ['picks the first animation for a cleared name', names('run', 'idle'), '', 'run'],
    ['clears the name for frames with no animation', names(), 'default', ''],
  ])('%s', (_case, animations, name, held) => {
    expect(animationAfterFrames(animations, name)).toBe(held);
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
    const sprite = loadedSprite(texts, FRAMES);
    expect([sprite.animation, sprite.frame]).toEqual([animation, frame]);
  });

  it('keeps the frame of an unchanged SpriteFrames written again', () => {
    const sprite = loadedSprite([FRAMES_TEXT, ['frame', '2'], FRAMES_TEXT], FRAMES);
    expect(sprite.frame).toBe(2);
  });

  it('reads frame_progress at any point', () => {
    expect(loadedSprite([['frame_progress', '0.5'], FRAMES_TEXT], FRAMES).progress).toBe(0);
    expect(loadedSprite([FRAMES_TEXT, ['frame_progress', '0.5']], FRAMES).progress).toBe(0.5);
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
});
