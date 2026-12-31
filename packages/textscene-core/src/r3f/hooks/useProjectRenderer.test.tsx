import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { withSettledProject } from '../testing/ProjectFixture';
import { useProjectRenderer } from './useProjectRenderer';

/** The renderer once `project` has landed. */
async function settledRenderer(project: string | null) {
  const { ProjectFixture, untilSettled } = withSettledProject(project);
  const { result } = renderHook(() => useProjectRenderer(), { wrapper: ProjectFixture });
  await untilSettled();
  return result.current;
}

const projectWith = (method: string) => `[rendering]\n\nrenderer/rendering_method="${method}"\n`;

describe('useProjectRenderer', () => {
  it('is Forward+ with no project', async () => {
    expect(await settledRenderer(null)).toBe('forward_plus');
  });

  it.each(['forward_plus', 'mobile', 'gl_compatibility'])('is %s in a project that sets it', async (name) => {
    expect(await settledRenderer(projectWith(name))).toBe(name);
  });

  it('is Forward+ for a name of no renderer, as Godot draws it (edge case)', async () => {
    expect(await settledRenderer(projectWith('vulkan'))).toBe('forward_plus');
  });
});
