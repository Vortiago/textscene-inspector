import { useLayoutEffect, useMemo } from 'react';
import { useProjectRenderer } from '../hooks/useProjectRenderer.js';
import { useOptionalHierarchy } from '../contexts/HierarchyContext.js';
import type { Scene } from '../../scene/openScene.js';
import { propertyWriteRevision } from '../../scene/writeRevisions.js';
import { useSceneSnapshot } from '@textscene/utils/sceneRead';
import { perObject } from '@textscene/utils/perObject';
import { TargetRenderState } from './renderGate.js';
import type { SubViewportProperties } from '../../nodes/viewport/subviewport/types.js';
import { useViewportGate } from './useViewportGate.js';
import type { UpdateGate } from './viewportGate.js';

interface GatedViewport {
  gate: UpdateGate;
  clearMode: number;
  renderState: TargetRenderState;
}

export function useGatedViewport(path: string, properties: SubViewportProperties): GatedViewport {
  const gate = useViewportGate(path, properties.render_target_update_mode);
  const renderState = useViewportRenderState(path, gate.updateMode);
  return { gate, clearMode: properties.render_target_clear_mode, renderState };
}

/** The scope of a viewport that no parsed scene holds, as in a test that mounts one alone. */
const NO_SCENE = {};

/** The renders of each viewport pass, by parsed scene, then by the mounted pass's token for its renderer. */
const renderStatesOf = perObject((_scene: object) => perObject((_token: object) => new TargetRenderState()));

function useSetterRevision(host: Scene | undefined, path: string, property: string): number {
  return useSceneSnapshot(host, (scene) => propertyWriteRevision(scene.written(), path, property), 0);
}

/** The renders of one pass's target. A resize keeps them. A remount, a parse and another renderer do not. */
export function useViewportRenderState(path: string, updateMode: number): TargetRenderState {
  const hierarchy = useOptionalHierarchy();
  const scene = hierarchy?.sceneGraph ?? NO_SCENE;
  const host = hierarchy?.scene;
  const update = useSetterRevision(host, path, 'render_target_update_mode');
  const clear = useSetterRevision(host, path, 'render_target_clear_mode');
  const renderer = useProjectRenderer();
  // `useViewportTarget` makes a new target for each renderer.
  const token = useMemo(() => ({ renderer }), [renderer]);
  const state = renderStatesOf(scene)(token);
  // viewport.cpp:5475-5478
  useLayoutEffect(() => state.rearm(), [state, updateMode, update]);
  useLayoutEffect(() => state.rearmClear(), [state, clear]);
  return state;
}
