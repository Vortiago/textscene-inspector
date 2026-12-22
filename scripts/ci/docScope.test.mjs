import { describe, expect, it } from 'vitest';
import { isDocument } from './docScope.mjs';

describe('isDocument', () => {
  it.each([
    'AGENTS.md',
    'GLOSSARY.md',
    'docs/adr/0001-unified-slice-react-free-linter.md',
    'docs/comparison/images/complex-2d-gui-godot.png',
    'docs/showcase/web/orbit.webm',
    'docs/comparison/images/complex-2d-gui.mode',
    'packages/textscene-core/src/nodes/2d/line2d/comparison.md',
    'scripts/perf/README.md',
    '.claude/skills/fix-issue/SKILL.md',
    '.github/pull_request_template.md',
    'githooks/README.md',
  ])('is true for %s', (path) => {
    expect(isDocument(path)).toBe(true);
  });

  it.each([
    ['a file the extension package ships', 'apps/textscene-vscode/README.md'],
    ['the guide the shader job generates', 'apps/textscene-three-godot-shaders/guide/types-and-literals.md'],
    ['the notices the packages ship', 'THIRD-PARTY-NOTICES.md'],
    ['the licence', 'LICENSE'],
    ['a corpus file', 'scenes/fixtures/README.md'],
    ['code', 'packages/textscene-core/src/index.ts'],
    ['a script', 'scripts/ci/docScope.mjs'],
    ['the CI workflow', '.github/workflows/ci.yml'],
    ['an action of the CI workflow', '.github/actions/setup/action.yml'],
    ['agent configuration', '.claude/settings.json'],
    ['code beside the documents', 'docs/comparison/build.mjs'],
    ['a file no pattern names', 'tools/notes.txt'],
    ['a root file that is no document by its name', 'notes.md'],
  ])('is false for %s: %s', (_, path) => {
    expect(isDocument(path)).toBe(false);
  });
});
