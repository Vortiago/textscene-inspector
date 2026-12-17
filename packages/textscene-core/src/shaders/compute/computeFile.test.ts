import { describe, expect, it, vi } from 'vitest';
import { checkSourcePath, checkSourceText, checkStageCharacters, computeStageLines } from './computeFile.js';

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

describe('a version name', () => {
  it('is named by its length in the refusal when it is long', () => {
    const text = '#[versions]\na = "";\n#[compute]\n#version 450\nVERSION_DEFINES\n';
    const version = 'x'.repeat(2 ** 20);
    expect(() => computeStageLines({ path: 'res://a.glsl', text, version })).toThrow(
      'expected a version named a string of 1048576 characters, found a'
    );
  });
});

describe('a version line', () => {
  const stageOf = (line: string) => `#[versions]\n${line}\n#[compute]\n#version 450\nVERSION_DEFINES\n`;

  it('takes its text up to a second `=`, as Godot takes the second slice', () => {
    expect(
      textOf({ path: 'res://a.glsl', text: stageOf('a = "#define X" = ignored;'), version: 'a' })
    ).toContain('#define X');
  });

  it('reads no `=` after its `;` as the separator', () => {
    expect(() =>
      computeStageLines({ path: 'res://a.glsl', text: stageOf('a; = "x"'), version: 'a' })
    ).toThrow('Version text must be quoted using "", instead found \'\'.');
  });

  it('makes no part for each separator of a line that holds many', () => {
    const split = vi.spyOn(String.prototype, 'split');
    const many = `a = "x"${'='.repeat(10_000)};`;
    computeStageLines({ path: 'res://a.glsl', text: stageOf(many), version: 'a' });
    const bySeparator = split.mock.calls.filter(
      ([separator]) => String(separator) === '=' || String(separator) === ';'
    );
    split.mockRestore();
    expect(bySeparator).toEqual([]);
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

describe('checkStageCharacters', () => {
  const POSITION = { file: 'res://shader.glsl', line: 1, column: 1 };
  const LIMIT = 4 * 1024 * 1024;

  it('takes a text of the most characters', () => {
    expect(() => checkStageCharacters(LIMIT, 'this file', POSITION)).not.toThrow();
  });

  it('takes an empty text', () => {
    expect(() => checkStageCharacters(0, 'this file', POSITION)).not.toThrow();
  });

  it('refuses a text of one character more, naming what it counts', () => {
    expect(() => checkStageCharacters(LIMIT + 1, 'the includes of this stage', POSITION)).toThrow(
      `the includes of this stage: expected at most ${LIMIT} characters, found ${LIMIT + 1}`
    );
  });

  it('refuses as unsupported, at the position given', () => {
    expect(() => checkStageCharacters(LIMIT + 1, 'this file', POSITION)).toThrow(
      expect.objectContaining({ kind: 'unsupported', position: POSITION })
    );
  });
});

describe('a path longer than a worker copies cheaply', () => {
  const long = `res://${'a'.repeat(300)}.glsl`;

  it('refuses a path that is not a string', () => {
    const path = { length: 1, stray: new ArrayBuffer(8) } as unknown as string;
    expect(() => computeStageLines({ path, text: '#[compute]\n#version 450\n' })).toThrow(
      'expected a path that is a string, found object'
    );
  });

  it('refuses the path of the file', () => {
    const text = '#[compute]\n#version 450\nvoid main() {}\n';
    expect(() => computeStageLines({ path: long, text })).toThrow(
      `expected a path of at most 260 characters, found ${long.length}`
    );
  });

  it('refuses the path of an include as written, before it is simplified', () => {
    const written = `a${'/'.repeat(300)}b.glsl`;
    const text = `#[compute]\n#version 450\n#include "${written}"\n`;
    expect(() => computeStageLines({ path: 'res://main.glsl', text, readInclude: () => '' })).toThrow(
      `expected a path of at most 260 characters, found ${written.length}`
    );
  });

  it('refuses the path of an include', () => {
    const written = long.slice('res://'.length);
    const text = `#[compute]\n#version 450\n#include "${written}"\n`;
    expect(() => computeStageLines({ path: 'res://main.glsl', text, readInclude: () => '' })).toThrow(
      `expected a path of at most 260 characters, found ${written.length}`
    );
  });

  it('refuses the path an include resolves to', () => {
    const written = 'a'.repeat(250);
    const text = `#[compute]\n#version 450\n#include "${written}"\n`;
    const path = `res://${'d'.repeat(20)}/main.glsl`;
    expect(() => computeStageLines({ path, text, readInclude: () => '' })).toThrow(
      `expected a path of at most 260 characters, found ${`res://${'d'.repeat(20)}/${written}`.length}`
    );
  });
});

describe('checkSourcePath', () => {
  const position = { file: '', line: 1, column: 1 };

  it('passes a path of 260 characters', () => {
    expect(() => checkSourcePath('a'.repeat(260), position)).not.toThrow();
  });

  it('refuses a path of 261 characters', () => {
    expect(() => checkSourcePath('a'.repeat(261), position)).toThrow('found 261');
  });
});

describe('checkSourceText', () => {
  const position = { file: 'res://a.glsl', line: 1, column: 1 };

  it('refuses text that is not a string, naming what it found', () => {
    expect(() => checkSourceText(42, 'the stage', position)).toThrow(
      'the stage: expected text that is a string, found 42'
    );
  });

  it('passes a string', () => {
    expect(() => checkSourceText('void main() {}', 'the stage', position)).not.toThrow();
  });
});
