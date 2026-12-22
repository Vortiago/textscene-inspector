import { describe, expect, it } from 'vitest';
import { parseLabel } from './parser';
import { heading } from '../../../../parser/testing/parserKit';
import { BREAK_TRIM_MASK } from '../../../../godot/text/textServerEnums';

describe('parseLabel', () => {
  it('unquotes text and parses alignment/autowrap/uppercase together', () => {
    const p = parseLabel(heading('Label', { name: 'T' }), {
      text: '"Hello World"',
      horizontal_alignment: '1',
      vertical_alignment: '2',
      autowrap_mode: '3',
      uppercase: 'true',
    });
    expect(p.text).toBe('Hello World');
    expect(p.horizontalAlignment).toBe(1);
    expect(p.verticalAlignment).toBe(2);
    expect(p.autowrapMode).toBe(3);
    expect(p.uppercase).toBe(true);
  });

  it('leaves alignment/autowrap undefined for malformed (non-numeric) values', () => {
    const p = parseLabel(heading('Label', { name: 'T' }), {
      horizontal_alignment: 'garbage',
      autowrap_mode: 'nope',
    });
    expect(p.horizontalAlignment).toBeUndefined();
    expect(p.autowrapMode).toBeUndefined();
  });

  it('leaves text/alignment/uppercase undefined when properties are absent', () => {
    const p = parseLabel(heading('Label', { name: 'T' }), {});
    expect(p.text).toBeUndefined();
    expect(p.horizontalAlignment).toBeUndefined();
    expect(p.verticalAlignment).toBeUndefined();
    expect(p.autowrapMode).toBeUndefined();
    expect(p.uppercase).toBeUndefined();
  });

  it('only "true" (exact match) sets uppercase — any other value stays undefined', () => {
    const notTrue = parseLabel(heading('Label', { name: 'T' }), { uppercase: 'false' });
    expect(notTrue.uppercase).toBeUndefined();
    const wrongCase = parseLabel(heading('Label', { name: 'T' }), { uppercase: 'TRUE' });
    expect(wrongCase.uppercase).toBeUndefined();
  });

  it('unquotes an empty text literal to an empty string (edge)', () => {
    const p = parseLabel(heading('Label', { name: 'T' }), { text: '""' });
    expect(p.text).toBe('');
  });

  it("defaults vertical size flags to Godot's Label SHRINK_CENTER (4) when unset", () => {
    // Godot's `Label` constructor overrides Control's SIZE_FILL default, so a
    // Label centres on a box container's cross axis instead of filling it.
    expect(parseLabel(heading('Label', { name: 'T' }), {}).sizeFlagsVertical).toBe(4);
  });

  it('keeps an explicit size_flags_vertical from the scene', () => {
    const p = parseLabel(heading('Label', { name: 'T' }), { size_flags_vertical: '1' });
    expect(p.sizeFlagsVertical).toBe(1);
  });

  it('parses text_overrun_behavior and clip_text', () => {
    const p = parseLabel(heading('Label', { name: 'T' }), { text_overrun_behavior: '3', clip_text: 'true' });
    expect(p.overrunBehavior).toBe(3);
    expect(p.clipText).toBe(true);
  });

  it('reads ellipsis_char through the StringName jacket, keeping only its first character (label.cpp:1259-1261)', () => {
    const jacketed = parseLabel(heading('Label', { name: 'T' }), { ellipsis_char: '&"ab"' });
    expect(jacketed.ellipsisChar).toBe('a');
    const bare = parseLabel(heading('Label', { name: 'T' }), { ellipsis_char: '"*"' });
    expect(bare.ellipsisChar).toBe('*');
    // Godot's `left(1)` keeps a whole astral character, never half a surrogate pair.
    const astral = parseLabel(heading('Label', { name: 'T' }), { ellipsis_char: '"😀b"' });
    expect(astral.ellipsisChar).toBe('😀');
  });

  it('an empty ellipsis_char literal leaves ellipsisChar undefined (falls back to the engine default)', () => {
    const p = parseLabel(heading('Label', { name: 'T' }), { ellipsis_char: '""' });
    expect(p.ellipsisChar).toBeUndefined();
  });

  it('parses justification_flags as a raw bitmask int', () => {
    const p = parseLabel(heading('Label', { name: 'T' }), { justification_flags: '130' });
    expect(p.justificationFlags).toBe(130);
  });

  it.each(['PackedFloat32Array(10, 20.5)', '[10.0, 20.5]', 'Array[float]([10.0, 20.5])'])(
    'parses tab_stops from %s, as Godot 4.6.3 stores it',
    (tab_stops) => {
      expect(parseLabel(heading('Label', { name: 'T' }), { tab_stops }).tabStopsPx).toEqual([10, 20.5]);
    }
  );

  it('leaves tabStopsPx undefined for a malformed tab_stops literal (lenient)', () => {
    const p = parseLabel(heading('Label', { name: 'T' }), { tab_stops: 'garbage' });
    expect(p.tabStopsPx).toBeUndefined();
  });

  // Godot 4.6.3 printed the trim bits and the justification of each loaded Label.
  it.each([
    ['9007199254740993', 0, 1],
    ['9223372036854775807', 224, 4294967295],
    ['9223372036854775808', 0, 0],
    ['9223372036854775809', 0, 1],
    ['99999999999999999999', 224, 4294967295],
  ])('keeps the flag bits of %s, past the integers a double holds', (flags, trimBits, justification) => {
    const p = parseLabel(heading('Label', { name: 'T' }), {
      autowrap_trim_flags: flags,
      justification_flags: flags,
    });
    expect(p.autowrapTrimFlags! & BREAK_TRIM_MASK).toBe(trimBits);
    expect(p.justificationFlags).toBe(justification);
  });

  it('parses autowrap_trim_flags as a raw bitmask int', () => {
    const p = parseLabel(heading('Label', { name: 'T' }), { autowrap_trim_flags: '192' });
    expect(p.autowrapTrimFlags).toBe(192);
  });

  it('parses paragraph_separator, lines_skipped, max_lines_visible and label_settings', () => {
    const p = parseLabel(heading('Label', { name: 'T' }), {
      paragraph_separator: '"|"',
      lines_skipped: '2',
      max_lines_visible: '3',
      label_settings: 'SubResource("LabelSettings_1")',
    });
    expect(p.paragraphSeparator).toBe('|');
    expect(p.linesSkipped).toBe(2);
    expect(p.maxLinesVisible).toBe(3);
    expect(p.labelSettings).toBe('SubResource("LabelSettings_1")');
  });

  describe('visible_characters / visible_ratio cross-derivation (label.cpp:1285-1327)', () => {
    it('visible_characters alone derives visible_ratio from the text length (happy path)', () => {
      const p = parseLabel(heading('Label', { name: 'T' }), { text: '"Hello"', visible_characters: '2' });
      expect(p.visibleCharacters).toBe(2);
      expect(p.visibleRatio).toBe(0.4);
    });

    it('visible_characters = -1 is "show all", ratio 1.0 regardless of length', () => {
      const p = parseLabel(heading('Label', { name: 'T' }), { text: '"Hello"', visible_characters: '-1' });
      expect(p.visibleCharacters).toBe(-1);
      expect(p.visibleRatio).toBe(1);
    });

    it('counts code points, so an astral character is one (label.cpp:1375-1377)', () => {
      // Measured on 4.6.3: "😀😀😀😀abcdefgh" has 12 characters, so ratio 0.5 gives visible_characters 6.
      const text = '"😀😀😀😀abcdefgh"';
      const fromRatio = parseLabel(heading('Label', { name: 'T' }), { text, visible_ratio: '0.5' });
      const fromCharacters = parseLabel(heading('Label', { name: 'T' }), { text, visible_characters: '6' });
      expect([fromRatio.visibleCharacters, fromCharacters.visibleRatio]).toEqual([6, 0.5]);
    });

    it('visible_ratio alone clamps at 1.0 and resets visible_characters to -1', () => {
      // Measured on 4.6.3 (linterParser.ts): visible_ratio = 3.0 alone clamps to 1.0.
      const p = parseLabel(heading('Label', { name: 'T' }), { text: '"0"', visible_ratio: '3.0' });
      expect(p.visibleRatio).toBe(1);
      expect(p.visibleCharacters).toBe(-1);
    });

    it('visible_characters THEN visible_ratio in file order: the later setter is a no-op once it matches the already-derived ratio, leaving the OVER-1 value unclamped', () => {
      // Measured on 4.6.3: text = "0", visible_characters = 3, then visible_ratio = 3.0 stores 3.0
      // unclamped. `set_visible_ratio` runs only when `visible_ratio != p_ratio` (label.cpp:1306), and
      // visible_characters already left visible_ratio at 3.0.
      const p = parseLabel(heading('Label', { name: 'T' }), {
        text: '"0"',
        visible_characters: '3',
        visible_ratio: '3.0',
      });
      expect(p.visibleCharacters).toBe(3);
      expect(p.visibleRatio).toBe(3);
    });

    it('visible_ratio THEN visible_characters in file order: the later setter wins outright', () => {
      const p = parseLabel(heading('Label', { name: 'T' }), {
        text: '"Hello"',
        visible_ratio: '1.0',
        visible_characters: '2',
      });
      expect(p.visibleCharacters).toBe(2);
      expect(p.visibleRatio).toBe(0.4);
    });

    it('neither authored leaves the class defaults (edge case)', () => {
      const p = parseLabel(heading('Label', { name: 'T' }), { text: '"Hello"' });
      expect(p.visibleCharacters).toBeUndefined();
      expect(p.visibleRatio).toBeUndefined();
    });
  });

  describe('direction, language and structured override', () => {
    it('defaults to AUTO, no language, the DEFAULT parser and no options (label.h:68-72)', () => {
      const p = parseLabel(heading('Label', { name: 'T' }), {});
      expect(p.textDirection).toBe(0);
      expect(p.language).toBe('');
      expect(p.structuredTextBidiOverride).toBe(0);
      expect(p.structuredTextBidiOverrideOptions).toEqual([]);
    });

    it('reads text_direction, language, the parser and its options', () => {
      const p = parseLabel(heading('Label', { name: 'T' }), {
        text_direction: '2',
        language: '"he"',
        structured_text_bidi_override: '4',
        structured_text_bidi_override_options: '["/", &"x", 3]',
      });
      expect(p.textDirection).toBe(2);
      expect(p.language).toBe('he');
      expect(p.structuredTextBidiOverride).toBe(4);
      // A StringName is a string to `is_string()`. Any other Variant keeps its place as null.
      expect(p.structuredTextBidiOverrideOptions).toEqual(['/', 'x', null]);
    });

    it('keeps an escaped option as the string the tokenizer resolves', () => {
      const p = parseLabel(heading('Label', { name: 'T' }), {
        structured_text_bidi_override_options: '["\\\\", "a\\"b"]',
      });
      expect(p.structuredTextBidiOverrideOptions).toEqual(['\\', 'a"b']);
    });

    it('drops a trailing comma, as Godot loads one element from `[","]`', () => {
      const p = parseLabel(heading('Label', { name: 'T' }), {
        structured_text_bidi_override_options: '[",",]',
      });
      expect(p.structuredTextBidiOverrideOptions).toEqual([',']);
    });

    it('reads the options of a typed Array literal', () => {
      const p = parseLabel(heading('Label', { name: 'T' }), {
        structured_text_bidi_override_options: 'Array[String]([","])',
      });
      expect(p.structuredTextBidiOverrideOptions).toEqual([',']);
    });
  });
});
