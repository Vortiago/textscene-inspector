import { describe, expect, it } from 'vitest';
import { groundedArm } from '../../../../linter/ruleArms.js';
import { emptiedByBones } from './jointsEmptiedByBones.js';

const { slotOf, initial, effect } = emptiedByBones(
  'x.cpp:1',
  groundedArm('test-arm', { kind: 'configuration-warning' })
);

describe('emptiedByBones', () => {
  it('names the bone that a path sets, a tail that Godot ignores included', () => {
    expect(slotOf('root_bone')).toBe('root_bone');
    expect(slotOf('root_bone/x')).toBe('root_bone');
    expect(slotOf('end_bone')).toBe('end_bone');
    expect(slotOf('end_bone/')).toBe('end_bone');
  });

  it('leaves out each path that sets no bone index', () => {
    for (const path of [
      'root_bone_name',
      'end_bone_name',
      'end_bone/length',
      'end_bone/direction',
      'end_bone/x',
    ])
      expect(slotOf(path)).toBeNull();
  });

  it('starts each bone unset, and cites the line that empties the joints', () => {
    expect(initial).toBe(-1);
    expect(effect).toContain('(x.cpp:1)');
  });
});
