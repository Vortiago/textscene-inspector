import { describe, expect, it } from 'vitest';
import { IN_GAME_FIXTURE } from './inGameScenario.mjs';
import { profileSceneSwitchProblem } from './profileSceneSwitchScenario.mjs';

function view(scene, count) {
  return {
    device: { url: `https://example.test/?${new URLSearchParams({ fixture: scene })}` },
    timings: { steps: [{ step: 'SubViewports', drawCallsPerFrame: count }] },
  };
}
const game = view(IN_GAME_FIXTURE, 2);
const square = { step: 'SubViewports', object: 'Square' };
const recording = {
  views: [game],
  drawViews: [{ ...game, draws: [square] }],
};

describe('profileSceneSwitchProblem', () => {
  it('accepts two recordings of the game after leaving the sprite', () => {
    expect(profileSceneSwitchProblem(recording)).toBeNull();
  });

  it('rejects an editor window of the same path with no game viewport', () => {
    const editor = { ...game, timings: { steps: [{ step: 'Colour', drawCallsPerFrame: 2 }] } };
    expect(profileSceneSwitchProblem({ ...recording, views: [editor] })).toMatch(/draws per frame/);
  });

  it('requires a second recording for the draws', () => {
    expect(profileSceneSwitchProblem({ ...recording, drawViews: [] })).toMatch(/window/);
  });

  it.each(['views', 'drawViews'])('checks the full worker path in %s', (key) => {
    const nested = view(`another-folder/${IN_GAME_FIXTURE}`, 2);
    const result = { ...recording, [key]: [{ ...nested, draws: [square] }] };
    expect(profileSceneSwitchProblem(result)).toMatch(/another-folder/);
  });

  it.each([0, 1])('rejects an earlier frame window with %i game draws despite the new URL', (count) => {
    const result = { ...recording, views: [view(IN_GAME_FIXTURE, count)] };
    expect(profileSceneSwitchProblem(result)).toMatch(/draws per frame/);
  });

  it('rejects two matching windows with zero game draws', () => {
    const idle = view(IN_GAME_FIXTURE, 0);
    const result = { ...recording, views: [idle], drawViews: [{ ...idle, draws: [] }] };
    expect(profileSceneSwitchProblem(result)).toMatch(/positive game draws/);
  });

  it('requires the game camera to draw Square, even if the totals agree', () => {
    const draws = [
      { ...square, step: 'Colour' },
      { ...square, object: 'Sprite2D' },
    ];
    expect(profileSceneSwitchProblem({ ...recording, drawViews: [{ ...game, draws }] })).toMatch(/Square/);
  });
});
