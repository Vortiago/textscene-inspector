import { COLOR_RE } from '../parser/vectors';
import { matchedFloat, allFinite } from '../godot/variant/number.js';
import type { Rgba } from '../godot/math/math.js';

/**
 * A `Color(r, g, b, a)` literal, channels below 0 and above 1 included. Undefined when absent or
 * malformed, for a caller that skips a bad colour rather than substitute white. The shared
 * `COLOR_RE` keeps the parse and every guard on one grammar.
 */
export function parseColorOrUndefined(value: string | undefined): Rgba | undefined {
  if (!value) return undefined;

  const match = value.match(COLOR_RE);

  if (!match || !match[1] || !match[2] || !match[3] || !match[4]) {
    return undefined;
  }

  const [r, g, b, a] = [match[1], match[2], match[3], match[4]].map((c) => matchedFloat(c)) as [
    number,
    number,
    number,
    number,
  ];
  // An overflowing exponent is inside the finite grammar and outside anything a
  // channel can hold, so it takes the same path as a literal the grammar
  // refuses outright.
  if (!allFinite([r, g, b, a])) return undefined;
  return { r, g, b, a };
}

/**
 * A Color, or `fallback` when absent or malformed: the colour member of the `floatOr`, `intOr`,
 * `boolOr`, `enumOr` and `vec2Or` decoder family, so a field with a default reads uniformly.
 */
export function colorOr(value: string | undefined, fallback: Rgba): Rgba {
  return parseColorOrUndefined(value) ?? fallback;
}

/** A Color, or opaque white when absent or malformed. */
export function parseColor(value: string | undefined): Rgba {
  return colorOr(value, { r: 1, g: 1, b: 1, a: 1 });
}

/**
 * Each sRGB channel times `energy`, alpha kept. Godot scales a background colour and a sky
 * material's colours this way before any linear conversion (`render_forward_clustered.cpp:1999-2001`,
 * `sky_material.cpp:41`).
 * @perFrame
 */
export function scaledRgb({ r, g, b, a }: Rgba, energy: number): Rgba {
  return { r: r * energy, g: g * energy, b: b * energy, a };
}
