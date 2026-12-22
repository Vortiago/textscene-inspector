import { describe, expect, it } from 'vitest';
import { rendersGoldens } from './visualScope.mjs';

describe('rendersGoldens', () => {
  it.each([
    'README.md',
    'docs/adr/0001-x.md',
    'apps/textscene-web/src/r3f-main.dev-site.test.tsx',
    'packages/textscene-core/src/linter/index.ts',
    'packages/textscene-core/src/nodes/3d/meshinstance3d/linter.ts',
    'packages/textscene-core/src/nodes/3d/meshinstance3d/linterParser.ts',
    'packages/textscene-core/src/nodes/3d/meshinstance3d/index.linter.ts',
    'apps/textscene-vscode/src/extension.ts',
    'apps/textscene-linter/src/cli.ts',
    '.github/workflows/pages.yml',
    '.github/workflows/claude-review.yml',
    '.github/workflows/labeler.yml',
    '.github/labeler.yml',
    'scripts/compare-docs/build-gallery.mjs',
    'scripts/githooks/prePush.mjs',
  ])('is false for %s: prose, a test, a linter rule, another app or a script', (path) => {
    expect(rendersGoldens(path)).toBe(false);
  });

  it('is true for a node slice that renders', () => {
    expect(rendersGoldens('packages/textscene-core/src/nodes/3d/meshinstance3d/Component.tsx')).toBe(true);
  });

  it('is true for the shared renderer, the web app and the lockfile', () => {
    expect(rendersGoldens('packages/textscene-core/src/r3f/TscnCanvas.tsx')).toBe(true);
    expect(rendersGoldens('apps/textscene-web/src/r3f-main.tsx')).toBe(true);
    expect(rendersGoldens('pnpm-lock.yaml')).toBe(true);
  });

  it('is true for a scene fixture and for a script the harness imports', () => {
    expect(rendersGoldens('scenes/fixtures/unit-plane-mesh.tscn')).toBe(true);
    expect(rendersGoldens('scripts/godot-ref/run.mjs')).toBe(true);
    expect(rendersGoldens('scripts/corpusRoots.mjs')).toBe(true);
    expect(rendersGoldens('scripts/githooks/changes.mjs')).toBe(true);
    expect(rendersGoldens('scripts/githooks/negativeFixtures.mjs')).toBe(true);
  });

  it('is true for a change to ci.yml, which defines the run itself', () => {
    expect(rendersGoldens('.github/workflows/ci.yml')).toBe(true);
  });

  it('is true for a change to an action that ci.yml runs', () => {
    expect(rendersGoldens('.github/actions/setup/action.yml')).toBe(true);
  });

  it('is true for a change to the image the capture jobs run in', () => {
    expect(rendersGoldens('.github/ci-image/Dockerfile')).toBe(true);
  });
});
