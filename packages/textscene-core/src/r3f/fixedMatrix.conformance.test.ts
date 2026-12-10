import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isProductionSource, jsxTags, reportOffenders, walkSources } from './testing/sourceScan';

const SOURCE_ROOTS = ['../nodes', '../r3f'].map((dir) => join(import.meta.dirname, dir));

/** Lines of a bare `<group>` or `<object3D>` that takes a `matrix` prop. */
function bareMatrixLines(source: string): number[] {
  return jsxTags(source, /<(group|object3D)(?![A-Za-z0-9])/)
    .filter(({ tag }) => /\smatrix=/.test(tag))
    .map(({ line }) => line);
}

// A bare one never sets `matrixWorldNeedsUpdate`, so `updateWorldMatrix` hands a clip a stale world.
describe('fixed matrix conformance', () => {
  it('sets a matrix prop on a <FixedMatrixGroup> or <FixedMatrixObject3D>, never a bare element', () => {
    const sources = walkSources(
      SOURCE_ROOTS,
      (name, path) => name.endsWith('.tsx') && isProductionSource(name, path)
    );
    const offenders = reportOffenders(sources, bareMatrixLines);
    expect(offenders, `use a fixed-matrix element for these: ${offenders.join(', ')}`).toEqual([]);
  });

  it('would catch a matrix prop on a bare group or object3D, and only that', () => {
    expect(bareMatrixLines('  <group matrix={m} matrixAutoUpdate={false}>')).toEqual([1]);
    expect(bareMatrixLines('  <object3D\n    ref={r}\n    matrix={m}\n  >')).toEqual([1]);
    expect(bareMatrixLines('  <FixedMatrixGroup matrix={m}>')).toEqual([]);
    expect(bareMatrixLines('  <group matrixAutoUpdate={false}>')).toEqual([]);
  });
});
