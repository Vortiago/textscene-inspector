/**
 * Multi-line value accumulation in `TscnParserCore` stays O(total length).
 * `multilineStrings.test.ts` pins correctness. A quadratic scan takes about 119s at
 * 20k lines, so an absolute ceiling separates the two on any CI machine without the
 * timer noise a small-versus-small ratio has.
 */

import { describe, expect, it } from 'vitest';
import { TscnParser } from './TscnParser';

/** Build a `.tscn` document whose Label `text` spans `lineCount` physical lines. */
function buildMultilineScene(lineCount: number): string {
  const bodyLines: string[] = [];
  for (let i = 0; i < lineCount; i++) {
    // Varied content, so no unrelated optimisation can compress or cache the value.
    bodyLines.push(`Line number ${i} of a very long pathological label value.`);
  }

  return [
    '[gd_scene format=3]',
    '',
    '[node name="Title" type="Label"]',
    `text = "${bodyLines[0]}`,
    ...bodyLines.slice(1),
    `${bodyLines[lineCount - 1]}"`,
    'horizontal_alignment = 1',
    '',
  ].join('\n');
}

describe('multi-line value scanning performance', () => {
  it('parses a scene with a very long multi-line string value within a generous bound', () => {
    const LINE_COUNT = 20000; // matches the catastrophic case measured on the unfixed parser
    const content = buildMultilineScene(LINE_COUNT);

    const start = performance.now();
    const scene = new TscnParser().parse(content);
    const elapsedMs = performance.now() - start;

    // The value still rejoins and parsing continues past it.
    const title = scene.nodes.find((n) => n.name === 'Title');
    const titleProps = title?.properties as Record<string, unknown> | undefined;
    expect(titleProps?.text).toContain('Line number 0 of a very long pathological label value.');
    expect(titleProps?.horizontalAlignment).toBe(1);

    // O(L) runs well under a second. O(L^2) takes about 119s at this size, so the
    // bound sits about 50x from each.
    expect(elapsedMs).toBeLessThan(2000);
  });
});

const HEADINGS_ON_ONE_LINE = 20000;
const child = (i: number) => `[node name="N${i}" type="Node2D" parent="."]`;
const valueThenChild = (i: number) => `${child(i)} position = Vector2(${i}, 0)`;

/** Each way a line resumes after a heading or a value, its line repeated and ended by a `;` comment. */
const RESUMED_LINES = [
  {
    resume: 'after a heading',
    line: Array.from({ length: HEADINGS_ON_ONE_LINE }, (_, i) => child(i)).join(' '),
  },
  {
    resume: 'after a value',
    line: Array.from({ length: HEADINGS_ON_ONE_LINE }, (_, i) => valueThenChild(i)).join(' '),
  },
  {
    resume: 'after a value over two lines',
    line: `text = "a\nb" ${Array.from({ length: HEADINGS_ON_ONE_LINE }, (_, i) => child(i)).join(' ')}`,
  },
];

describe('a line read again from a column', () => {
  // About 50 s with the comment stripped again on each resume, under a second once per line.
  it.each(RESUMED_LINES)('reads a line resumed $resume once, its comment too', ({ line }) => {
    const content = `[gd_scene format=3]\n\n[node name="Root" type="Node2D"]\n${line} ;comment\n`;

    const start = performance.now();
    const scene = new TscnParser().parse(content);
    const elapsedMs = performance.now() - start;

    expect(scene.nodes[0]?.children).toHaveLength(HEADINGS_ON_ONE_LINE);
    expect(elapsedMs).toBeLessThan(2000);
  });
});
