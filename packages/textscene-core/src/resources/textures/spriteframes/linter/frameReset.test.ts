import { describe, expect, it } from 'vitest';
import { groundedArm } from '../../../../linter/ruleArms';
import { overlayPropertyWrites } from '../../../../parser/overridePropertyWrites';
import type { RawNode, TscnInternalResource } from '../../../../parser/types';
import { resetFrameReport } from './frameReset';

const ARM = groundedArm('test-arm', { kind: 'configuration-warning' });
const FRAMES = { sprite_frames: 'SubResource("1")' };

const FRAME = '{ "duration": 1.0, "texture": null }';
const clip = (name: string, frameCount: number) =>
  `{ "frames": [${Array(frameCount).fill(FRAME).join(', ')}], "loop": true, "name": &"${name}", "speed": 5.0 }`;
const LACKS_LOOP = '{ "frames": [], "name": &"walk", "speed": 5.0 }';
const NUMBER_NAME = '{ "frames": [], "loop": true, "name": 5, "speed": 5.0 }';
const spriteFrames = (animations: string): TscnInternalResource => ({
  id: '1',
  type: 'SpriteFrames',
  data: { animations },
});
const WITH_DEFAULT = spriteFrames(`[${clip('default', 1)}, ${clip('walk', 4)}]`);
const WITHOUT_DEFAULT = spriteFrames(`[${clip('walk', 4)}, ${clip('run', 4)}]`);

function reports(rawProperties: Record<string, string>, frames = WITH_DEFAULT): string[] {
  const sprite: RawNode = { name: 'S', type: 'AnimatedSprite3D', children: [], rawProperties };
  return resetFrameReport(sprite, [frames], ARM).map(({ message }) => message);
}

// Godot 4.6.3 loads both classes on the frame and the progress that each test names.
describe('resetFrameReport', () => {
  it('names a frame above an animation that changes the name', () => {
    expect(reports({ ...FRAMES, frame: '2', animation: '&"walk"' })).toEqual([
      expect.stringMatching(/'frame' is set to 2 .* loads with frame 0/),
    ]);
  });

  it('names a frame above a name the SpriteFrames lacks', () => {
    expect(reports({ ...FRAMES, frame: '2', animation: '&"fly"' })).toHaveLength(1);
  });

  it('names a frame progress above animation, and above frame', () => {
    const progress = { frame_progress: '0.5' };
    expect(reports({ ...FRAMES, ...progress, animation: '&"walk"' })).toEqual([
      expect.stringMatching(/'frame_progress' is set to 0.5 .* loads with frame_progress 0/),
    ]);
    expect(reports({ ...FRAMES, animation: '&"walk"', ...progress, frame: '2' })).toHaveLength(1);
  });

  it('reports nothing in the order Godot writes', () => {
    const written = { ...FRAMES, animation: '&"walk"', frame: '2', frame_progress: '0.5' };
    expect(reports(written)).toEqual([]);
  });

  it('reports nothing for the name the sprite already holds', () => {
    expect(reports({ ...FRAMES, frame_progress: '0.5', animation: '&"default"' })).toEqual([]);
    expect(reports({ ...FRAMES, frame: '2', animation: '&"walk"' }, WITHOUT_DEFAULT)).toEqual([]);
  });

  it('reports nothing for the first frame', () => {
    expect(reports({ ...FRAMES, frame: '0', animation: '&"walk"' })).toEqual([]);
  });

  it('reports nothing where a later write sets the frame again', () => {
    const file = { ...FRAMES, frame: '2', animation: '&"walk"' };
    expect(reports(overlayPropertyWrites(file, { frame: '3' }))).toEqual([]);
  });

  it.each(['[]', 'Array[Dictionary]([])', `[${LACKS_LOOP}]`, '[1]', 'null', '{}'])(
    'names a frame above animation where %s stores no animation',
    (animations) => {
      expect(reports({ ...FRAMES, frame: '2', animation: '&"walk"' }, spriteFrames(animations))).toEqual([
        expect.stringMatching(/'frame' is set to 2 .* loads with frame 0/),
      ]);
    }
  );

  it('names a frame above animation where the list holds only a name that is no string', () => {
    const written = { ...FRAMES, frame: '2', animation: '&"walk"' };
    expect(reports(written, spriteFrames(`[${NUMBER_NAME}]`))).toHaveLength(1);
  });

  it('names a frame above animation where the frames stand in a typed array', () => {
    const typed = `[${clip('default', 1)}, ${clip('walk', 4).replace(/\[(.*)\]/, 'Array[Dictionary]([$1])')}]`;
    expect(reports({ ...FRAMES, frame: '2', animation: '&"walk"' }, spriteFrames(typed))).toHaveLength(1);
  });

  it('names a frame progress above sprite_frames where it stores no animation', () => {
    expect(reports({ frame_progress: '0.5', ...FRAMES }, spriteFrames('[]'))).toEqual([
      expect.stringMatching(/'frame_progress' is set to 0.5 .* loads with frame_progress 0/),
    ]);
  });

  it('reports nothing where an empty list leaves the frame', () => {
    const written = { ...FRAMES, animation: '&"walk"', frame: '2' };
    expect(reports(written, spriteFrames('[]'))).toEqual([]);
    expect(reports({ ...FRAMES, frame: '2', animation: '&""' }, spriteFrames('[]'))).toEqual([]);
  });

  it('leaves a frame above sprite_frames to the report on the empty slot', () => {
    expect(reports({ frame: '2', ...FRAMES, animation: '&"walk"' })).toEqual([]);
  });

  it('reports nothing for animations it cannot read', () => {
    const lines = { frame: '2', animation: '&"walk"' };
    expect(reports({ sprite_frames: 'ExtResource("1")', ...lines })).toEqual([]);
    expect(reports({ sprite_frames: 'SubResource("2")', ...lines })).toEqual([]);
    expect(reports({ ...FRAMES, ...lines }, spriteFrames('nonsense'))).toEqual([]);
  });
});
