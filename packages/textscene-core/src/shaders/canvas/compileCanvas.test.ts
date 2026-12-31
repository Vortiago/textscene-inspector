import { describe, expect, it } from 'vitest';
import { compileCanvas } from './compileCanvas.js';

describe('compileCanvas', () => {
  it("gives the material and each sampler uniform's sampler", () => {
    const compile = compileCanvas(
      'shader_type canvas_item;\nuniform sampler2D noise : filter_nearest;\nvoid fragment() { COLOR = texture(noise, UV); }\n',
      {}
    );

    expect('item' in compile && Object.keys(compile.samplers)).toEqual(['noise']);
  });

  it.each([
    ['as it is stored in an sRGB canvas', false],
    ['decoded in a linear canvas', true],
  ])('reads a source_color texture %s', (_view, usesLinearColors) => {
    const compile = compileCanvas(
      'shader_type canvas_item;\nuniform sampler2D paint : source_color;\nvoid fragment() { COLOR = texture(paint, UV); }\n',
      { usesLinearColors }
    );

    expect(compile).toMatchObject({ samplers: { paint: { decodesSrgb: usesLinearColors } } });
  });

  it("refuses a text Godot does not compile, with Godot's message", () => {
    const compile = compileCanvas('shader_type canvas_item;\nvoid fragment() { COLOR = 1.0; }\n', {});

    expect('refusal' in compile && compile.refusal.message).toMatch(/Invalid arguments to operator '='/);
  });
});
