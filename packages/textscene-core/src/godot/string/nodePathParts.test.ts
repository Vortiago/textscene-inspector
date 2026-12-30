import { describe, expect, it } from 'vitest';
import { sameNodePath, storedNodePath } from './nodePathParts';

describe('storedNodePath', () => {
  it.each([
    ['Rig/Skeleton3D:Hip', 'Rig/Skeleton3D:Hip'],
    ['/root//Box/', '/root/Box'],
    ['Box:position:x:', 'Box:position:x'],
    [':position', ':position'],
  ])('keeps the names and the subnames of "%s"', (path, stored) => {
    expect(storedNodePath(path)).toBe(stored);
  });

  it('is empty for an empty path', () => {
    expect(storedNodePath('')).toBe('');
  });

  it('is empty where an empty subname fails the path', () => {
    expect(storedNodePath('Box::x')).toBe('');
  });
});

describe('sameNodePath', () => {
  // node_path.cpp:102, node_path.cpp:394
  it.each([
    ['Box', 'Box', true],
    ['Rig/Skeleton3D:Hip', 'Rig/Skeleton3D:Hip', true],
    ['Box/', 'Box', true],
    ['Rig//Box', 'Rig/Box', true],
    ['Box:', 'Box', true],
    ['', '', true],
    ['./Box', 'Box', false],
    ['../Held/Box', 'Box', false],
    ['/Box', 'Box', false],
    ['Box', 'box', false],
    ['Rig/Box', 'Box', false],
    ['Skeleton3D:Hip', 'Skeleton3D', false],
    ['Skeleton3D:Hip', 'Skeleton3D:Leg', false],
    ['Box:position:x', 'Box:position', false],
    ['Box', '', false],
  ])('reads "%s" and "%s" as equal: %s', (a, b, isSame) => {
    expect(sameNodePath(a, b)).toBe(isSame);
  });
});
