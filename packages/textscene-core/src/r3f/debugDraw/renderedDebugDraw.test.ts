import { describe, expect, it } from 'vitest';
import { DebugDraw } from '../../godot/scene/viewport';
import { drawInDebugMode } from './debugDraw.testkit';
import { debugDrawRulesOf, NO_DEBUG_DRAW } from './debugDrawRules';
import { renderedDebugDraw, rendersUnlit } from './renderedDebugDraw';

const fail = () => {
  throw new Error('a draw that fails');
};

describe('renderedDebugDraw', () => {
  it('gives the rules of the viewport that draws', () => {
    const rules = debugDrawRulesOf(DebugDraw.LIGHTING, 'forward_plus');
    expect(drawInDebugMode(DebugDraw.LIGHTING, renderedDebugDraw)).toBe(rules);
  });

  it('gives those of Disabled outside any render (edge case)', () => {
    expect(renderedDebugDraw()).toBe(NO_DEBUG_DRAW);
  });

  it('gives those of Disabled after a draw that throws (error case)', () => {
    expect(() => drawInDebugMode(DebugDraw.LIGHTING, fail)).toThrow('a draw that fails');
    expect(renderedDebugDraw()).toBe(NO_DEBUG_DRAW);
  });
});

describe('rendersUnlit', () => {
  it('is true for Unshaded and Overdraw alone', () => {
    const modes = [DebugDraw.UNSHADED, DebugDraw.LIGHTING, DebugDraw.OVERDRAW, DebugDraw.WIREFRAME];
    expect(modes.map((mode) => drawInDebugMode(mode, rendersUnlit))).toEqual([true, false, true, false]);
  });

  it('is false outside any render (edge case)', () => {
    expect(rendersUnlit()).toBe(false);
  });

  it('is false after a draw that throws (error case)', () => {
    expect(() => drawInDebugMode(DebugDraw.UNSHADED, fail)).toThrow('a draw that fails');
    expect(rendersUnlit()).toBe(false);
  });
});
