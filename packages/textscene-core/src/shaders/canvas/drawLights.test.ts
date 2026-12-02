import { describe, expect, it } from 'vitest';
import { DrawLights } from './drawLights.js';

const FRAME = {} as never;
const LIGHTS = { flags: 2, lights: [2 | (1 << 8), 0, 0, 0] as const };

describe('DrawLights', () => {
  it("holds the item's four words of light indices", () => {
    const lights = new DrawLights();

    lights.write(LIGHTS);

    expect([...lights.node.wordsOf(FRAME)!.words]).toEqual(LIGHTS.lights);
  });

  it('moves its version only when a word changes, so an unchanged list uploads nothing', () => {
    const lights = new DrawLights();
    lights.write(LIGHTS);
    const { version } = lights.node.wordsOf(FRAME)!;

    lights.write({ flags: 2, lights: [...LIGHTS.lights] as never });

    expect(lights.node.wordsOf(FRAME)!.version).toBe(version);
  });
});
