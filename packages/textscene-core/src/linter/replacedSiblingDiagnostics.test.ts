import { describe, expect, it } from 'vitest';
import { lintRule } from './testing/testkit.js';
import { FILE_DIAGNOSTICS } from './fileDiagnostics.js';
import { StrictTscnParser } from './StrictTscnParser.js';
import { replacedSiblingDiagnostics } from './replacedSiblingDiagnostics.js';
import './index.js';

const REPLACED = FILE_DIAGNOSTICS.replacedSibling.ruleName;

/** The warnings of `source` alone, without the linter's other passes. */
function replacedIn(source: string) {
  const { scene } = new StrictTscnParser().parse(source);
  return replacedSiblingDiagnostics(scene!);
}

const TWO_SIBLINGS = [
  '[gd_scene format=3]',
  '[node name="Root" type="Node2D"]',
  '[node name="A" type="Node2D" parent="."]',
  '[node name="C" type="Node2D" parent="A"]',
  '[node name="A" type="Node2D" parent="."]',
].join('\n');

describe('a sibling a later heading of its name replaces', () => {
  it('warns on the earlier heading and names the later one', () => {
    const [report, ...rest] = lintRule(TWO_SIBLINGS, REPLACED);
    expect(rest).toEqual([]);
    expect(report).toBeAtTier('warning');
    expect(report).toMatchObject({ nodeName: 'A', location: { line: 3 } });
    expect(report!.message).toContain('line 5');
    expect(report!.message).toContain('No semantic rule ran on it or on anything below it.');
  });

  it('warns once on a heading an empty key reads again, naming the empty key', () => {
    const source = [
      '[gd_scene format=3]',
      '[node name="Root" type="Node2D"]',
      '[node name="A" type="Node2D" parent="."]',
      '= 1',
    ].join('\n');
    const [report, ...rest] = replacedIn(source);
    expect(rest).toEqual([]);
    expect(report).toMatchObject({ nodeName: 'A', location: { line: 3 } });
    expect(report!.message).toContain('empty key');
  });

  it('says nothing about siblings of different names', () => {
    const source = TWO_SIBLINGS.replace(/name="A"([^\n]*)$/, 'name="B"$1');
    expect(replacedIn(source)).toEqual([]);
  });

  it('says nothing about a scene with only a root', () => {
    expect(replacedIn('[gd_scene format=3]\n[node name="Root" type="Node2D"]')).toEqual([]);
  });

  it('warns once for each heading a later sibling replaces', () => {
    const source = [
      '[gd_scene format=3]',
      '[node name="Root" type="Node2D"]',
      '[node name="A" type="Node2D" parent="."]',
      '[node name="A" type="Node2D" parent="."]',
      '[node name="A" type="Node2D" parent="."]',
    ].join('\n');
    expect(replacedIn(source).map(({ location }) => location?.line)).toEqual([3, 4]);
  });
});
