import { useCallback, useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react';
import type { Scene } from '../scene/openScene.js';
import type { ViewportMode } from './viewportMode.js';
import { useViewStatusSource } from './viewStatus/ViewStatusContext.js';
import { viewAnswers, type AnsweringView, type ViewAnswers } from './viewStatus/viewAnswers.js';
import { withEditorView, type EditorViewAnswers } from './editorView/editorCamera/editorCameras.js';
import { useEditorCameras } from './editorView/editorCamera/EditorCamerasContext.js';

/** What a `TscnCanvas` ref gives: the answers of `mountScene`'s view but `update` and `dispose`. */
export type CanvasView = ViewAnswers & EditorViewAnswers;

/** Hands the ref the answers of the view below the same scene. They end when the view unmounts. */
export function ViewRef({
  viewRef,
  mode,
  camera,
  scene,
  assertCamera,
}: { viewRef: Ref<CanvasView>; scene: Scene } & ViewRefLook & Pick<AnsweringView, 'assertCamera'>) {
  const store = useViewStatusSource();
  const cameras = useEditorCameras();
  const ending = useRef<AbortController | null>(null);
  const lookedThrough = useLookedThrough({ mode, camera });
  // A layout effect before the handle, so each mount's controller exists when the handle is built.
  useLayoutEffect(() => {
    const controller = new AbortController();
    ending.current = controller;
    return () => controller.abort(new Error('expected the view to settle before its unmount'));
  }, []);
  useImperativeHandle(viewRef, () => {
    if (!store) throw new Error('expected a TscnCanvas with a view status, got none');
    if (!cameras) throw new Error('expected a TscnCanvas with editor cameras, got none');
    if (!ending.current) throw new Error('expected the view to mount before its ref, got no mount');
    // A new handle per mode, so a holder renders again with the camera the mode draws through.
    const drawn = () => mode;
    return withEditorView(
      viewAnswers({ scene: () => scene, store, ending: ending.current.signal, lookedThrough, assertCamera }),
      cameras,
      drawn
    );
  }, [scene, store, cameras, lookedThrough, assertCamera, mode]);
  return null;
}

interface ViewRefLook {
  mode: ViewportMode;
  camera?: string | null;
}

/** An undefined `camera` keeps the look, as `update` does, so `settled` still checks that Camera3D. */
function useLookedThrough({ mode, camera }: ViewRefLook): () => string | null {
  const keptCamera = useRef<string | null>(null);
  const isLooking3D = useRef(false);
  useLayoutEffect(() => {
    if (camera !== undefined) keptCamera.current = camera;
    isLooking3D.current = mode === '3D';
  }, [mode, camera]);
  return useCallback(() => (isLooking3D.current ? keptCamera.current : null), []);
}
