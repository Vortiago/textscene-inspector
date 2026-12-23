import { describe, expect, it } from 'vitest';
import { isBundleInput } from './bundleInputs.mjs';

describe('isBundleInput', () => {
  it('holds a source of a package the webview bundles', () => {
    expect(isBundleInput('packages/textscene-core/src/godot/math/vector.ts')).toBe(true);
  });

  it('holds the build config of the webview package', () => {
    expect(isBundleInput('apps/textscene-vscode/esbuild.config.mjs')).toBe(true);
  });

  it('leaves out a document beside the sources', () => {
    expect(isBundleInput('packages/textscene-core/src/README.md')).toBe(false);
  });

  it('leaves out a script outside every bundled package', () => {
    expect(isBundleInput('scripts/check-bundle-size/pushSize.mjs')).toBe(false);
  });
});
