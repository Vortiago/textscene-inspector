import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useSourceColorView } from './sourceColorView';
import { useProjectSettings } from '../contexts/ProjectSettingsContext';
import { withProject } from '../testing/ProjectFixture';

const project = (method: string) => withProject(`[rendering]\n\nrenderer/rendering_method="${method}"\n`);

describe('useSourceColorView', () => {
  it('is the decoding view with no project, which Forward+ draws', () => {
    const { result } = renderHook(() => useSourceColorView(), { wrapper: withProject(null) });
    expect(result.current).toBe('decoding');
  });

  it('is the plain view in a gl_compatibility project', async () => {
    const { result } = renderHook(() => useSourceColorView(), { wrapper: project('gl_compatibility') });
    await waitFor(() => expect(result.current).toBe('plain'));
  });

  it('is the decoding view for a renderer Godot does not know (edge case)', async () => {
    const { result } = renderHook(
      () => ({ view: useSourceColorView(), project: useProjectSettings().settings }),
      { wrapper: project('unknown') }
    );
    await waitFor(() => expect(result.current.project).not.toBeNull());
    expect(result.current.view).toBe('decoding');
  });
});
