import { describe, expect, it } from 'vitest';
import { storedNodePath } from './nodePathParts';

describe('storedNodePath', () => {
  it.each([
    ['Rig/Skeleton3D:Hip', 'Rig/Skeleton3D:Hip'],
    ['/root//Box/', '/root/Box'],
    ['Box:position:x:', 'Box:position:x'],
    [':position', ':position'],
    ['./Box', './Box'],
    ['../Held/Box', '../Held/Box'],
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
