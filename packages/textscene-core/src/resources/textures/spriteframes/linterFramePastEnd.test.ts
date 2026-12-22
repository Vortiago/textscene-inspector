import { describe, expect, it } from 'vitest';
import { groundedArm } from '../../../linter/ruleArms';
import type { RawNode, TscnInternalResource } from '../../../parser/types';
import { framePastEndReport } from './linterFramePastEnd';
import { resetFrameReport } from './linterFrameReset';

const ARM = groundedArm('test-arm', { kind: 'configuration-warning' });
const HELD = { sprite_frames: 'SubResource("1")' };
const WALK = { ...HELD, animation: '&"walk"' };

const FRAME = '{ "duration": 1.0, "texture": null }';
const clip = (name: string, frameCount: number) =>
  `{ "frames": [${Array(frameCount).fill(FRAME).join(', ')}], "loop": true, "name": &"${name}", "speed": 5.0 }`;

function sprite(rawProperties: Record<string, string>): RawNode {
  return { name: 'S', type: 'AnimatedSprite2D', children: [], rawProperties };
}
function resources(animations?: string): TscnInternalResource[] {
  return [{ id: '1', type: 'SpriteFrames', data: animations === undefined ? {} : { animations } }];
}
const reports = (rawProperties: Record<string, string>, animations = `[${clip('walk', 4)}]`) =>
  framePastEndReport(sprite(rawProperties), resources(animations), ARM).map(({ message }) => message);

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
    expect(reports({ ...WALK, frame: '2' }, `[${clip('walk', 0)}]`)).toEqual([
      expect.stringMatching(/"walk" has 0 frame\(s\), so the node loads with frame 0/),
    ]);
  });

  it('names a frame of the default animation where the SpriteFrames stores no list', () => {
    const found = framePastEndReport(sprite({ ...HELD, frame: '2' }), resources(), ARM);
    expect(found.map(({ message }) => message)).toEqual([
      expect.stringContaining('"default" has 0 frame(s)'),
    ]);
  });

  it('judges the first animation where no line sets one', () => {
    expect(reports({ ...HELD, frame: '9' }, `[${clip('run', 2)}]`)).toEqual([
      expect.stringMatching(/"run" has 2 frame\(s\), so the node loads with frame 1/),
    ]);
  });

  it('reports nothing where the SpriteFrames lacks the animation, which keeps the frame', () => {
    expect(reports({ ...HELD, animation: '&"fly"', frame: '9' })).toEqual([]);
    expect(reports({ ...WALK, frame: '9' }, '[]')).toEqual([]);
  });

  it('reports nothing for animations it cannot read', () => {
    expect(reports({ ...WALK, sprite_frames: 'ExtResource("1")', frame: '9' })).toEqual([]);
    expect(reports({ ...WALK, frame: '9' }, 'nonsense')).toEqual([]);
  });

  it('leaves a frame above sprite_frames to the report on the empty slot', () => {
    expect(reports({ frame: '9', ...WALK })).toEqual([]);
  });

  it.each([
    ['a clip with frames', 4, 'reset'],
    ['a clip with one frame', 1, 'past the end'],
  ])('gives a frame above the animation one report: %s', (_case, frameCount, owner) => {
    const written = { ...HELD, frame: '9', animation: '&"walk"' };
    const animations = `[${clip('default', 1)}, ${clip('walk', frameCount)}]`;
    const reset = resetFrameReport(sprite(written), resources(animations), ARM);
    expect([reset.length, reports(written, animations).length]).toEqual(owner === 'reset' ? [1, 0] : [0, 1]);
  });
});
