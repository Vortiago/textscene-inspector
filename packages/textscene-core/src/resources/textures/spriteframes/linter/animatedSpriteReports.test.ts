import { describe, expect, it } from 'vitest';
import { groundedArm } from '../../../../linter/ruleArms';
import { INSTANTIABLE_SCENE } from '../../../../parser/sceneDefaults.testkit';
import { animatedSprite, clip, HOLDS_FRAMES, spriteFrames } from '../spriteFrames.testkit';
import { animatedSpriteReports } from './animatedSpriteReports';

const arm = (ruleName: string) => groundedArm(ruleName, { kind: 'configuration-warning' });
const ARMS = {
  missingSpriteFrames: arm('missing'),
  animationWithoutSpriteFrames: arm('animation'),
  frameWithoutSpriteFrames: arm('frame'),
  frameAboveReset: arm('reset'),
  framePastEnd: arm('past-end'),
};

const reportedArms = (rawProperties: Record<string, string>) => {
  const scene = {
    ...INSTANTIABLE_SCENE,
    nodes: [],
    externalResources: [],
    internalResources: [spriteFrames(`[${clip('default', 4)}, ${clip('walk', 4)}]`)],
  };
  return animatedSpriteReports({ node: animatedSprite(rawProperties), scene }, ARMS).map(
    ({ ruleName }) => ruleName
  );
};

describe('animatedSpriteReports', () => {
  it('reports nothing for the lines that Godot writes', () => {
    expect(reportedArms({ ...HOLDS_FRAMES, animation: '&"walk"', frame: '3' })).toEqual([]);
  });

  it('reports each loss of a sprite with no SpriteFrames through its own arm', () => {
    expect(reportedArms({ animation: '&"walk"', frame: '3' })).toEqual(['missing', 'animation', 'frame']);
  });

  it('reports a frame that the animation resets, and one past the end', () => {
    expect(reportedArms({ ...HOLDS_FRAMES, frame: '3', animation: '&"walk"' })).toEqual(['reset']);
    expect(reportedArms({ ...HOLDS_FRAMES, animation: '&"walk"', frame: '9' })).toEqual(['past-end']);
  });
});
