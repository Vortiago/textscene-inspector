import { describe, expect, it } from 'vitest';
import { validatorRegistry } from './ValidatorRegistry.js';
import './index.js';
import { expectError } from './testing/validatorCheck.js';
import { v } from './validators/index.js';

/** The first diagnostic a registered validator gives `value` for `key`. */
function check(nodeType: string, key: string, value: string) {
  const validator = validatorRegistry.findValidator(nodeType, key);
  expect(validator, `no validator registered for ${nodeType}.${key}`).not.toBeNull();
  return validator!(key, value, 1);
}

/** The diagnostic a scalar int64 slot gives `value`. A BitField is no such slot: its enum keeps 32 bits. */
const checkInt64 = (value: string) => v.int('slot', { width: 'int64' })('slot', value, 1);

/** 2^53 + 1: the smallest integer a double cannot spell, and an exact int64. */
const PAST_DOUBLE = '9007199254740993';

describe('int64 slots past the reader’s range', () => {
  it('does not claim the engine cannot hold a scalar int64 value', () => {
    const error = checkInt64(PAST_DOUBLE);
    expect(error).toBeAtTier('warning');
    expect(error?.message).not.toContain('cannot be stored in an integer slot');
    expect(error?.message).toContain('this linter reads exactly');
  });

  it('does not claim the engine cannot hold an int64 array element', () => {
    // The bare `[…]` spelling reads at int64; `PackedInt32Array(…)` is int32.
    const error = check('CodeEdit', 'line_length_guidelines', `[${PAST_DOUBLE}]`);
    expect(error).toBeAtTier('warning');
    expect(error?.message).not.toContain('no integer can hold');
    expect(error?.message).toContain('this linter reads exactly');
  });

  // A uint8, int32 or uint32 slot is narrower than a double, so the engine
  // alters the value and the error tier is earned.
  it('still errors where the C++ type really is narrower than the value', () => {
    const error = check('Node2D', 'z_index', '4294967296');
    expect(error).toBeAtTier('error');
  });

  it.each(['9223372036854775807', '-9223372036854775808'])(
    'only warns about the int64 end %s, which Godot stores as written',
    (literal) => {
      expect(checkInt64(literal)).toBeAtTier('warning');
      expect(check('CodeEdit', 'line_length_guidelines', `[${literal}]`)).toBeAtTier('warning');
    }
  );

  // `String::to_int` wraps the first of these past an end, and clamps a longer one (ustring.cpp:2651).
  it.each(['9223372036854775808', '9223372036854775809', '-9223372036854775809', '99999999999999999999'])(
    'errors on %s, which Godot stores as another int64',
    (literal) => {
      expectError(checkInt64(literal), 'cannot be stored in an integer slot');
      expectError(check('Label', 'autowrap_trim_flags', literal), 'cannot be stored in an integer slot');
      expect(check('CodeEdit', 'line_length_guidelines', `[${literal}]`)).toBeAtTier('error');
    }
  );

  it('errors on a FLOAT from 2^63, and only warns below it', () => {
    expect(check('CodeEdit', 'line_length_guidelines', '[9223372036854775808.0]')).toBeAtTier('error');
    expect(check('CodeEdit', 'line_length_guidelines', '[9.2e18]')).toBeAtTier('warning');
  });

  // A FLOAT past 2^63 has no defined conversion (variant.h:369-370).
  it('still errors past int64 itself, where the engine does alter the value', () => {
    expect(check('CodeEdit', 'line_length_guidelines', '[1e20]')).toBeAtTier('error');
    expect(check('Label', 'autowrap_trim_flags', '1e20')).toBeAtTier('error');
  });

  it('still errors on a non-finite literal in an int64 slot', () => {
    // `inf` reads (`variant_parser.cpp:701-707`) and is then altered on the
    // write, so this one is a genuine alteration at every width.
    const error = check('Label', 'autowrap_trim_flags', 'inf');
    expectError(error, 'cannot be stored in an integer slot');
  });
});
