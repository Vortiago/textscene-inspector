import { describe, expect, it } from 'vitest';
import { lineCommand } from './drawing';

describe('lineCommand', () => {
  it.each([
    ['a line', { x: 1, y: 2 }, { x: 30, y: -40 }, 3],
    ['a line of no length', { x: 5, y: 5 }, { x: 5, y: 5 }, 1.4],
    ['a line of no width', { x: 0, y: 0 }, { x: 0, y: 9 }, 0],
  ])('strokes %s in the shape colour as it is given', (_case, from, to, width) => {
    expect(lineCommand(from, to, width)).toEqual({
      kind: 'stroke',
      points: [from, to],
      width,
      roles: ['shape', 'shape'],
    });
  });
});
