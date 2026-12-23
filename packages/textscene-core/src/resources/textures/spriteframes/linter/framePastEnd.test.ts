import { describe, expect, it } from 'vitest';
import { animatedSprite, clip, HOLDS_FRAMES, spriteFrames, TEST_ARM } from '../spriteFrames.testkit';
import { framePastEndReport } from './framePastEnd';
import { resetFrameReport } from './frameReset';

const WALK = { ...HOLDS_FRAMES, animation: '&"walk"' };

const reports = (rawProperties: Record<string, string>, frames = spriteFrames(`[${clip('walk', 4)}]`)) =>
  framePastEndReport(animatedSprite(rawProperties), [frames], TEST_ARM).map(({ message }) => message);

// Godot 4.6.3 loads both classes on the frame that each test names.
describe('framePastEndReport', () => {
  it('names a frame past the last one, with the frame that Godot keeps', () => {
    expect(reports({ ...WALK, frame: '9' })).toEqual([
      `Property 'frame' is set to 9, but the animation "walk" has 4 frame(s), so the node loads with frame 3.`,
    ]);
  });

  it('takes the last frame, and leaves a negative frame to its validator', () => {
    expect(reports({ ...WALK, frame: '3' })).toEqual([]);
    expect(reports({ ...WALK, frame: '-2' })).toEqual([]);
  });

  it('names a frame of an animation with no frames, which loads frame 0', () => {
    expect(reports({ ...WALK, frame: '2' }, spriteFrames(`[${clip('walk', 0)}]`))).toEqual([
      expect.stringMatching(/"walk" has 0 frame\(s\), so the node loads with frame 0/),
    ]);
  });

  it('names a frame of the default animation where the SpriteFrames stores no list', () => {
    expect(reports({ ...HOLDS_FRAMES, frame: '2' }, spriteFrames())).toEqual([
      expect.stringContaining('"default" has 0 frame(s)'),
    ]);
  });

  it('judges the first animation where no line sets one', () => {
    expect(reports({ ...HOLDS_FRAMES, frame: '9' }, spriteFrames(`[${clip('run', 2)}]`))).toEqual([
      expect.stringMatching(/"run" has 2 frame\(s\), so the node loads with frame 1/),
    ]);
  });

  it('reports nothing where the SpriteFrames lacks the animation, which keeps the frame', () => {
    expect(reports({ ...HOLDS_FRAMES, animation: '&"fly"', frame: '9' })).toEqual([]);
    expect(reports({ ...WALK, frame: '9' }, spriteFrames('[]'))).toEqual([]);
  });

  it('reports nothing for animations it cannot read', () => {
    expect(reports({ ...WALK, sprite_frames: 'ExtResource("1")', frame: '9' })).toEqual([]);
    expect(reports({ ...WALK, frame: '9' }, spriteFrames('nonsense'))).toEqual([]);
  });

  it('leaves a frame above sprite_frames to the report on the empty slot', () => {
    expect(reports({ frame: '9', ...WALK })).toEqual([]);
  });

  it.each([
    ['a clip with frames', 4, 'reset'],
    ['a clip with one frame', 1, 'past the end'],
  ])('gives a frame above the animation one report: %s', (_case, frameCount, owner) => {
    const written = { ...HOLDS_FRAMES, frame: '9', animation: '&"walk"' };
    const frames = spriteFrames(`[${clip('default', 1)}, ${clip('walk', frameCount)}]`);
    const reset = resetFrameReport(animatedSprite(written), [frames], TEST_ARM);
    expect([reset.length, reports(written, frames).length]).toEqual(owner === 'reset' ? [1, 0] : [0, 1]);
  });
});
