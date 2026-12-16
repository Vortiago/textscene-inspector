import { describe, expect, it } from 'vitest';
import { computeStageLines } from './computeFile.js';

const textOf = (source: Parameters<typeof computeStageLines>[0]) =>
  computeStageLines(source)
    .map((line) => line.text)
    .join('\n');

describe('a version text', () => {
  it('decodes a C escape the way Godot does, one pair after another', () => {
    const text = `#[versions]
a = "x\\\\ny\\nz";
#[compute]
#version 450
VERSION_DEFINES
`;
    expect(textOf({ path: 'res://shader.glsl', text, version: 'a' })).toContain('x\\\ny\nz');
  });
});

describe('an include path', () => {
  const shader = (path: string) => `#[compute]
#version 450
#include "${path}"
`;
  const readInclude = (requested: string) => (requested === 'res://common.glsl' ? '// found' : undefined);

  it('starts from the folder of the includer', () => {
    const source = { path: 'res://shaders/main.glsl', text: shader('../common.glsl'), readInclude };
    expect(textOf(source)).toContain('// found');
  });

  it('leaves a parent step that has no folder to remove, as Godot does', () => {
    const source = { path: 'main.glsl', text: shader('../common.glsl'), readInclude: (path: string) => path };
    expect(textOf(source)).toContain('../common.glsl');
  });
});

describe('a stage that its includes expand', () => {
  it('refuses more text than the budget, before it builds the lines', () => {
    const line = '// '.padEnd(1024, 'x');
    const big = Array.from({ length: 512 }, () => line).join('\n');
    const includes = Array.from({ length: 16 }, () => '#include "big.glsl"').join('\n');
    const source = {
      path: 'main.glsl',
      text: `#[compute]\n#version 450\n${includes}\n`,
      readInclude: () => big,
    };
    expect(() => computeStageLines(source)).toThrow(/expected at most 4194304 characters/);
  });

  it('takes a stage under the budget', () => {
    const source = {
      path: 'main.glsl',
      text: '#[compute]\n#version 450\n#include "a.glsl"\n',
      readInclude: () => '// a',
    };
    expect(textOf(source)).toContain('// a');
  });
});

describe('a stage that its version defines expand', () => {
  it('refuses more text than the budget, before it replaces each VERSION_DEFINES', () => {
    const defines = '// '.padEnd(64 * 1024, 'x');
    const uses = Array.from({ length: 128 }, () => 'VERSION_DEFINES').join('\n');
    const source = {
      path: 'main.glsl',
      version: 'big',
      text: `#[versions]\nbig = "${defines}";\n#[compute]\n#version 450\n${uses}\n`,
    };
    expect(() => computeStageLines(source)).toThrow(/expected at most 4194304 characters/);
  });
});

describe('a file larger than a stage may be', () => {
  it('is refused before its versions are read, though the stage it chooses is small', () => {
    const unused = 'x'.repeat(4 * 1024 * 1024);
    const source = {
      path: 'main.glsl',
      version: 'small',
      text: `#[versions]\nsmall = "";\nunused = "${unused}";\n#[compute]\n#version 450\nvoid main() {}\n`,
    };
    expect(() => computeStageLines(source)).toThrow(/this file: expected at most 4194304 characters/);
  });
});
