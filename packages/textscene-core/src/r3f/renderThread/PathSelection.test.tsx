import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { PathSelection } from './PathSelection';
import { useSelectedNodePath } from '../contexts/SelectionContext';
import { TscnSceneProvider } from '../TscnSceneProvider';
import { openScene } from '../../scene/openScene';
import type { ResourceProvider } from '../../resources/ResourceProvider';

const NO_FILES: ResourceProvider = { loadResource: async () => null };
const SCENE = `[gd_scene format=3]

[node name="Root" type="Node3D"]

[node name="Cube" type="Node3D" parent="."]
`;

describe('PathSelection', () => {
  it('outlines a node the scene gains after the page named it', () => {
    const scene = openScene({ source: null, provider: NO_FILES });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <TscnSceneProvider scene={scene}>
        <PathSelection scene={scene} path="Cube">
          {children}
        </PathSelection>
      </TscnSceneProvider>
    );
    const { result } = renderHook(() => useSelectedNodePath(), { wrapper });

    act(() => scene.setSource(SCENE));

    expect(result.current).toBe('Root/Cube');
  });
});
