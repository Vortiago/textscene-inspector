import { describe, expect, it } from 'vitest';
import { groundedArm } from '../../../../linter/ruleArms';
import { overlayPropertyWrites } from '../../../../parser/overridePropertyWrites';
import type { RawNode } from '../../../../parser/types';
import { clearedAnimationReport, droppedFrameReport, missingFramesReport } from './emptySlot';

const ARM = groundedArm('test-arm', { kind: 'configuration-warning' });
const FRAMES = { sprite_frames: 'SubResource("1")' };
const sprite = (rawProperties: Record<string, string>): RawNode => ({
  name: 'S',
  type: 'AnimatedSprite3D',
  children: [],
  rawProperties,
});

describe('missingFramesReport', () => {
  it('names the class that holds no SpriteFrames, through the arm', () => {
    expect(missingFramesReport(sprite({ sprite_frames: 'null' }), ARM)).toEqual([
      expect.objectContaining({
        ruleName: 'test-arm',
        message: expect.stringContaining("AnimatedSprite3D requires a 'sprite_frames' property"),
      }),
    ]);
  });

  it('reports nothing where the slot holds one', () => {
    expect(missingFramesReport(sprite(FRAMES), ARM)).toEqual([]);
  });

  it('reports a node that names no sprite_frames at all', () => {
    expect(missingFramesReport(sprite({}), ARM)).toHaveLength(1);
  });
});

describe('clearedAnimationReport', () => {
  const reports = (properties: Record<string, string>) => clearedAnimationReport(sprite(properties), ARM);

  it('names the animation of a line above sprite_frames', () => {
    const [report] = reports({ animation: '&"run"', ...FRAMES });
    expect(report?.message).toContain(`'animation' is set to "run"`);
  });

  it('reports nothing for a line below sprite_frames', () => {
    expect(reports({ ...FRAMES, animation: '&"run"' })).toEqual([]);
  });

  it('reports a line below null frames', () => {
    expect(reports({ sprite_frames: 'null', animation: '&"run"' })).toHaveLength(1);
  });

  it('reports nothing where a later write sets the animation again below sprite_frames', () => {
    const file = { animation: '&"run"', ...FRAMES };
    expect(reports(overlayPropertyWrites(file, { animation: '&"idle"' }))).toEqual([]);
  });

  it('reports nothing for the name the node already holds', () => {
    expect(reports({ animation: '&"default"' })).toEqual([]);
  });
});

describe('droppedFrameReport', () => {
  const reports = (properties: Record<string, string>) => droppedFrameReport(sprite(properties), ARM);

  it('names the frame of a line above sprite_frames', () => {
    expect(reports({ frame: '2', ...FRAMES })[0]?.message).toContain("'frame' is set to 2");
  });

  it('reports nothing for a line below sprite_frames', () => {
    expect(reports({ ...FRAMES, frame: '2' })).toEqual([]);
  });

  it('reports nothing for frame 0, which the node holds anyway, nor for a negative frame', () => {
    expect(reports({ frame: '0' })).toEqual([]);
    expect(reports({ frame: '-1' })).toEqual([]);
  });
});
