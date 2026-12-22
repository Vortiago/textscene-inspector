/** Label3D parser. */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as logger from '@textscene/utils/logger';
import { parseLabel3D } from './parser';
import { heading } from '../../../parser/testing/parserKit';
import { ShadowCastingSetting } from '../../../godot/rendering/rendering';
import { AlphaAntiAliasing } from '../../../godot/rendering/materials/alphaAntialiasing';
import { BillboardMode } from '../../../godot/rendering/materials/billboardMode';
import { HorizontalAlignment, VerticalAlignment } from '../../../godot/math/alignment';
import { AutowrapMode } from '../../../godot/text/textServerEnums';

let warnSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warnSpy = vi.spyOn(logger, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warnSpy.mockRestore();
});

describe('Label3D Parser', () => {
  describe('parseLabel3D', () => {
    it('should parse Label3D with minimal properties (just text)', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        text: '"Hello World"',
      });

      expect(props.text).toBe('Hello World');
      expect(props.pixel_size).toBe(0.005); // Godot default
      expect(props.billboard).toBe(BillboardMode.BILLBOARD_DISABLED); // Godot default
      expect(props.modulate).toEqual({ r: 1, g: 1, b: 1, a: 1 }); // default white
      expect(props.outline_size).toBe(12); // Godot default
      expect(props.outline_modulate).toEqual({ r: 0, g: 0, b: 0, a: 1 }); // default black
    });

    it('reads the layout properties', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        width: '120.5',
        autowrap_mode: '3',
        autowrap_trim_flags: '64',
        justification_flags: '34',
        vertical_alignment: '2',
        uppercase: 'true',
        offset: 'Vector2(4, -6)',
      });
      expect(props).toMatchObject({
        width: 120.5,
        autowrap_mode: AutowrapMode.AUTOWRAP_WORD_SMART,
        autowrap_trim_flags: 64,
        justification_flags: 34,
        vertical_alignment: VerticalAlignment.VERTICAL_ALIGNMENT_BOTTOM,
        uppercase: true,
        offset: { x: 4, y: -6 },
      });
    });

    it("defaults the layout properties to Godot's (label_3d.h:108-122)", () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {});
      expect(props).toMatchObject({
        width: 500,
        autowrap_mode: AutowrapMode.AUTOWRAP_OFF,
        autowrap_trim_flags: 192,
        justification_flags: 163,
        vertical_alignment: VerticalAlignment.VERTICAL_ALIGNMENT_CENTER,
        uppercase: false,
        offset: { x: 0, y: 0 },
      });
    });

    it('reads shaded, off by default as the constructor leaves FLAG_SHADED (label_3d.cpp:1081-1082)', () => {
      expect(parseLabel3D(heading('Label3D', { name: 'Label' }), {}).shaded).toBe(false);
      expect(parseLabel3D(heading('Label3D', { name: 'Label' }), { shaded: 'true' }).shaded).toBe(true);
    });

    it('keeps FILL as a vertical_alignment, which the setter accepts (label_3d.cpp:693)', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), { vertical_alignment: '3' });
      expect(props.vertical_alignment).toBe(VerticalAlignment.VERTICAL_ALIGNMENT_FILL);
    });

    it('keeps the flag bits of an integer Godot wraps to INT64_MIN', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        autowrap_trim_flags: '9223372036854775808',
        justification_flags: '9223372036854775808',
      });
      expect(props.autowrap_trim_flags).toBe(0);
      expect(props.justification_flags).toBe(0);
    });

    it('masks autowrap_trim_flags to BREAK_TRIM_MASK, as the setter does (label_3d.cpp:920)', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), { autowrap_trim_flags: '255' });
      expect(props.autowrap_trim_flags).toBe(224);
    });

    it('reads alpha_hash_scale', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), { alpha_hash_scale: '0.25' });
      expect(props.alpha_hash_scale).toBe(0.25);
    });

    it("defaults alpha_hash_scale to Godot's 1.0 (edge case)", () => {
      expect(parseLabel3D(heading('Label3D', { name: 'Label' }), {}).alpha_hash_scale).toBe(1);
    });

    it('reads alpha_antialiasing_mode and alpha_antialiasing_edge', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        alpha_antialiasing_mode: '2',
        alpha_antialiasing_edge: '0.4',
      });
      expect(props.alpha_antialiasing_mode).toBe(
        AlphaAntiAliasing.ALPHA_ANTIALIASING_ALPHA_TO_COVERAGE_AND_TO_ONE
      );
      expect(props.alpha_antialiasing_edge).toBe(0.4);
    });

    it("defaults alpha antialiasing to Godot's OFF and an edge of 0 (edge case)", () => {
      // `label_3d.h:64-65`.
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {});
      expect(props.alpha_antialiasing_mode).toBe(AlphaAntiAliasing.ALPHA_ANTIALIASING_OFF);
      expect(props.alpha_antialiasing_edge).toBe(0);
    });

    it('keeps a mode past the enum, which `set_alpha_antialiasing` stores (error case)', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), { alpha_antialiasing_mode: '5' });
      expect(props.alpha_antialiasing_mode).toBe(5);
    });

    it('should parse text property with quotes removed', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        text: '"Hello World"',
      });

      expect(props.text).toBe('Hello World');
    });

    it('should parse empty text', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        text: '""',
      });

      expect(props.text).toBe('');
    });

    it('should parse pixel_size property', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        text: '"Test"',
        pixel_size: '0.02',
      });

      expect(props.pixel_size).toBe(0.02);
    });

    it('should parse billboard mode 0 (disabled)', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        text: '"Test"',
        billboard: '0',
      });

      expect(props.billboard).toBe(BillboardMode.BILLBOARD_DISABLED);
    });

    it('should parse billboard mode 1 (enabled)', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        text: '"Test"',
        billboard: '1',
      });

      expect(props.billboard).toBe(BillboardMode.BILLBOARD_ENABLED);
    });

    it('should parse billboard mode 2 (Y-axis only)', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        text: '"Test"',
        billboard: '2',
      });

      expect(props.billboard).toBe(BillboardMode.BILLBOARD_FIXED_Y);
    });

    // `Label3D::set_billboard_mode` refuses an index outside 0-2 (`label_3d.cpp:1001`), PARTICLES
    // included, so the label keeps its default.
    it.each(['3', '7', '-1'])('keeps billboard DISABLED for the refused mode %s', (mode) => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        text: '"Test"',
        billboard: mode,
      });

      expect(props.billboard).toBe(BillboardMode.BILLBOARD_DISABLED);
    });

    it('should parse modulate color', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        text: '"Test"',
        modulate: 'Color(1, 0.5, 0, 1)',
      });

      expect(props.modulate).toEqual({ r: 1, g: 0.5, b: 0, a: 1 });
    });

    it('should parse outline_size', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        text: '"Test"',
        outline_size: '8',
      });

      expect(props.outline_size).toBe(8);
    });

    it('should parse outline_modulate color', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        text: '"Test"',
        outline_modulate: 'Color(0.2, 0.2, 0.2, 1)',
      });

      expect(props.outline_modulate).toEqual({ r: 0.2, g: 0.2, b: 0.2, a: 1 });
    });

    it('should parse all properties together', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        text: '"Full Test"',
        pixel_size: '0.015',
        billboard: '1',
        modulate: 'Color(1, 1, 0, 0.8)',
        outline_size: '4',
        outline_modulate: 'Color(0, 0, 0, 1)',
      });

      expect(props.text).toBe('Full Test');
      expect(props.pixel_size).toBe(0.015);
      expect(props.billboard).toBe(BillboardMode.BILLBOARD_ENABLED);
      expect(props.modulate).toEqual({ r: 1, g: 1, b: 0, a: 0.8 });
      expect(props.outline_size).toBe(4);
      expect(props.outline_modulate).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    });

    it('should handle missing text with empty string default', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {});

      expect(props.text).toBe('');
    });

    it('should default to billboard DISABLED when not specified (Godot default)', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        text: '"Test"',
      });

      expect(props.billboard).toBe(BillboardMode.BILLBOARD_DISABLED);
    });

    it('reads alpha_scissor_threshold, defaulting to Godot 0.5 (label_3d.h:62)', () => {
      const authored = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        alpha_scissor_threshold: '0.25',
      });
      const absent = parseLabel3D(heading('Label3D', { name: 'Label' }), {});
      expect(authored.alpha_scissor_threshold).toBe(0.25);
      expect(absent.alpha_scissor_threshold).toBe(0.5);
    });

    it('defaults cast_shadow to OFF, as the Label3D constructor sets it (label_3d.cpp:1090)', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {});
      expect(props.castShadow).toBe(ShadowCastingSetting.OFF);
    });

    it('reads an authored cast_shadow', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), { cast_shadow: '1' });
      expect(props.castShadow).toBe(ShadowCastingSetting.ON);
    });

    it('keeps OFF for a cast_shadow it cannot read (edge case)', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), { cast_shadow: 'garbage' });
      expect(props.castShadow).toBe(ShadowCastingSetting.OFF);
    });

    it('defaults to AUTO, no language and the DEFAULT parser with no options (label_3d.h:131-134)', () => {
      expect(parseLabel3D(heading('Label3D', { name: 'Label' }), {})).toMatchObject({
        textDirection: 0,
        language: '',
        structuredTextBidiOverride: 0,
        structuredTextBidiOverrideOptions: [],
      });
    });

    it('reads text_direction, language, the parser and its options', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        text_direction: '3',
        language: '"he"',
        structured_text_bidi_override: '2',
        structured_text_bidi_override_options: '["/"]',
      });
      expect(props).toMatchObject({
        textDirection: 3,
        language: 'he',
        structuredTextBidiOverride: 2,
        structuredTextBidiOverrideOptions: ['/'],
      });
    });

    it('keeps AUTO for a text_direction the setter refuses (label_3d.cpp:705)', () => {
      expect(parseLabel3D(heading('Label3D', { name: 'Label' }), { text_direction: '4' }).textDirection).toBe(
        0
      );
    });

    it('reads transparency through the GeometryInstance3D parse', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), { transparency: '0.4' });
      expect(props.transparency).toBe(0.4);
    });

    it('falls back to the Godot default on garbage (never NaN) and warns', () => {
      const props = parseLabel3D(heading('Label3D', { name: 'Label' }), {
        pixel_size: 'garbage',
        outline_size: 'garbage',
      });
      expect(props.pixel_size).toBe(0.005);
      expect(props.outline_size).toBe(12);
      expect(Number.isNaN(props.pixel_size)).toBe(false);
      expect(warnSpy).toHaveBeenCalled();
    });
  });
});

describe('a billboard value the tokenizer cannot read', () => {
  it('keeps the default rather than reading a prefix of it', () => {
    // `parseInt('2abc', 10)` is 2, which would select the Y-fixed billboard
    // for a token Godot cannot load.
    const props = parseLabel3D(heading('Label3D', { name: 'Text' }), { billboard: '2abc' });

    expect(props.billboard).toBe(BillboardMode.BILLBOARD_DISABLED);
  });
});

describe('a horizontal_alignment past FILL', () => {
  // `set_horizontal_alignment` refuses an index outside 0-3 (`label_3d.cpp:678`).
  it('keeps the CENTER default and warns', () => {
    const props = parseLabel3D(heading('Label3D', { name: 'Text' }), { horizontal_alignment: '4' });

    expect(props.horizontal_alignment).toBe(HorizontalAlignment.HORIZONTAL_ALIGNMENT_CENTER);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('horizontal_alignment'));
  });
});
