import { describe, expect, it } from 'vitest';
import { animationAfterFrames } from './heldAnimation';

const frames = (...names: string[]) => new Map(names.map((name) => [name, null]));

describe('animationAfterFrames', () => {
  it.each([
    ['keeps a name the frames hold', frames('run', 'default'), 'default', 'default'],
    ['picks the first animation for a name the frames lack', frames('run', 'idle'), 'default', 'run'],
    ['picks the first animation for a cleared name', frames('run', 'idle'), '', 'run'],
    ['clears the name for frames with no animation', frames(), 'default', ''],
  ])('%s', (_case, animations, name, held) => {
    expect(animationAfterFrames(animations, name)).toBe(held);
  });
});
