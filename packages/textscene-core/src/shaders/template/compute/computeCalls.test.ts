import { describe, expect, it } from 'vitest';
import { expressionKey, scalar } from './computeCalls.js';

const AT = { file: 't.glsl', line: 1, column: 1 };

describe('expressionKey', () => {
  it('tells a negative zero from a zero', () => {
    expect(expressionKey(scalar('float', -0, AT))).not.toBe(expressionKey(scalar('float', 0, AT)));
  });

  it('gives one key to a node whatever order its fields were set in', () => {
    const reordered = { values: [1], type: 'float', kind: 'constant', position: AT } as const;
    expect(expressionKey(reordered)).toBe(expressionKey(scalar('float', 1, AT)));
  });

  it('gives one key to a node wherever the text holds it', () => {
    expect(expressionKey(scalar('int', 2, { ...AT, line: 9 }))).toBe(expressionKey(scalar('int', 2, AT)));
  });
});
