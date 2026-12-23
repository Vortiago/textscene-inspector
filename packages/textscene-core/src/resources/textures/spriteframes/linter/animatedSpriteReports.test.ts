import { describe, expect, it } from 'vitest';
import { INSTANTIABLE_SCENE } from '../../../../parser/sceneDefaults.testkit';
import { animatedSprite, clip, HOLDS_FRAMES, spriteFrames } from '../spriteFrames.testkit';
import { animatedSpriteArms, animatedSpriteReports } from './animatedSpriteReports';

const ARMS = animatedSpriteArms('sprite', {
  animationWithoutSpriteFrames: 'a.cpp:1',
  frameWithoutSpriteFrames: 'a.cpp:2',
  frameAboveReset: 'a.cpp:3',
  framePastEnd: 'a.cpp:4',
});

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

describe('animatedSpriteArms', () => {
  it('warns on the missing SpriteFrames, as the editor does', () => {
    expect(ARMS.missingSpriteFrames).toBeAtTier('warning');
    expect(ARMS.missingSpriteFrames.grounding).toEqual({ kind: 'configuration-warning' });
  });

  it('errors on each value that a setter drops, at the cite of the class', () => {
    const { missingSpriteFrames: _warning, ...dropped } = ARMS;
    for (const arm of Object.values(dropped)) expect(arm).toBeAtTier('error');
    expect(Object.values(dropped).map(({ grounding }) => grounding.at)).toEqual([
      'a.cpp:1',
      'a.cpp:2',
      'a.cpp:3',
      'a.cpp:4',
    ]);
  });

  it('names each arm once', () => {
    const names = Object.values(ARMS).map(({ ruleName }) => ruleName);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('animatedSpriteReports', () => {
  it('reports nothing for the lines that Godot writes', () => {
    expect(reportedArms({ ...HOLDS_FRAMES, animation: '&"walk"', frame: '3' })).toEqual([]);
  });

  it('reports each loss of a sprite with no SpriteFrames through its own arm', () => {
    expect(reportedArms({ animation: '&"walk"', frame: '3' })).toEqual([
      'sprite-requires-spriteframes',
      'sprite-animation-no-spriteframes',
      'sprite-frame-no-spriteframes',
    ]);
  });

  it('reports a frame that the animation resets, and one past the end', () => {
    expect(reportedArms({ ...HOLDS_FRAMES, frame: '3', animation: '&"walk"' })).toEqual([
      'sprite-frame-reset',
    ]);
    expect(reportedArms({ ...HOLDS_FRAMES, animation: '&"walk"', frame: '9' })).toEqual([
      'sprite-frame-past-end',
    ]);
  });
});
