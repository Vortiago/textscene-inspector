import { useEffect, useLayoutEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { useSelectedNodePathStore, useOptionalSelection } from '../../contexts/SelectionContext.js';
import { useOptionalHierarchy } from '../../contexts/HierarchyContext.js';
import { useHostPick, nearestHandle } from '../../hostSelection/HostSelection.js';
import { useSharedLiveTree, type SharedLiveTree } from '../../useLiveSceneTree.js';
import { useResourceLoader } from '../../../resources/ResourceLoaderContext.js';
import { livePlacements } from '../../node2dWorldTransform.js';
import { liveTreeOf } from '../../liveSceneTree.js';
import { useEditRects } from '../../editRect/editRects.js';
import { liveNodePathOf } from '../../../scene/nodePathWalk.js';
import { sameData } from '../../../utils/sameData.js';
import type { ResourceLoader } from '../../../resources/ResourceLoader.js';
import type { EditRects } from '../../editRect/editRects.js';
import { canvasItemAt, type PickReads } from './canvasItemPick.js';
import { selectionMarkerOf } from './selectionMarker2D.js';
import { useStage2D, type Stage2D, type StageClick2D } from './FocusSelection2D.js';

/** Inside the world's canvas: picks the item a stage click hits, and draws the selection's marker. */
export function Selection2D() {
  const stage2D = useStage2D();
  const rects = useEditRects();
  const loader = useResourceLoader();
  const liveTree = useSharedLiveTree();
  useFillSelectAt(stage2D, liveTree, loader, rects);
  usePublishSelectionMarker(stage2D, liveTree, loader, rects);
  return null;
}

/** canvas_item_editor_plugin.cpp:2527-2554 for one selected node: a click selects, or toggles with Shift. */
function useFillSelectAt(
  stage2D: Stage2D | null,
  liveTree: SharedLiveTree | null,
  loader: ResourceLoader | null,
  rects: EditRects | null
): void {
  const scene = useOptionalHierarchy()?.scene;
  const host = useHostPick();
  const setSelectedNodePath = useOptionalSelection()?.setSelectedNodePath;
  const selected = useSelectedNodePathStore();
  useLayoutEffect(() => {
    if (!stage2D) return;
    const reads: PickReads = {
      editRectOf: (path) => rects?.get(path),
      editableOf: (path) => (scene ? liveNodePathOf(nearestHandle(scene, path)?.path) : path),
    };
    const select = (path: string | null) => {
      host.picked(path);
      if (!host.ownsSelection) setSelectedNodePath?.(path);
    };
    stage2D.selectAt.fill((click: StageClick2D) => {
      const tree = liveTree && liveTreeOf(liveTree.roots, liveTree.ctx);
      const picked = tree && canvasItemAt(tree, livePlacements(liveTree, loader), reads, click);
      if (!click.isAdditive) select(picked);
      else if (picked) select(picked === selected.get() ? null : picked);
      return picked;
    });
  }, [stage2D, liveTree, loader, rects, scene, host, setSelectedNodePath, selected]);
}

/** Writes the selected item's marker on a selection change and on each frame, which may move it. */
function usePublishSelectionMarker(
  stage2D: Stage2D | null,
  liveTree: SharedLiveTree | null,
  loader: ResourceLoader | null,
  rects: EditRects | null
): void {
  const selected = useSelectedNodePathStore();
  const publish = useMemo(() => {
    if (!stage2D) return () => {};
    return () => {
      const path = selected.get();
      const marker =
        path && liveTree
          ? selectionMarkerOf(
              liveTreeOf(liveTree.roots, liveTree.ctx),
              livePlacements(liveTree, loader),
              (at) => rects?.get(at),
              path
            )
          : null;
      const { selectionMarker } = stage2D;
      if (!sameData(marker, selectionMarker.get())) selectionMarker.set(marker);
    };
  }, [stage2D, selected, liveTree, loader, rects]);
  useEffect(() => {
    publish();
    return selected.subscribe(publish);
  }, [selected, publish]);
  useFrame(publish);
}
