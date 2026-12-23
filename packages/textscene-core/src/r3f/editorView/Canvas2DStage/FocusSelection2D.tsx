import { createContext, useContext, useEffect, useLayoutEffect, type ReactNode } from 'react';
import type { Rect2 } from '../../../godot/math/rect2.js';
import { useSelectedNodePathStore } from '../../contexts/SelectionContext.js';
import { useSolvedLiveTree } from '../../useLiveSceneTree.js';
import { useResourceLoader } from '../../../resources/ResourceLoaderContext.js';
import { livePlacements, node2dWorldPosition, node2dWorldTransform } from '../../node2dWorldTransform.js';
import { resolveLiveEntry } from '../../liveSceneTree.js';
import { isCamera2DType } from '../../cameraNodeTypes.js';
import { camera2DView } from '../../viewportRender/camera2DView.js';
import type { Camera2DProperties } from '../../../nodes/2d/camera2d/types.js';
import { useProjectSettings } from '../../contexts/ProjectSettingsContext.js';
import type { CameraView2D } from '../editorCamera/editorCamera2D.js';
import { createLateReader, type LateReader } from './lateReader.js';
import { isViewKeyEvent } from '../viewFocus.js';
import { isFocusSelectionKey, isFrameSelectionKey } from '../editorKeyBindings.js';
import { useEditRects } from '../../editRect/editRects.js';
import { selectionRect } from './selectionFrame2D.js';
import { useEditorCameras } from '../editorCamera/EditorCamerasContext.js';
import { warnOfCameraFailure } from '@textscene/utils/logger';
import { absolutePathOf } from '../../../scene/nodePathWalk.js';
import { createExternalStore, type ExternalStore } from '@textscene/utils/externalStore';
import type { SelectionMarker2D } from './selectionMarker2D.js';
import type { CanvasItemClick } from './canvasItemPick.js';

/** A click on the stage, with Shift for Godot's additive select. */
export interface StageClick2D extends CanvasItemClick {
  isAdditive: boolean;
}

/** What the 2D stage reads of the world it shows, whose Live scene tree places each node. */
export interface World2DReads {
  /** The selection rect of a node by its live path, or null while the world cannot place it. */
  rectOf(livePath: string): Promise<Rect2 | null>;
  /** What the Camera2D at a live path shows on the project's screen, or null for another node. */
  cameraViewOf(livePath: string): Promise<CameraView2D | null>;
  /** Selects the item a click hits, as the host sees it, and answers its live path or null for none. */
  selectAt(click: StageClick2D): Promise<string | null>;
}

/** The reads the world's canvas fills once R3F mounts its children. */
export interface Stage2D {
  rectOf: LateReader<string, Rect2 | null>;
  cameraViewOf: LateReader<string, CameraView2D | null>;
  selectAt: LateReader<StageClick2D, string | null>;
  /** Written by the world each frame it draws the selection, read by the stage's chrome. */
  selectionMarker: ExternalStore<SelectionMarker2D | null>;
}

/**
 * @canonical The reads a 2D stage fills once its world mounts
 */
export function createStage2D(): Stage2D {
  return {
    rectOf: createLateReader(),
    cameraViewOf: createLateReader(),
    selectAt: createLateReader(),
    selectionMarker: createExternalStore<SelectionMarker2D | null>(null),
  };
}

export function world2DReadsOf({ rectOf, cameraViewOf, selectAt }: Stage2D): World2DReads {
  return { rectOf: rectOf.read, cameraViewOf: cameraViewOf.read, selectAt: selectAt.read };
}

/** A camera whose chain this cannot place frames at the origin, as the Cameras panel always has. */
const ORIGIN = { x: 0, y: 0 };

const Stage2DContext = createContext<Stage2D | null>(null);
Stage2DContext.displayName = 'Stage2DContext';

/** The stage whose reads the world fills, or null outside a 2D stage. */
export function useStage2D(): Stage2D | null {
  return useContext(Stage2DContext);
}

export function Stage2DProvider({ stage, children }: { stage: Stage2D; children: ReactNode }) {
  return <Stage2DContext.Provider value={stage}>{children}</Stage2DContext.Provider>;
}

/** Fills the stage's reads from the world's Live scene tree, inside the world's canvas. */
export function FocusSelection2D() {
  const stage2D = useStage2D();
  const rects = useEditRects();
  const loader = useResourceLoader();
  const liveTree = useSolvedLiveTree();
  const { viewportSize } = useProjectSettings();

  useLayoutEffect(() => {
    if (!stage2D) return;
    stage2D.rectOf.fill((path) => {
      if (!liveTree) return null;
      const { roots, ctx } = liveTree;
      const global = node2dWorldTransform(roots, ctx, path, livePlacements(liveTree, loader));
      return global && selectionRect(global, rects?.get(path) ?? null);
    });
    stage2D.cameraViewOf.fill((path) => {
      if (!liveTree) return null;
      const { roots, ctx } = liveTree;
      const sceneCamera = resolveLiveEntry(path, roots, ctx)?.node;
      if (!sceneCamera || !isCamera2DType(sceneCamera.type)) return null;
      const position = node2dWorldPosition(roots, ctx, path, livePlacements(liveTree, loader)) ?? ORIGIN;
      const screen = { x: viewportSize.width, y: viewportSize.height };
      const { center, zoom } = camera2DView(sceneCamera.properties as Camera2DProperties, position, screen);
      return { centre: center, zoom };
    });
  }, [stage2D, liveTree, loader, rects, viewportSize]);

  return null;
}

/** Godot's Center Selection (F) and Frame Selection (Shift+F) (canvas_item_editor_plugin.cpp:5941-5942). */
export function useFocusSelectionKeys(stage: HTMLElement | null): void {
  const selectedPath = useSelectedNodePathStore();
  const camera = useEditorCameras()?.slot('Camera2D').node ?? null;
  useEffect(() => {
    if (!stage || !camera) return undefined;
    const node = camera;
    function onKeyDown(event: KeyboardEvent): void {
      if (!isViewKeyEvent(event, stage!)) return;
      const isFrame = isFrameSelectionKey(event);
      if (!isFrame && !isFocusSelectionKey(event)) return;
      event.preventDefault();
      const path = selectedPath.get();
      node
        .call(isFrame ? 'focus' : 'center', ...(path ? [absolutePathOf(path)] : []))
        .catch(warnOfCameraFailure);
    }

    stage.addEventListener('keydown', onKeyDown);
    return () => stage.removeEventListener('keydown', onKeyDown);
  }, [stage, selectedPath, camera]);
}
