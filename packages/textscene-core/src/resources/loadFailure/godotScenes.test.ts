import { describe, expect, it, vi } from 'vitest';
import { createResourceProcessor } from '../createResourceProcessor';
import { ResourceEventBus } from '../ResourceEventBus';
import { mountedResource } from './godotScenes';

const path = 'res://rig.glb';

function source(cached: string | null | undefined, retained?: string) {
  const processor = createResourceProcessor<string>({
    eventBus: new ResourceEventBus(),
    resourceType: 'glb',
    loadDirectly: async () => 'new',
  });
  return { ...processor, getCached: () => cached, getReloading: vi.fn(() => retained) };
}

describe('mountedResource', () => {
  it('reads the cached replacement without consulting the old value', () => {
    const glbs = source('new', 'old');
    expect(mountedResource(glbs, path)).toBe('new');
    expect(glbs.getReloading).not.toHaveBeenCalled();
  });

  it('reads the pinned value while its replacement is pending', () => {
    const glbs = source(undefined, 'old');
    expect(mountedResource(glbs, path)).toBe('old');
    expect(glbs.getReloading).toHaveBeenCalledWith(path);
  });

  it('keeps a cached failure even when a previous value is retained', () => {
    const glbs = source(null, 'old');
    expect(mountedResource(glbs, path)).toBeNull();
    expect(glbs.getReloading).not.toHaveBeenCalled();
  });

  it('returns undefined when an unpinned path has no cached value', () => {
    expect(mountedResource(source(undefined), path)).toBeUndefined();
  });
});
