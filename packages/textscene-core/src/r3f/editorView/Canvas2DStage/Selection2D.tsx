import { useEffect, useLayoutEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { useSelectedNodePathStore } from '../../contexts/SelectionContext.js';
import { useOptionalHierarchy } from '../../contexts/HierarchyContext.js';
import { useSelectPicked, nearestHandle } from '../../hostSelection/HostSelection.js';
import { useSolvedLiveTree, type SharedLiveTree } from '../../useLiveSceneTree.js';
import { useResourceLoader } from '../../../resources/ResourceLoaderContext.js';
import { livePlacements } from '../../node2dWorldTransform.js';
import { liveTreeOf, type LiveTree } from '../../liveSceneTree.js';
import { solvedNodePatchesOf } from '../../liveNodePatches.js';
import type { Rect2 } from '../../../godot/math/rect2.js';
import { liveFilesOf } from '../../liveFiles.js';
import { deepestEditableNodeOf } from '../../editableInstance.js';
import { useInstanceOwners } from '../../contexts/InstanceOwnersContext.js';
import { useEditRects } from '../../editRect/editRects.js';
import { useWindowFrames, type WindowFrames } from '../../editRect/windowFrames.js';
import { liveNodePathOf } from '../../../scene/nodePathWalk.js';
import type { ResourceLoader } from '../../../resources/ResourceLoader.js';
import type { EditRects } from '../../editRect/editRects.js';
import { canvasItemAt, type PickReads } from './canvasItemPick.js';
import type { StageReads } from './stageTransform.js';
import { sameMarker, selectionMarkerOf } from './selectionMarker2D.js';
import { useStage2D, type Stage2D, type StageClick2D } from './FocusSelection2D.js';

/** Inside the world's canvas: picks the item a stage click hits, and draws the selection's marker. */
export function Selection2D() {
  const stage2D = useStage2D();
  const rects = useEditRects();
  const frames = useWindowFrames();
  const stageReads = useMemo(() => stageReadsOf(rects, frames), [rects, frames]);
  const loader = useResourceLoader();
  const liveTree = useSolvedLiveTree();
  useFillSelectAt(stage2D, liveTree, loader, stageReads);
  usePublishSelectionMarker(stage2D, liveTree, loader, rects, frames, stageReads);
  return null;
}

function stageReadsOf(rects: EditRects | null, frames: WindowFrames | null): StageReads {
  return { editRectOf: (path) => rects?.get(path), windowFrameOf: (path) => frames?.get(path) };
}

/** canvas_item_editor_plugin.cpp:2527-2554 for one selected node: a click selects, or toggles with Shift. */
function useFillSelectAt(
  stage2D: Stage2D | null,
  liveTree: SharedLiveTree | null,
  loader: ResourceLoader | null,
  stageReads: StageReads
): void {
  const scene = useOptionalHierarchy()?.scene;
  const select = useSelectPicked();
  const selected = useSelectedNodePathStore();
  const rootEditablePaths = useInstanceOwners()[0]!.editablePaths;
  useLayoutEffect(() => {
    if (!stage2D) return;
    const editableOf = (path: string) => {
      const editable = liveTree
        ? deepestEditableNodeOf(path, liveTree.roots, liveTree.ctx, rootEditablePaths)
        : path;
      return scene ? liveNodePathOf(nearestHandle(scene, editable)?.path) : editable;
    };
    stage2D.selectAt.fill((click: StageClick2D) => {
      const tree = liveTree && liveTreeOf(liveTree.roots, liveTree.ctx);
      const reads: PickReads = { ...stageReads, editableOf, resources: liveFilesOf(loader).current() };
      const picked = tree && canvasItemAt(tree, livePlacements(liveTree, loader), reads, click);
      if (!click.isAdditive) select(picked);
      else if (picked) select(picked === selected.get() ? null : picked);
      return picked;
    });
  }, [stage2D, liveTree, loader, stageReads, scene, select, selected, rootEditablePaths]);
}

/** The inputs a marker was built from: a frame whose inputs match keeps the marker and allocates nothing. */
interface MarkerInputs {
  path: string | null;
  tree: LiveTree | null;
  filesRevision: number;
  rect: Rect2 | undefined;
  frameRevision: number;
}

/** Writes the selected item's marker on a selection change, and on a frame whose inputs moved it. */
function usePublishSelectionMarker(
  stage2D: Stage2D | null,
  liveTree: SharedLiveTree | null,
  loader: ResourceLoader | null,
  rects: EditRects | null,
  frames: WindowFrames | null,
  stageReads: StageReads
): void {
  const selected = useSelectedNodePathStore();
  const marker = useMemo(() => {
    if (!stage2D) return null;
    const files = liveFilesOf(loader);
    // Counted by the files subscription, so a still frame compares a number, not the snapshot's reads.
    let filesRevision = 0;
    let built: MarkerInputs | null = null;
    const publish = () => {
      const path = selected.get();
      const tree = liveTree && liveTreeOf(liveTree.roots, liveTree.ctx);
      const rect = path ? rects?.get(path) : undefined;
      const frameRevision = frames?.revision ?? 0;
      // A container's rect moves with a Control solve, which builds a new tree: the item's rect suffices.
      if (
        built &&
        built.path === path &&
        built.tree === tree &&
        built.filesRevision === filesRevision &&
        built.rect === rect &&
        built.frameRevision === frameRevision
      ) {
        return;
      }
      built = { path, tree, filesRevision, rect, frameRevision };
      const shown =
        path && tree
          ? selectionMarkerOf(tree, solvedNodePatchesOf(tree, files.current()), stageReads, path)
          : null;
      const { selectionMarker } = stage2D;
      if (!sameMarker(shown, selectionMarker.get())) selectionMarker.set(shown);
    };
    const onFilesStale = () => {
      filesRevision += 1;
      publish();
    };
    return { publish, files, onFilesStale };
  }, [stage2D, selected, liveTree, loader, rects, frames, stageReads]);
  useEffect(() => {
    if (!marker) return undefined;
    marker.publish();
    const stopSelected = selected.subscribe(marker.publish);
    const stopFiles = marker.files.subscribe(marker.onFilesStale);
    return () => {
      stopSelected();
      stopFiles();
    };
  }, [selected, marker]);
  useFrame(() => marker?.publish());
}
