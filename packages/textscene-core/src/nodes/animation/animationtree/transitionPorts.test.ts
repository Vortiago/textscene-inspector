import { describe, expect, it } from 'vitest';
import { MAX_WALKED_ELEMENTS } from '../../2d/ui/shared/countWalk';
import { overlayPropertyWrites } from '../../../parser/overridePropertyWrites';
import { transitionPorts } from './transitionPorts';

const FIRST = { 'input_0/name': '"stand"' };
const SECOND = { 'input_1/name': '"go"' };
const count = (inputs: string) => ({ input_count: inputs });

// Each row is what Godot 4.6.3 loads, and whether it then plays the first input for an index of 9.
describe('transitionPorts', () => {
  it.each([
    ['names alone', { ...FIRST, ...SECOND }, ['stand', 'go'], false],
    ['a name past the next free port', { ...SECOND, ...FIRST }, ['stand'], false],
    ['a count before the names', { ...count('2'), ...FIRST, ...SECOND }, ['stand', 'go'], true],
    ['a count after the names', { ...FIRST, ...SECOND, ...count('2') }, ['stand', 'go'], true],
    ['a count alone', count('2'), ['state_0', 'state_1'], true],
    ['a count above the names', { ...FIRST, ...SECOND, ...count('3') }, ['stand', 'go', 'state_2'], true],
    ['a count below the names that follow', { ...count('1'), ...FIRST, ...SECOND }, ['stand', 'go'], true],
    ['a count below the names before it', { ...FIRST, ...SECOND, ...count('1') }, ['stand'], true],
    ['a count over a later name alone', { ...count('2'), ...SECOND }, ['state_0', 'go'], true],
    ['a count that is no number', { ...FIRST, ...count('Vector2(1, 2)') }, [], true],
    ['a count that is an array', { ...FIRST, ...count('[1, 2]') }, [], true],
    ['a count that is a text', { ...FIRST, ...SECOND, ...count('"1"') }, ['stand'], true],
    ['a count that is a bool', { ...FIRST, ...SECOND, ...count('true') }, ['stand'], true],
    ['a count that is a fraction', { ...FIRST, ...SECOND, ...count('1.9') }, ['stand'], true],
    ['a refused name for a new input', { 'input_0/name': '"s.0"', ...SECOND }, [], false],
    ['a refused name for an input', { ...count('1'), 'input_0/name': '"s/0"' }, ['state_0'], true],
    [
      'an index with a leading zero',
      { 'input_00/name': '"stand"', 'input_01/name': '"go"' },
      ['stand', 'go'],
      false,
    ],
    ['a name with a deeper path', { 'input_0/name/x': '"stand"' }, ['stand'], false],
    ['an index with a letter', { 'input_x0/name': '"stand"' }, ['stand'], false],
    ['a negative index', { 'input_-1/name': '"stand"' }, [], false],
    ['no index', { 'input_/name': '"stand"' }, ['stand'], false],
    ['no inputs', {}, [], false],
  ])('reads %s', (_what, data, names, repairsIndex) => {
    expect(transitionPorts(data)).toEqual({ names, repairsIndex });
  });

  // Godot 4.6.3 gives each of these.
  it.each([
    ['a name before a refused one', FIRST, { 'input_0/name': '"s.0"' }, ['stand']],
    [
      'a lower count before a higher one',
      { ...FIRST, ...SECOND, ...count('1') },
      count('2'),
      ['stand', 'state_1'],
    ],
    [
      'a name again, below the port it needs',
      { ...SECOND, ...FIRST },
      { 'input_1/name': '"b"' },
      ['stand', 'b'],
    ],
  ])('replays %s in file order', (_what, above, below, names) => {
    expect(transitionPorts(overlayPropertyWrites(above, below)).names).toEqual(names);
  });

  it('ends a huge count at the ceiling of a walk', () => {
    expect(transitionPorts(count('2000000000')).names).toHaveLength(MAX_WALKED_ELEMENTS);
  });
});
