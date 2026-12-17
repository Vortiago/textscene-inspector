import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FSR_TEMPLATE_FILES } from '../../apps/textscene-three-godot-shaders/tests/compute/templates/fsrTemplateFiles.generated.mjs';
import { TEMPLATE_FILES } from '../../packages/textscene-core/src/shaders/template/templateFiles.generated.ts';
import { CHECKSUMS_PATH } from './templateDownload.mjs';
import { stripTemplateComments } from './templateFiles.mjs';

const strip = (text) => stripTemplateComments(text, 'sample.glsl');
const hasComment = (text) => /\/[/*]/.test(text.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, ' '));
const quoted = '#include "a//b/*x*/.glsl"\n"one\\"//two" / \'/**/\'';

describe('stripTemplateComments', () => {
  it('keeps the stage, directives, mixed line breaks and missing final newline', () => {
    const text = '// heading\r\n#[vertex]\n/* x\r\n\n*/\n#ifdef USE_A // y\r\n#endif /* z */';
    expect(strip(text)).toBe('\r\n#[vertex]\n\r\n\n\n#ifdef USE_A\r\n#endif');
    expect(strip('a// end')).toBe('a');
  });

  it('keeps quoted paths, escaped quotes, division, and comment markers inside strings', () => {
    expect(strip(quoted + ' // "')).toBe(quoted);
    expect(strip('a / b / c')).toBe('a / b / c');
  });

  it('keeps the columns of adjacent tokens and separates operators and macro parameters', () => {
    const text = 'a/**/b +/**/+c\n#define F/**/(x)';
    expect(strip(text)).toBe('a    b +    +c\n#define F    (x)');
    expect(strip('/* // */x/* " */y')).toBe('        x       y');
  });

  it.each([
    ['x*/*scale*/y', 'x*         y'],
    ['x*// scale\ny', 'x*\ny'],
  ])('keeps multiplication and operand positions when a comment follows * in %j', (text, expected) => {
    expect(strip(text)).toBe(expected);
  });

  it('keeps an interrupted directive on one logical line without exposing a trailing backslash', () => {
    const text = '#define F a/* first\r\n\r\nlast */+ b \\\n + c // end';
    expect(strip(text)).toBe('#define F a\\\r\n\\\r\n       + b \\\n + c');
    expect(strip('x\\ // end\ny')).toMatch(/^x\\ +\ny$/);
    expect(strip('x\\/**/\r\ny')).toMatch(/^x\\ +\r\ny$/);
  });

  it.each(['/*', '*/', '"', "'"])('names the file and line of an unmatched %s', (part) => {
    expect(() => strip('// ignored\n' + part + 'x')).toThrow('sample.glsl:2: unmatched ' + part);
  });
});

it('detects comments outside quoted paths and escaped strings', () => {
  expect(hasComment(quoted)).toBe(false);
  expect(hasComment(quoted + ' // comment')).toBe(true);
  expect(hasComment(quoted + ' /* comment */')).toBe(true);
});

it('writes every checksummed template and FSR include, without comments, to the two modules', () => {
  const { files } = JSON.parse(readFileSync(CHECKSUMS_PATH, 'utf8'));
  const written = { ...TEMPLATE_FILES, ...FSR_TEMPLATE_FILES };
  expect(Object.keys(written)).toHaveLength(Object.keys(files).length - 1);
  expect(TEMPLATE_FILES['canvas.glsl']).toContain('#[vertex]');
  expect(TEMPLATE_FILES['gles3/canvas.glsl']).toContain('#[vertex]');
  for (const [key, text] of Object.entries(written)) expect(hasComment(text), key).toBe(false);
});
