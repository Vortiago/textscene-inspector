import { describe, expect, it } from 'vitest';
import { producesFreshValue } from './operators.js';

describe('producesFreshValue', () => {
  it.each(['OP_ADD', 'OP_NEGATE', 'OP_CONSTRUCT', 'OP_CALL', 'OP_EQUAL'])(
    'builds a new value for %s',
    (op) => {
      expect(producesFreshValue(op)).toBe(true);
    }
  );

  it.each(['OP_INDEX', 'OP_SELECT_IF', 'OP_ASSIGN', 'OP_ASSIGN_ADD', 'OP_ASSIGN_BIT_XOR'])(
    'gives a value something else holds for %s',
    (op) => {
      expect(producesFreshValue(op)).toBe(false);
    }
  );

  it.each(['OP_INCREMENT', 'OP_DECREMENT', 'OP_POST_INCREMENT', 'OP_POST_DECREMENT'])(
    'gives a value something else holds for the step %s',
    (op) => {
      expect(producesFreshValue(op)).toBe(false);
    }
  );

  it('builds a new value for a name it does not know', () => {
    expect(producesFreshValue('OP_NO_SUCH')).toBe(true);
  });
});
