/**
 * Which strings a COLOR slot converts: `Color(const String &)` reads HTML hex
 * (`color.cpp:372-394`) or a name `find_named_color` finds (`color.cpp:412-432`). Every named
 * colour expectation is `color_names.inc`'s own `Color::hex(0xRRGGBBAA)` literal, cited by line.
 * Then `Color::darkened` and `Color::lightened`, on worked examples.
 */

import { describe, expect, it } from 'vitest';
import {
  colorHue,
  colorSaturation,
  colorValue,
  darkened,
  inverted,
  hsvToRgb,
  isColorString,
  lightened,
  namedColor,
  srgbToLinearColorInto,
  valueGrey,
} from './color.js';

describe('srgbToLinearColorInto', () => {
  // Color.srgb_to_linear() in Godot 4.6.3, including values outside the display range.
  it('uses the supplied colour and keeps the source and alpha intact', () => {
    const input = Object.freeze({ r: 0.5, g: 0.02, b: 1.5, a: 0.25 });
    const out = { r: 0, g: 0, b: 0, a: 0 };
    expect(srgbToLinearColorInto(out, input)).toBe(out);
    expect(out).toEqual({
      r: 0.21404114365577698,
      g: 0.0015479875728487968,
      b: 2.5371556282043457,
      a: 0.25,
    });
  });

  it('reads the whole colour before replacing it in place (edge case)', () => {
    const colour = { r: 1, g: 0, b: 0.5, a: 1 };
    srgbToLinearColorInto(colour, colour);
    expect(colour).toEqual({ r: 1, g: 0, b: 0.21404114365577698, a: 1 });
  });

  it('preserves negative light and extended range even at zero alpha (edge case)', () => {
    const colour = { r: Math.fround(-0.1), g: 1.25, b: 0.5, a: 0 };
    expect(srgbToLinearColorInto(colour, colour)).toEqual({
      r: -0.0077399383299052715,
      g: 1.6659400463104248,
      b: 0.21404114365577698,
      a: 0,
    });
  });
});

describe('isColorString', () => {
  it.each(['ff0000', '#ff0000', 'F00', '#f00a', 'ff000080', '#FF000080'])('reads the HTML hex %s', (text) => {
    expect(isColorString(text)).toBe(true);
  });

  it.each(['red', 'RED', 'alice_blue', 'Alice Blue', 'alice-blue', "alice'blue.", 'yellowgreen'])(
    'finds the named colour %s after normalising it',
    (text) => {
      expect(isColorString(text)).toBe(true);
    }
  );

  it.each(['', '#', 'ff00f', 'ff00000', 'gg0000', 'not a color', 'reddish'])(
    'refuses %j, which named() fails on',
    (text) => {
      expect(isColorString(text)).toBe(false);
    }
  );
});

describe('namedColor', () => {
  it.each([
    // color_names.inc:50, the first entry.
    ['ALICE_BLUE', { r: 0xf0 / 255, g: 0xf8 / 255, b: 1, a: 1 }],
    // :100: GRAY is X11's 0xBEBEBE, not the web 0x808080 that WEB_GRAY carries at :187.
    ['GRAY', { r: 0xbe / 255, g: 0xbe / 255, b: 0xbe / 255, a: 1 }],
    ['WEB_GRAY', { r: 0x80 / 255, g: 0x80 / 255, b: 0x80 / 255, a: 1 }],
    // :163, a CSS name X11 lacks.
    ['REBECCA_PURPLE', { r: 0x66 / 255, g: 0x33 / 255, b: 0x99 / 255, a: 1 }],
    // :164.
    ['RED', { r: 1, g: 0, b: 0, a: 1 }],
    // :195, the last entry.
    ['YELLOW_GREEN', { r: 0x9a / 255, g: 0xcd / 255, b: 0x32 / 255, a: 1 }],
  ])('resolves %s to its color_names.inc entry', (name, rgba) => {
    expect(namedColor(name)).toEqual(rgba);
  });

  it('carries an entry whose alpha is not 1', () => {
    // :184: TRANSPARENT is white at alpha 0, so a table of RGB alone reads it as opaque white.
    expect(namedColor('transparent')).toEqual({ r: 1, g: 1, b: 1, a: 0 });
  });

  it('normalises away spaces, dashes, underscores, apostrophes and dots before matching', () => {
    // `find_named_color` (`color.cpp:414-415`): `remove_chars(" -_'.")` then `to_upper()`.
    const darkOrange = { r: 1, g: 0x8c / 255, b: 0, a: 1 }; // :79
    for (const spelling of ['dark_orange', 'DarkOrange', 'DARK ORANGE', 'dark-orange', 'd.a.r.k.orange']) {
      expect(namedColor(spelling)).toEqual(darkOrange);
    }
  });

  it('returns nothing for a name the table does not carry, so the caller applies its own fallback', () => {
    // `Color::named(name, default)` returns `p_default` on a miss (`color.cpp:404-410`), and
    // `from_string`'s default differs per call site.
    expect(namedColor('nosuchcolour')).toBeUndefined();
    expect(namedColor('')).toBeUndefined();
    // `Color::from_string` tries `html` first, so the table must not match a hex string.
    expect(namedColor('#ff0000')).toBeUndefined();
  });
});

describe('inverted', () => {
  it('flips rgb and keeps alpha', () => {
    expect(inverted({ r: 0.25, g: 0.5, b: 1, a: 0.5 })).toEqual({ r: 0.75, g: 0.5, b: 0, a: 0.5 });
  });
});

describe('darkened', () => {
  it('shrinks each colour channel by the amount and keeps alpha', () => {
    expect(darkened({ r: 0.8, g: 0.4, b: 0, a: 0.5 }, 0.5)).toEqual({ r: 0.4, g: 0.2, b: 0, a: 0.5 });
  });
});

describe('lightened', () => {
  it('moves each colour channel toward white by the amount and keeps alpha', () => {
    expect(lightened({ r: 0, g: 0.5, b: 1, a: 0.25 }, 0.5)).toEqual({ r: 0.5, g: 0.75, b: 1, a: 0.25 });
  });
});

describe('hsvToRgb', () => {
  // core/math/color.cpp:182-227 (Color::set_hsv), case i:0 h in [0,1/6).
  it('is pure red at h=0, s=1, v=1', () => {
    expect(hsvToRgb(0, 1, 1)).toEqual({ r: 1, g: 0, b: 0, a: 1 });
  });

  it('is achromatic grey at s=0, independent of h', () => {
    expect(hsvToRgb(0.42, 0, 0.5)).toEqual({ r: 0.5, g: 0.5, b: 0.5, a: 1 });
  });

  // Each colour is Godot 4.6.3's `Color.from_hsv(h, s, v)`, read as the bits of a double.
  it.each([
    [0.05, 0.5, 0.8, 0.800000011920929, 0.5199999809265137, 0.4000000059604645],
    [1 / 6, 1, 1, 1, 1, 0],
    [0.3, 1, 1, 0.19999992847442627, 1, 0],
    [0.3, 0.5, 0.8, 0.47999998927116394, 0.800000011920929, 0.4000000059604645],
    [0.6, 1, 1, 0, 0.39999985694885254, 1],
    [0.75, 1, 1, 0.5, 0, 1],
    [0.9, 0.5, 0.8, 0.800000011920929, 0.4000000059604645, 0.6400001645088196],
    [0.9999999, 1, 1, 1, 0, 9.5367431640625e-7],
    [0.3, 0, 0.7, 0.699999988079071, 0.699999988079071, 0.699999988079071],
  ])('gives the float channels of h=%f, s=%f, v=%f', (h, s, v, r, g, b) => {
    expect(hsvToRgb(h, s, v)).toEqual({ r, g, b, a: 1 });
  });

  it.each([
    [1, 1, 1, 1, 0, 0],
    [1.2, 1, 1, 0.7999997138977051, 1, 0],
    [2.5, 1, 1, 0, 1, 1],
  ])('wraps the hue %f past 1', (h, s, v, r, g, b) => {
    expect(hsvToRgb(h, s, v)).toEqual({ r, g, b, a: 1 });
  });

  it.each([
    [-1.25, 1, 1, 1, 0, 0.5],
    [-0.25, 1, 1, 1, 0, 0.5],
    [-0.25, 0.5, 0.8, 0.800000011920929, 0.4000000059604645, 0.6000000238418579],
  ])('gives the hue %f below 0 the last sector, as Math::fmod keeps the sign', (h, s, v, r, g, b) => {
    expect(hsvToRgb(h, s, v)).toEqual({ r, g, b, a: 1 });
  });
});

describe('colorHue', () => {
  // Each value is Godot 4.6.3's `Color(r, g, b).h`, read as the bits of a double.
  it.each([
    ['red', { r: 1, g: 0, b: 0 }, 0],
    ['green', { r: 0, g: 1, b: 0 }, 0.3333333432674408],
    ['blue', { r: 0, g: 0, b: 1 }, 0.6666666865348816],
    // r is the maximum and b exceeds g, so (g - b) / delta is negative and wraps (color.cpp:156-158).
    ['a magenta-leaning red', { r: 1, g: 0, b: 0.5 }, 0.9166666865348816],
    ['a grey, which has no hue', { r: 0.4, g: 0.4, b: 0.4 }, 0],
    ['channels that no float holds', { r: 0.1, g: 0.2, b: 0.3 }, 0.5833333134651184],
    ['a sky blue', { r: 0.2, g: 0.4, b: 0.8 }, 0.6111111044883728],
    ['a brown', { r: 0.7, g: 0.3, b: 0.1 }, 0.0555555634200573],
  ])('reads the hue of %s', (_name, color, hue) => {
    expect(colorHue(color)).toBe(hue);
  });
});

describe('colorSaturation', () => {
  // Each value is Godot 4.6.3's `Color(r, g, b).s`, read as the bits of a double.
  it.each([
    [{ r: 0.5, g: 0.25, b: 0.25 }, 0.5],
    [{ r: 0.1, g: 0.2, b: 0.3 }, 0.6666666865348816],
    [{ r: 0.7, g: 0.3, b: 0.1 }, 0.8571428060531616],
  ])('is the span of the channels of %o over the brightest', (color, saturation) => {
    expect(colorSaturation(color)).toBe(saturation);
  });

  it('is 0 for black, which has no brightest channel to divide by', () => {
    expect(colorSaturation({ r: 0, g: 0, b: 0 })).toBe(0);
  });
});

describe('colorValue', () => {
  it.each([
    [{ r: 0.7, g: 0.3, b: 0.1 }, 0.7],
    [{ r: 0.3, g: 0.7, b: 0.1 }, 0.7],
    [{ r: 0.1, g: 0.3, b: 0.7 }, 0.7],
  ])('is the brightest channel of %o', (color, value) => {
    expect(colorValue(color)).toBe(value);
  });
});

describe('valueGrey', () => {
  it.each([
    ['a colour', { r: 0, g: 0.6, b: 0.7, a: 0.42 }, { r: 0.7, g: 0.7, b: 0.7, a: 0.42 }],
    ['black', { r: 0, g: 0, b: 0, a: 1 }, { r: 0, g: 0, b: 0, a: 1 }],
    ['an overbright colour', { r: 2, g: 0.5, b: 1, a: 0 }, { r: 2, g: 2, b: 2, a: 0 }],
  ])('is the brightest channel of %s in each channel, at the same alpha', (_case, color, grey) => {
    expect(valueGrey(color)).toEqual(grey);
  });
});
