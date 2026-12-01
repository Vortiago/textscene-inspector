import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { HierarchyProvider, useOptionalHierarchy } from './HierarchyContext';
import { createSceneGraphFromTscnScene } from '../../core/SceneGraph.testkit';

describe('HierarchyContext', () => {
  it('exposes the provided sceneGraph and panelId', () => {
    const graph = createSceneGraphFromTscnScene({ nodes: [] });
    const { result } = renderHook(() => useOptionalHierarchy(), {
      wrapper: ({ children }) => (
        <HierarchyProvider value={{ sceneGraph: graph, panelId: 'panel-a' }}>{children}</HierarchyProvider>
      ),
    });
    expect(result.current?.sceneGraph).toBe(graph);
    expect(result.current?.panelId).toBe('panel-a');
  });

  it('allows sceneGraph to be null (loading state)', () => {
    const { result } = renderHook(() => useOptionalHierarchy(), {
      wrapper: ({ children }) => (
        <HierarchyProvider value={{ sceneGraph: null, panelId: 'p' }}>{children}</HierarchyProvider>
      ),
    });
    expect(result.current?.sceneGraph).toBeNull();
  });

  it('answers null outside a HierarchyProvider, as a canvas mounted alone in a test reads it', () => {
    const { result } = renderHook(() => useOptionalHierarchy());
    expect(result.current).toBeNull();
  });
});
