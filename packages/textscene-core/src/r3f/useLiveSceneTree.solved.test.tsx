import { describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createSceneGraphFromTscnScene } from '../core/SceneGraph.testkit.js';
import { TscnParser } from '../parser/TscnParser.js';
import { ResourceLoaderProvider } from '../resources/ResourceLoaderContext.js';
import { createFakeResourceLoader } from '../resources/testing/createFakeResourceLoader.js';
import { HierarchyProvider } from './contexts/HierarchyContext.js';
import { usePublishControlLocalTransforms, YSortProvider } from './contexts/YSortContext.js';
import { transform2DFromRotation } from '../godot/math/transform2d.js';
import './sceneLiveTree';
import { useSharedLiveTree, useSolvedLiveTree } from './useLiveSceneTree.js';

const SCENE = `[gd_scene format=3]

[node name="World" type="Node2D"]

[node name="Box" type="Control" parent="."]

[node name="Cam" type="Camera2D" parent="Box"]
`;

function mount({ hasScene = true } = {}) {
  const { loader } = createFakeResourceLoader();
  const sceneGraph = hasScene ? createSceneGraphFromTscnScene(new TscnParser().parse(SCENE)) : null;
  const wrapper = ({ children }: { children: ReactNode }) => (
    <HierarchyProvider value={{ sceneGraph, panelId: 'p' }}>
      <ResourceLoaderProvider loader={loader}>
        <YSortProvider>{children}</YSortProvider>
      </ResourceLoaderProvider>
    </HierarchyProvider>
  );
  const { result } = renderHook(
    () => ({
      shared: useSharedLiveTree(),
      solved: useSolvedLiveTree(),
      publish: usePublishControlLocalTransforms()!,
    }),
    { wrapper }
  );
  return result;
}

describe('useSolvedLiveTree', () => {
  it('holds the transforms the Control walk solved, where the shared tree does not', () => {
    const result = mount();
    const solve = new Map([['World/Box', transform2DFromRotation(0, { x: 20, y: 30 })]]);

    act(() => result.current.publish('walk', solve));

    expect(result.current.solved?.ctx.controlTransforms).toEqual(solve);
    expect(result.current.shared?.ctx.controlTransforms?.size ?? 0).toBe(0);
  });

  it('keeps its tree while a solve changes nothing', () => {
    const result = mount();
    act(() =>
      result.current.publish('walk', new Map([['World/Box', transform2DFromRotation(0, { x: 20, y: 30 })]]))
    );
    const before = result.current.solved;

    act(() =>
      result.current.publish('walk', new Map([['World/Box', transform2DFromRotation(0, { x: 20, y: 30 })]]))
    );

    expect(result.current.solved).toBe(before);
  });

  it('is the shared tree before the walk has solved a Control (edge case)', () => {
    const result = mount();

    expect(result.current.solved).not.toBeNull();
    expect(result.current.solved).toBe(result.current.shared);
  });

  it('is null without a scene (error path)', () => {
    expect(mount({ hasScene: false }).current.solved).toBeNull();
  });
});
