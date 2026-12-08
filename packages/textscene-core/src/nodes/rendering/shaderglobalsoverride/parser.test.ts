import { describe, expect, it } from 'vitest';
import { parseShaderGlobalsOverride } from './parser';

const HEADING = { type: 'ShaderGlobalsOverride', attributes: { name: '"Overrides"' } };

describe('parseShaderGlobalsOverride', () => {
  it('keeps each params value as written, by the global it names', () => {
    const parsed = parseShaderGlobalsOverride(HEADING, {
      'params/tint': 'Color(0.9, 0.1, 0.5, 1)',
      'params/noise': 'ExtResource("1_tex")',
      editor_description: '"x"',
    });
    expect(parsed.params).toEqual({ tint: 'Color(0.9, 0.1, 0.5, 1)', noise: 'ExtResource("1_tex")' });
  });

  it('holds no params for a node that sets none', () => {
    expect(parseShaderGlobalsOverride(HEADING, {}).params).toEqual({});
  });

  it('keeps a name with a slash after the prefix whole', () => {
    expect(parseShaderGlobalsOverride(HEADING, { 'params/a/b': '1' }).params).toEqual({ 'a/b': '1' });
  });
});
