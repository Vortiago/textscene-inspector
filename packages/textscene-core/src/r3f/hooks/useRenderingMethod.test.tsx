import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { withProject } from '../testing/ProjectFixture';
import { useRenderingMethod } from './useRenderingMethod';

const methodUnder = (project: string | null) =>
  renderHook(() => useRenderingMethod(), { wrapper: withProject(project) }).result;

describe('useRenderingMethod', () => {
  it('is Godot’s default with no project', () => {
    expect(methodUnder(null).current).toBe('forward_plus');
  });

  it('is Godot’s default for a name no renderer has (edge case)', async () => {
    const method = methodUnder('[rendering]\n\nrenderer/rendering_method="unknown"\n');
    await waitFor(() => expect(method.current).toBe('forward_plus'));
  });

  it.each(['mobile', 'gl_compatibility'])('is %s once a project that sets it has landed', async (name) => {
    const method = methodUnder(`[rendering]\n\nrenderer/rendering_method="${name}"\n`);
    expect(method.current).toBe('forward_plus');
    await waitFor(() => expect(method.current).toBe(name));
  });
});
