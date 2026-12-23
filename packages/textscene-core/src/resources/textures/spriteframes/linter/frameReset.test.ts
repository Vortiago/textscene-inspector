import { describe, expect, it } from 'vitest';
import { overlayPropertyWrites } from '../../../../parser/overridePropertyWrites';
import { animatedSprite, clip, HOLDS_FRAMES, spriteFrames, TEST_ARM } from '../spriteFrames.testkit';
import { resetFrameReport } from './frameReset';

const LACKS_LOOP = '{ "frames": [], "name": &"walk", "speed": 5.0 }';
const NUMBER_NAME = '{ "frames": [], "loop": true, "name": 5, "speed": 5.0 }';
const WITH_DEFAULT = spriteFrames(`[${clip('default', 1)}, ${clip('walk', 4)}]`);
const WITHOUT_DEFAULT = spriteFrames(`[${clip('walk', 4)}, ${clip('run', 4)}]`);

const reports = (rawProperties: Record<string, string>, frames = WITH_DEFAULT) =>
  resetFrameReport(animatedSprite(rawProperties), [frames], TEST_ARM).map(({ message }) => message);

// Godot 4.6.3 loads both classes on the frame and the progress that each test names.
describe('resetFrameReport', () => {
  it('names a frame above an animation that changes the name', () => {
    expect(reports({ ...HOLDS_FRAMES, frame: '2', animation: '&"walk"' })).toEqual([
      expect.stringMatching(/'frame' is set to 2 .* loads with frame 0/),
    ]);
  });

  it('names a frame above a name the SpriteFrames lacks', () => {
    expect(reports({ ...HOLDS_FRAMES, frame: '2', animation: '&"fly"' })).toHaveLength(1);
  });

  it('names a frame progress above animation, and above frame', () => {
    const progress = { frame_progress: '0.5' };
    expect(reports({ ...HOLDS_FRAMES, ...progress, animation: '&"walk"' })).toEqual([
      expect.stringMatching(/'frame_progress' is set to 0.5 .* loads with frame_progress 0/),
    ]);
    expect(reports({ ...HOLDS_FRAMES, animation: '&"walk"', ...progress, frame: '2' })).toHaveLength(1);
  });

  it('reports nothing in the order Godot writes', () => {
    const written = { ...HOLDS_FRAMES, animation: '&"walk"', frame: '2', frame_progress: '0.5' };
    expect(reports(written)).toEqual([]);
  });

  it('reports nothing for the name the sprite already holds', () => {
    expect(reports({ ...HOLDS_FRAMES, frame_progress: '0.5', animation: '&"default"' })).toEqual([]);
    expect(reports({ ...HOLDS_FRAMES, frame: '2', animation: '&"walk"' }, WITHOUT_DEFAULT)).toEqual([]);
  });

  it('reports nothing for the first frame', () => {
    expect(reports({ ...HOLDS_FRAMES, frame: '0', animation: '&"walk"' })).toEqual([]);
  });

  it('reports nothing where a later write sets the frame again', () => {
    const file = { ...HOLDS_FRAMES, frame: '2', animation: '&"walk"' };
    expect(reports(overlayPropertyWrites(file, { frame: '3' }))).toEqual([]);
  });

  it.each(['[]', 'Array[Dictionary]([])', `[${LACKS_LOOP}]`, '[1]', 'null', '{}'])(
    'names a frame above animation where %s stores no animation',
    (animations) => {
      expect(
        reports({ ...HOLDS_FRAMES, frame: '2', animation: '&"walk"' }, spriteFrames(animations))
      ).toEqual([expect.stringMatching(/'frame' is set to 2 .* loads with frame 0/)]);
    }
  );

  it('names a frame above animation where the list holds only a name that is no string', () => {
    const written = { ...HOLDS_FRAMES, frame: '2', animation: '&"walk"' };
    expect(reports(written, spriteFrames(`[${NUMBER_NAME}]`))).toHaveLength(1);
  });

  it('names a frame above animation where the frames stand in a typed array', () => {
    const typed = `[${clip('default', 1)}, ${clip('walk', 4).replace(/\[(.*)\]/, 'Array[Dictionary]([$1])')}]`;
    expect(reports({ ...HOLDS_FRAMES, frame: '2', animation: '&"walk"' }, spriteFrames(typed))).toHaveLength(
      1
    );
  });

  it('names a frame progress above sprite_frames where it stores no animation', () => {
    expect(reports({ frame_progress: '0.5', ...HOLDS_FRAMES }, spriteFrames('[]'))).toEqual([
      expect.stringMatching(/'frame_progress' is set to 0.5 .* loads with frame_progress 0/),
    ]);
  });

  it('reports nothing where an empty list leaves the frame', () => {
    const written = { ...HOLDS_FRAMES, animation: '&"walk"', frame: '2' };
    expect(reports(written, spriteFrames('[]'))).toEqual([]);
    expect(reports({ ...HOLDS_FRAMES, frame: '2', animation: '&""' }, spriteFrames('[]'))).toEqual([]);
  });

  it('leaves a frame above sprite_frames to the report on the empty slot', () => {
    expect(reports({ frame: '2', ...HOLDS_FRAMES, animation: '&"walk"' })).toEqual([]);
  });

  it('reports nothing for animations it cannot read', () => {
    const lines = { frame: '2', animation: '&"walk"' };
    expect(reports({ sprite_frames: 'ExtResource("1")', ...lines })).toEqual([]);
    expect(reports({ sprite_frames: 'SubResource("2")', ...lines })).toEqual([]);
    expect(reports({ ...HOLDS_FRAMES, ...lines }, spriteFrames('nonsense'))).toEqual([]);
  });
});
