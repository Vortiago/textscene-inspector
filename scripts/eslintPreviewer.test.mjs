import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import { findRepoRoot } from './repoRoot.mjs';

const root = findRepoRoot();
const eslint = new ESLint({ cwd: root });
const SHELL = 'packages/textscene-previewer/src/TscnPreviewShell/sample.ts';
const SHELL_TEST = 'packages/textscene-previewer/src/TscnPreviewShell/sample.test.ts';
/** Held apart, so a scan of the imports through core does not read a sample here as one. */
const CORE = '@textscene/core';

/** How many imports the previewer guard refuses in `code`, linted as the file at `path`. */
async function refusedIn(code, path = SHELL) {
  const [result] = await eslint.lintText(code, { filePath: `${root}/${path}` });
  return result.messages.filter((message) => message.ruleId === 'no-restricted-imports').length;
}

const importOf = (specifier) => `import { a } from '${specifier}';\nexport { a };\n`;

describe('the previewer guard', () => {
  it.each([
    '@textscene/renderer',
    '@textscene/utils/logger',
    `${CORE}/godot`,
    `${CORE}/animationTransport`,
    'react',
    '../ViewportToolbar/ViewportToolbar.js',
  ])('accepts %s', async (specifier) => {
    expect(await refusedIn(importOf(specifier))).toBe(0);
  });

  it.each([
    CORE,
    `${CORE}/renderer`,
    `${CORE}/linter`,
    '@textscene/tscn',
    '../../../textscene-core/src/scene/openScene.js',
    'node:fs',
  ])('refuses %s', async (specifier) => {
    expect(await refusedIn(importOf(specifier))).toBe(1);
  });

  it('refuses a path into core in a test', async () => {
    expect(await refusedIn(importOf('../../../textscene-core/src/scene/openScene.js'), SHELL_TEST)).toBe(1);
  });

  it('accepts the dev kit and node:fs in a test', async () => {
    expect(
      await refusedIn(
        `import { a } from '@textscene/dev-kit';\nimport { b } from 'node:fs';\nexport { a, b };\n`,
        SHELL_TEST
      )
    ).toBe(0);
  });

  it('refuses the dev kit in production code', async () => {
    expect(await refusedIn(importOf('@textscene/dev-kit'))).toBe(1);
  });
});
