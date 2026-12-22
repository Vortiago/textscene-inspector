/**
 * Variant text to a stored integer, against the two `_to_int` branches of `parseGodotInt`.
 *
 * The values here are what Godot 4.6.3 stores, measured on x86_64 where the
 * conversion is defined, and derived from `variant.h:360-377` +
 * `ustring.cpp:2616-2678` where it is not. Both are cited beside the case.
 */

import { describe, expect, it } from 'vitest';
import {
  parseGodotInt,
  readerLimitedInt,
  statedElement,
  statedFromFloat,
  storedLow32Bits,
} from './intReader.js';

describe('an INT-typed literal', () => {
  // `token_text.as_int()` (variant_parser.cpp:489) yields an int64, and
  // `T(_data._int)` (variant.h:367-368) is an integral conversion: it wraps,
  // in both directions, on every platform Godot ships.
  it('reads the opposite spelling of a pattern the slot holds', () => {
    // The band is every 32-bit pattern spelled both ways, because Godot's
    // getters write either signedness for the same bits.
    expect(parseGodotInt('3000000000')).toBe(-1294967296);
    expect(parseGodotInt('-1', 'uint32')).toBe(4294967295);
  });

  it('wraps a value outside that band to the number Godot stores', () => {
    // Measured on 4.6.3 (`Node2D.position` after load): `Vector2i(4294967296, 5)` is (0, 5).
    expect(parseGodotInt('4294967296')).toBe(0);
    expect(parseGodotInt('-3000000000')).toBe(1294967296);
    expect(parseGodotInt('8589934593')).toBe(1);
    expect(parseGodotInt('-4294967297')).toBe(-1);
  });

  it('is an alteration outside the band the slot round-trips, and not inside it', () => {
    // The linter asks whether the file states the stored number (ADR-0032), apart from what is stored.
    expect(statedFromFloat(4294967296, '4294967296', 'int32')).toBeNaN();
    expect(statedFromFloat(-3000000000, '-3000000000', 'int32')).toBeNaN();
    expect(statedFromFloat(4294967295, '4294967295', 'int32')).toBe(-1);
    expect(statedFromFloat(-1, '-1', 'uint32')).toBe(4294967295);
    expect(statedFromFloat(4294967297, '4294967297', 'int64')).toBe(4294967297);
  });

  it('is an alteration for a FLOAT outside the range, which stays unreadable', () => {
    expect(statedFromFloat(3e9, '3e9', 'int32')).toBeNaN();
    expect(statedFromFloat(5.5, '5.5', 'int32')).toBe(5);
  });

  it('is an alteration for an element past int32, whose writer has one spelling of each bit pattern', () => {
    // Measured on 4.6.3: PackedInt32Array(2147483648, 4294967295) stores (-2147483648, -1).
    expect(statedElement(2147483648)).toBeNaN();
    expect(statedElement(4294967295)).toBeNaN();
    expect(statedElement(2147483647)).toBe(2147483647);
    expect(statedElement(-2147483648)).toBe(-2147483648);
  });

  it('keeps an int64 element and refuses a non-finite one', () => {
    expect(statedElement(4294967295, 'int64')).toBe(4294967295);
    expect(statedElement(Infinity)).toBeNaN();
    expect(statedElement(NaN)).toBeNaN();
  });

  it('wraps the unsigned spelling Godot writes for a negative', () => {
    // Measured: `Node2D.visibility_layer = -1` is written back as 4294967295.
    expect(parseGodotInt('4294967295')).toBe(-1);
    expect(parseGodotInt('4294967295', 'uint32')).toBe(4294967295);
  });

  it('is stored as-is by an int64 slot', () => {
    expect(parseGodotInt('4294967297', 'int64')).toBe(4294967297);
    expect(parseGodotInt('-1', 'int64')).toBe(-1);
  });

  // Godot 4.6.3 printed each Vector2i component and byte. `to_int` checks for overflow a digit late.
  it.each([
    ['9007199254740993', 1, 1, 1],
    ['9223372036854775807', -1, 4294967295, 255],
    ['9223372036854775808', 0, 0, 0],
    ['9223372036854775809', 1, 1, 1],
    ['99999999999999999999', -1, 4294967295, 255],
    ['-9223372036854775808', 0, 0, 0],
    ['-9223372036854775809', -1, 4294967295, 255],
    ['-99999999999999999999', 0, 0, 0],
    ['9'.repeat(400), -1, 4294967295, 255],
  ])('keeps the low bits of %s, past the integers a double holds', (literal, int32, uint32, uint8) => {
    expect(parseGodotInt(literal)).toBe(int32);
    expect(parseGodotInt(` ${literal} `, 'uint32')).toBe(uint32);
    expect(parseGodotInt(literal, 'uint8')).toBe(uint8);
  });

  it('gives an int64 slot no number past the integers a double holds', () => {
    expect(parseGodotInt('9007199254740993', 'int64')).toBeNaN();
  });
});

describe('a FLOAT-typed literal', () => {
  // `T(_data._float)` (variant.h:369-370) is undefined when the truncated
  // value is outside T's range, so the storable band is the slot's, not int32's.
  it('truncates toward zero inside the slot', () => {
    expect(parseGodotInt('5.9')).toBe(5);
    expect(parseGodotInt('-5.9')).toBe(-5);
    expect(parseGodotInt('2e1')).toBe(20);
  });

  it('reaches the ceiling a uint32 slot declares', () => {
    // `PROPERTY_HINT_RANGE("0,4294967295,1")` on the particle `seed` names this
    // as the ceiling, and `uint32_t(4294967295.0)` converts it without UB.
    // Read at int32 it was refused at its own declared maximum.
    expect(parseGodotInt('4294967295.0', 'uint32')).toBe(4294967295);
    expect(parseGodotInt('4e9', 'uint32')).toBe(4000000000);
  });

  it('is refused outside the slot, in either direction', () => {
    expect(parseGodotInt('3e9')).toBeNaN(); // past int32
    expect(parseGodotInt('-1.0', 'uint32')).toBeNaN(); // uint32_t(-1.0) is the UB one
    expect(parseGodotInt('1e20')).toBeNaN();
  });

  it('is never representable when non-finite', () => {
    for (const spelling of ['inf', '-inf', 'inf_neg', 'nan']) {
      expect(parseGodotInt(spelling)).toBeNaN();
      expect(parseGodotInt(spelling, 'uint32')).toBeNaN();
    }
  });
});

describe('a byte slot', () => {
  /*
   * `_parse_byte_array` (variant_parser.cpp:600) pushes each element into a `Vector<uint8_t>` (:650),
   * through `Variant::operator uint8_t()` (variant.cpp:1519-1521). Measured on 4.6.3, element to
   * byte: 300 → 44, -1 → 255, 300.5 → 44, 1000000000 → 0, 1.5 → 1, -0.5 → 0, -1.5 → 255, 2e3 → 208.
   */
  it('holds the byte range and truncates a fraction inside it', () => {
    expect(parseGodotInt('0', 'uint8')).toBe(0);
    expect(parseGodotInt('255', 'uint8')).toBe(255);
    expect(parseGodotInt('1.5', 'uint8')).toBe(1); // uint8_t(1.5) is defined
    // The band applies to the truncated value: measured, -0.5 stores 0 while
    // -1.5 stores 255, so the first is defined and the second is not.
    expect(parseGodotInt('-0.5', 'uint8')).toBe(0);
  });

  it('wraps an INT literal outside a byte, in either direction', () => {
    expect(parseGodotInt('256', 'uint8')).toBe(0);
    expect(parseGodotInt('300', 'uint8')).toBe(44);
    expect(parseGodotInt('1000000000', 'uint8')).toBe(0);
    expect(parseGodotInt('-1', 'uint8')).toBe(255);
  });

  it('calls every INT literal outside a byte an alteration', () => {
    // No opposite-spelling band here: the writer emits `itos` off a
    // `const uint8_t *` (variant_parser.cpp:2408), so no Godot-written file
    // holds a negative byte and 255 is an alteration of -1, not its spelling.
    for (const byte of [256, 300, 1000000000, -1]) {
      expect(statedElement(byte, 'uint8')).toBeNaN();
    }
    expect(statedElement(255, 'uint8')).toBe(255);
  });

  it('refuses a FLOAT literal outside a byte, where the conversion is undefined', () => {
    expect(parseGodotInt('300.5', 'uint8')).toBeNaN();
    expect(parseGodotInt('-1.5', 'uint8')).toBeNaN();
    expect(parseGodotInt('2e3', 'uint8')).toBeNaN();
  });
});

describe('storedLow32Bits', () => {
  it('reads an INT token at its exact int64, and a FLOAT through its double', () => {
    expect(storedLow32Bits(9007199254740992, '9007199254740993')).toBe(1);
    expect(storedLow32Bits(9.2e18, '9.2e18')).toBe(2643984384);
    expect(storedLow32Bits(-3.9, '-3.9')).toBe(4294967293);
  });

  it('gives null for a FLOAT no int64 holds', () => {
    expect(storedLow32Bits(9223372036854775808, '9223372036854775808.0')).toBeNull();
    expect(storedLow32Bits(NaN, 'nan')).toBeNull();
  });

  // variant.h:501
  it('keeps no bit of the lowest int64, and all 32 bits of the highest', () => {
    expect(storedLow32Bits(-(2 ** 63), '-9223372036854775808')).toBe(0);
    expect(storedLow32Bits(2 ** 63, '9223372036854775807')).toBe(4294967295);
  });
});

describe('readerLimitedInt', () => {
  const isLimited = (literal: string, width: 'int64' | 'int32' = 'int64') =>
    readerLimitedInt(Number(literal), literal, width);

  it.each(['9007199254740993', '9223372036854775807', '-9223372036854775808'])(
    'is true for the INT %s, which an int64 slot holds as written',
    (literal) => expect(isLimited(literal)).toBe(true)
  );

  it.each(['9223372036854775808', '9223372036854775809', '-9223372036854775809', '99999999999999999999'])(
    'is false for the INT %s, which Godot stores as another number',
    (literal) => expect(isLimited(literal)).toBe(false)
  );

  it('ends a FLOAT below 2^63, where the conversion becomes undefined', () => {
    expect(isLimited('9.2e18')).toBe(true);
    expect(isLimited('-9223372036854775808.0')).toBe(true);
    expect(isLimited('9223372036854775808.0')).toBe(false);
  });

  it('is false for a slot narrower than a double, and for a literal with no number', () => {
    expect(isLimited('9007199254740993', 'int32')).toBe(false);
    expect(readerLimitedInt(Infinity, 'inf', 'int64')).toBe(false);
    expect(readerLimitedInt(NaN, 'nan', 'int64')).toBe(false);
  });
});

describe('text outside the grammar', () => {
  it('reads as null, distinct from an unstorable value', () => {
    expect(parseGodotInt('8abc')).toBeNull();
    expect(parseGodotInt('0x10')).toBeNull();
    expect(parseGodotInt('')).toBeNull();
  });
});
