import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import * as THREE from 'three';
import { SelectionProvider, useSelectedNodePath, useSelection } from './SelectionContext';

function wrap({ children }: { children: ReactNode }) {
  return <SelectionProvider>{children}</SelectionProvider>;
}

function useSelectionAndPath() {
  return { selection: useSelection(), selectedNodePath: useSelectedNodePath() };
}

describe('SelectionContext.clearSelection', () => {
  it('clears the outlined path and keeps the objects of the nodes still mounted', () => {
    const { result } = renderHook(useSelectionAndPath, { wrapper: wrap });
    const fakeObject = new THREE.Object3D();

    act(() => {
      result.current.selection.setSelectedNodePath('Root/Mesh');
      result.current.selection.registerNodeObject('Root/Mesh', fakeObject);
    });

    expect(result.current.selectedNodePath).toBe('Root/Mesh');
    expect(result.current.selection.nodeObjectMap.has('Root/Mesh')).toBe(true);

    act(() => {
      result.current.selection.clearSelection();
    });

    expect(result.current.selectedNodePath).toBeNull();
    expect(result.current.selection.nodeObjectMap.get('Root/Mesh')).toBe(fakeObject);
  });

  it('clears an already empty state without a throw', () => {
    const { result } = renderHook(useSelectionAndPath, { wrapper: wrap });

    act(() => {
      result.current.selection.clearSelection();
      result.current.selection.clearSelection();
    });

    expect(result.current.selectedNodePath).toBeNull();
    expect(result.current.selection.nodeObjectMap.size).toBe(0);
  });
});
