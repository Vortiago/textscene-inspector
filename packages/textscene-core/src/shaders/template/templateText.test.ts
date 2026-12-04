import { describe, expect, it } from 'vitest';
import { templateText } from './templateText';
import { TEMPLATE_FILES } from './templateFiles.generated';

const callsOf = (text: string, name: string) => text.split(`${name}(`).length - 1;

describe('templateText', () => {
  it("reads canvas.glsl's PCF5 and PCF13 taps as one call in a loop", () => {
    const text = templateText('canvas.glsl')!;

    expect([
      callsOf(TEMPLATE_FILES['canvas.glsl']!, 'texture_shadow'),
      callsOf(text, 'texture_shadow'),
    ]).toEqual([19, 2]);
  });

  it('reads a template no edit touches as Godot wrote it', () => {
    expect(templateText('canvas_occlusion.glsl')).toBe(TEMPLATE_FILES['canvas_occlusion.glsl']);
  });
});
