import { afterEach, describe, expect, it, vi } from 'vitest';
import { withoutHookRepository } from './hookEnvironment.mjs';

describe('withoutHookRepository', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('drops the repository, the work tree and the index of a hook', () => {
    const hook = { GIT_DIR: '/r/.git', GIT_WORK_TREE: '/r', GIT_INDEX_FILE: '/r/.git/index', PATH: '/bin' };
    expect(withoutHookRepository(hook)).toEqual({ PATH: '/bin' });
  });

  it('leaves the environment it reads as it is', () => {
    const hook = { GIT_DIR: '/r/.git' };
    withoutHookRepository(hook);
    expect(hook).toEqual({ GIT_DIR: '/r/.git' });
  });

  it('keeps every other git variable, and reads the process where the caller gives none', () => {
    vi.stubEnv('GIT_DIR', '/r/.git');
    vi.stubEnv('GIT_AUTHOR_NAME', 'A');
    expect(withoutHookRepository()).toMatchObject({ GIT_AUTHOR_NAME: 'A' });
    expect(withoutHookRepository()).not.toHaveProperty('GIT_DIR');
  });
});
