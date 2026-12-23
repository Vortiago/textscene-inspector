import { describe, it, expect } from 'vitest';
import { parseColor, parseColorOrUndefined, scaledRgb } from './colorParser';

describe('colorParser', () => {
  describe('parseColor', () => {
    it('should parse valid Color string', () => {
      const result = parseColor('Color(1, 0.5, 0, 1)');
      expect(result).toEqual({ r: 1, g: 0.5, b: 0, a: 1 });
    });

    it('should parse Color with spaces', () => {
      const result = parseColor('Color( 0.2 , 0.4 , 0.6 , 0.8 )');
      expect(result).toEqual({ r: 0.2, g: 0.4, b: 0.6, a: 0.8 });
    });

    it('should parse white color', () => {
      const result = parseColor('Color(1, 1, 1, 1)');
      expect(result).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    });

    it('should parse black color', () => {
      const result = parseColor('Color(0, 0, 0, 1)');
      expect(result).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    });

    it('should return white fallback for invalid format', () => {
      expect(parseColor('invalid')).toEqual({ r: 1, g: 1, b: 1, a: 1 });
      expect(parseColor('Color(1, 2, 3)')).toEqual({ r: 1, g: 1, b: 1, a: 1 });
      expect(parseColor('Color(a, b, c, d)')).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    });

    it('should return white fallback for undefined input', () => {
      expect(parseColor(undefined)).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    });

    it('should parse negative color values', () => {
      const result = parseColor('Color(-0.5, 0.5, 1.5, 1)');
      expect(result).toEqual({ r: -0.5, g: 0.5, b: 1.5, a: 1 });
    });

    it('should parse color values above 1', () => {
      const result = parseColor('Color(2.0, 1.5, 0.5, 1)');
      expect(result).toEqual({ r: 2.0, g: 1.5, b: 0.5, a: 1 });
    });
  });

  describe('parseColorOrUndefined', () => {
    it('parses a valid Color, including the scientific notation Godot emits', () => {
      expect(parseColorOrUndefined('Color(0.2, 0.4, 0.6, 0.8)')).toEqual({
        r: 0.2,
        g: 0.4,
        b: 0.6,
        a: 0.8,
      });
      expect(parseColorOrUndefined('Color(1e-05, 1, 1, 1)')).toEqual({
        r: 1e-5,
        g: 1,
        b: 1,
        a: 1,
      });
    });

    it('returns undefined for an absent value (never a white fallback)', () => {
      expect(parseColorOrUndefined(undefined)).toBeUndefined();
      expect(parseColorOrUndefined('')).toBeUndefined();
    });

    it('returns undefined for a malformed color instead of whitening it', () => {
      expect(parseColorOrUndefined('notacolor')).toBeUndefined();
      expect(parseColorOrUndefined('Color(1, 1, 1)')).toBeUndefined(); // wrong arity
      expect(parseColorOrUndefined('Color(1.2.3, 0, 0, 1)')).toBeUndefined(); // malformed float
    });

    it('shares one grammar with parseColor — parseColor is its white-fallback wrapper', () => {
      expect(parseColor('notacolor')).toEqual({ r: 1, g: 1, b: 1, a: 1 });
      expect(parseColorOrUndefined('notacolor')).toBeUndefined();
    });
  });

  describe('scaledRgb', () => {
    it('multiplies each channel by the energy and keeps the alpha', () => {
      expect(scaledRgb({ r: 0.5, g: 0.25, b: 1, a: 0.5 }, 2)).toEqual({ r: 1, g: 0.5, b: 2, a: 0.5 });
    });

    it('turns every channel black at energy 0 (edge case)', () => {
      expect(scaledRgb({ r: 0.5, g: 0.25, b: 1, a: 1 }, 0)).toEqual({ r: 0, g: 0, b: 0, a: 1 });
    });
  });
});
