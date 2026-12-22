import { describe, expect, it } from 'vitest';
import { commentBlocks } from './commentBlocks.mjs';
import { commentFindings } from './commentRules.mjs';

const PRINT_WIDTH = 40;

/** The rules each comment of `text` breaks, one list per comment. */
function rulesOf(text) {
  return commentBlocks('file.ts', `const first = 1;\n${text}\nconst last = 2;\n`).map((block) =>
    commentFindings(block, PRINT_WIDTH).map((finding) => finding.rule)
  );
}

describe('commentFindings: one line', () => {
  it('passes a one-line comment', () => {
    expect(rulesOf('// Why it is so.')).toEqual([[]]);
  });

  it('passes a one-line doc comment written over three lines', () => {
    expect(rulesOf('/**\n * Why it is so.\n */')).toEqual([[]]);
  });

  it('fails a comment of two prose lines', () => {
    expect(rulesOf('// Why it is so,\n// and more.')).toEqual([['long-comment']]);
  });

  it('fails a one-line comment wider than the print width', () => {
    expect(rulesOf(`// ${'word '.repeat(9)}`)).toEqual([['long-comment']]);
  });

  it('counts the code before a trailing comment in its width', () => {
    expect(rulesOf('const wider = "a longer value"; // Why it is.')).toEqual([['long-comment']]);
  });

  it('passes the tag lines a tool reads below the prose line', () => {
    expect(rulesOf('/**\n * Why.\n *\n * @param x the input\n *   it reads\n */')).toEqual([[]]);
  });

  it('passes a tag line wider than the print width below the prose line', () => {
    expect(rulesOf(`/**\n * Why.\n * @param x ${'word '.repeat(9)}\n */`)).toEqual([[]]);
  });

  it('passes a coverage directive beside the prose line', () => {
    expect(rulesOf('// Why the branch never runs.\n// v8 ignore next')).toEqual([[]]);
  });

  it('passes a directive line beside the prose line', () => {
    expect(rulesOf('// Why the cast holds.\n// eslint-disable-next-line no-x')).toEqual([[]]);
  });

  it('passes a licence header of any length', () => {
    expect(rulesOf('/*\n * Copyright (c) Someone.\n * Licensed under MIT.\n */')).toEqual([[]]);
  });

  it('passes the stamp of a vendored copy', () => {
    expect(rulesOf('// canonical source: a/b.md@abc sha256:0 - vendored copy, do not edit here')).toEqual([
      [],
    ]);
  });
});

describe('commentFindings: what reads as a directive or a tag', () => {
  it('counts a prose line that starts with the word global', () => {
    expect(rulesOf('// Why it is so,\n// global uniforms read it.')).toEqual([['long-comment']]);
  });

  it('passes an eslint globals directive', () => {
    expect(rulesOf('/* global window, document: readonly */')).toEqual([[]]);
  });

  it('counts a prose line that starts with a scoped package name', () => {
    expect(rulesOf('// The previewer reads it from\n// @textscene/core, not the app.')).toEqual([
      ['long-comment'],
    ]);
  });
});

describe('commentFindings: file header', () => {
  it('fails a module header', () => {
    const [block] = commentBlocks('file.ts', '/** What the module is. */\n\nexport const a = 1;\n');
    expect(commentFindings(block, PRINT_WIDTH).map((finding) => finding.rule)).toEqual(['module-header']);
  });

  it('passes a directive at the top of a file', () => {
    const [block] = commentBlocks('file.ts', '// @vitest-environment happy-dom\n\nexport const a = 1;\n');
    expect(commentFindings(block, PRINT_WIDTH)).toEqual([]);
  });
});

describe('commentFindings: tool input above the first import', () => {
  const findingsAbove = (header) =>
    commentBlocks('file.ts', `${header}\nimport x from 'x';\n`).flatMap((block) =>
      commentFindings(block, PRINT_WIDTH)
    );

  it.each([
    ['a shebang', '#!/usr/bin/env node'],
    ['a type-check pragma', '// @ts-check'],
    ['an expected type error with its reason', '// @ts-expect-error the stub has no types'],
    ['an eslint-disable line with its reason', '/* eslint-disable no-console -- a CLI prints */'],
    ['a test environment', '// @vitest-environment happy-dom'],
    ['a triple-slash reference', '/// <reference types="vite/client" />'],
    ['a JSX pragma', '/** @jsxImportSource preact */'],
    ['a licence header', '/*!\n * Copyright (c) Someone.\n * Licensed under MIT.\n */'],
    ['an SPDX line', '// SPDX-License-Identifier: MIT'],
  ])('counts no rule for %s', (_, header) => {
    expect(findingsAbove(header)).toEqual([]);
  });
});

describe('commentFindings: work reference', () => {
  it('fails an issue number', () => {
    expect(rulesOf('// Fixed in #1913.')).toEqual([['work-reference']]);
  });

  it('fails a pull request number', () => {
    expect(rulesOf('// See PR 1921.')).toEqual([['work-reference']]);
  });

  it("passes an upstream project's issue, cited as that project's", () => {
    expect(rulesOf('// The advance bounds it, harfbuzz#1532.')).toEqual([[]]);
  });

  it('passes a hex colour', () => {
    expect(rulesOf('// It clears to #000000.')).toEqual([[]]);
  });

  it('fails an issue number in a tag line', () => {
    expect(rulesOf('/**\n * Why.\n * @see #1234\n */')).toEqual([['work-reference']]);
  });

  it('fails an issue number in a directive reason', () => {
    expect(rulesOf('// eslint-disable-next-line x -- #1234')).toEqual([['work-reference']]);
  });

  it('passes a colour written as code', () => {
    expect(rulesOf('// A grey `#333` background.')).toEqual([[]]);
  });

  it('passes a Godot citation', () => {
    expect(rulesOf('// label.cpp:272')).toEqual([[]]);
  });
});

describe('commentFindings: message', () => {
  it('names the limit and what the comment has', () => {
    const [block] = commentBlocks('file.ts', 'const a = 1;\n// One,\n// two,\n// three.\n');
    expect(commentFindings(block, PRINT_WIDTH)[0].message).toBe(
      `3 prose lines, widest 9 columns: a comment is one line of at most ${PRINT_WIDTH} columns`
    );
  });
});

describe('commentFindings: a source line cite', () => {
  const rulesWide = (text) =>
    commentBlocks('file.ts', `const first = 1;\n${text}\nconst last = 2;\n`).map((block) =>
      commentFindings(block, 110).map((finding) => finding.rule)
    );

  it('passes a bare cite', () => {
    expect(rulesWide('// `label.cpp:272`')).toEqual([[]]);
  });

  it('passes a cite with the Godot function it names', () => {
    expect(rulesWide('/** `_find_highest_node` (`skin_tool.cpp:33-48`). */')).toEqual([[]]);
  });

  it('fails a cite that retells what Godot does', () => {
    expect(rulesWide('// Godot sums the lines here (label.cpp:272).')).toEqual([['retold-cite']]);
  });

  it('fails a header cite with prose after it', () => {
    expect(rulesWide('/** `_draw` (`text_server.h:120`): the least height, the first on a tie. */')).toEqual([
      ['retold-cite'],
    ]);
  });

  it('fails a cite of a library Godot ships with prose, as a FreeType C file', () => {
    expect(rulesWide('// The driver takes the strike first (`ttgload.c:2385-2490`).')).toEqual([
      ['retold-cite'],
    ]);
  });

  it('fails a HarfBuzz header cite with prose', () => {
    expect(rulesWide('// The shaper skips it here (`hb-ot-layout.hh:120`).')).toEqual([['retold-cite']]);
  });

  it('passes a cite of a driver Godot does not ship with the note that explains it', () => {
    expect(
      rulesWide('// Mesa `lp_bld_sample.c:948` halves log2(0), so the probe reads one level up.')
    ).toEqual([[]]);
  });

  it('fails a retold Godot cite in a comment that names another project elsewhere', () => {
    expect(rulesWide('// Godot sums the lines here (label.cpp:272), unlike three.js.')).toEqual([
      ['retold-cite'],
    ]);
  });

  it('passes prose that names a source file with no line', () => {
    expect(rulesWide('// Kept apart from shader_language.cpp, which parses.')).toEqual([[]]);
  });
});

/** Each cite form a review raised, and whether `retold-cite` fails it. */
const CITE_FORMS = [
  ['a bare Godot cite', '// label.cpp:272', false],
  ['a cite with its function in backticks', '// `Label::shape` label.cpp:272', false],
  ['a cite in a code span', '// `label.cpp:272`', false],
  ['a Godot cite with prose', '// Godot sums the lines here (label.cpp:272).', true],
  ['a line range with prose', '// The loop at label.cpp:272-290 sums the lines.', true],
  ['a FreeType C cite with prose', '// The driver takes the strike first (`ttgload.c:2385`).', true],
  ['a HarfBuzz header cite with prose', '// The shaper skips it here (`hb-ot-layout.hh:120`).', true],
  ['an Objective-C++ cite with prose', '// Godot asks the font here (font_matcher.mm:40).', true],
  ['a Java cite with prose', '// Godot reads the insets here (GodotIO.java:120).', true],
  ['a Kotlin cite with prose', '// The editor starts the game here (GodotEditor.kt:200).', true],
  ['an inline C++ cite with prose', '// Jolt normalises the axis here (Vec3.inl:80).', true],
  ['a GLSL cite with prose', '// The shader clamps it (scene_forward_clustered.glsl:900).', true],
  [
    'a cite another project names first',
    '// Mesa `lp_bld_sample.c:948` halves log2(0) on this driver.',
    false,
  ],
  [
    'a retold Godot cite beside another project',
    '// Godot sums the lines here (label.cpp:272), unlike three.js.',
    true,
  ],
  ['a Godot cite after another project', '// Unlike Chromium Godot clamps it at label.cpp:272', true],
  ['a source file named with no line', '// Kept apart from shader_language.cpp, which parses.', false],
];

describe('retold-cite over every form the reviews raised', () => {
  const rules = (text) =>
    commentBlocks('file.ts', `const first = 1;\n${text}\nconst last = 2;\n`).flatMap((block) =>
      commentFindings(block, 110).map((finding) => finding.rule)
    );

  it.each(CITE_FORMS)('%s', (_form, comment, isRetold) => {
    expect(rules(comment).includes('retold-cite')).toBe(isRetold);
  });
});
