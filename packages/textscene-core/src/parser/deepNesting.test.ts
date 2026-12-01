import { describe, expect, it } from 'vitest';
import { TscnParser } from './TscnParser';

/** Past the call stack: Godot 4.6.3 loads 10,500 levels and crashes from 11,000 (`loadOracle.mjs`). */
const DEEP = `${'['.repeat(100_000)}0${']'.repeat(100_000)}`;
const HEADER = '[gd_scene format=3]\n\n';
const ROOT = '[node name="Root" type="Node"]\n';
const CHILD = '[node name="B" type="Node" parent="."]';

/** Each place the parser reads a value with the recursive value reader. */
const PLACES = [
  ['a header field', `[gd_scene format=3 x=${DEEP}]\n\n${ROOT}`],
  ['a heading field', `${HEADER}[node name="Root" type="Node" x=${DEEP}]\n`],
  ['a body value', `${HEADER}${ROOT}metadata/a = ${DEEP}\n`],
  ['a body value with a heading after it on its line', `${HEADER}${ROOT}metadata/a = ${DEEP} ${CHILD}\n`],
  ['a body value over several lines', `${HEADER}${ROOT}metadata/a = [\n${DEEP}\n]\n${CHILD}\n`],
];

describe('a value nested past the call stack', () => {
  it.each(PLACES)('in %s parses without throwing', (_place, text) => {
    expect(() => new TscnParser().parse(text)).not.toThrow();
  });
});
