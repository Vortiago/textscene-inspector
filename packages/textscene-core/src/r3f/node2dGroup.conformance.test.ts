/**
 * Drift guard: a Node2D's transform props go on a `<Node2DGroup>`, never a bare `<group>`, whose
 * double Euler compose turns by other cosines than Godot's float ones.
 */
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isProductionSource, jsxTags, reportOffenders, walkSources } from './testing/sourceScan';

const SOURCE_ROOTS = ['../nodes', '../r3f'].map((dir) => join(import.meta.dirname, dir));

const READS_NODE2D_PROPS = /\bnode2dGroupProps(Of)?\b/;

function node2dPropsReaders() {
  return walkSources(
    SOURCE_ROOTS,
    (name, path) => name.endsWith('.tsx') && isProductionSource(name, path)
  ).filter(({ source }) => READS_NODE2D_PROPS.test(source));
}

/** Lines of a bare `<group>` that spreads props, in a file that builds Node2D group props. */
function spreadGroupLines(source: string): number[] {
  return jsxTags(source, /<group(?![A-Za-z0-9])/)
    .filter(({ tag }) => tag.includes('{...'))
    .map(({ line }) => line);
}

describe('Node2D group conformance', () => {
  it('spreads Node2D group props on a <Node2DGroup>, never a bare <group>', () => {
    const offenders = reportOffenders(node2dPropsReaders(), spreadGroupLines);
    expect(offenders, `use <Node2DGroup> for these Node2D transforms: ${offenders.join(', ')}`).toEqual([]);
  });

  it('would catch a spread on a bare <group>, and only that', () => {
    expect(spreadGroupLines('  <group name={n} {...transform}>')).toEqual([1]);
    expect(spreadGroupLines('  <group\n    {...transform}\n  >')).toEqual([1]);
    expect(spreadGroupLines('  <Node2DGroup {...transform}>')).toEqual([]);
    expect(spreadGroupLines('  <group renderOrder={key}>')).toEqual([]);
  });

  it('reads every file that builds Node2D group props', () => {
    expect(node2dPropsReaders().length).toBeGreaterThanOrEqual(5);
  });
});
