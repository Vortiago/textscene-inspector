import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useOptionalHierarchy } from '../contexts/HierarchyContext.js';
import { useViewWork } from '../../resources/ResourceLoaderContext.js';
import type { Scene } from '../../scene/openScene.js';
import * as logger from '@textscene/utils/logger';
import { subscribeToNothing } from '@textscene/utils/subscribeToNothing';
import { hasPendingWork, pendingSceneWork, subscribeSceneWork } from '../sceneWork.js';
import type { ViewWork } from '../../resources/viewWork.js';
import { useGameStartFacts } from '../gameView/gameStartFacts.js';
import { useProjectSettings } from '../contexts/ProjectSettingsContext.js';
import { projectBootSplash } from '../../parser/projectBootSplash.js';
import { useViewStatusStore } from './ViewStatusContext.js';
import { useAwaitedYield } from '../preview/usePreviewYield.js';
import { useThree } from '@react-three/fiber';
import { probesAwaitingCapture, skiesBehindChange, takeFramesToConverge } from './awaitedWork.js';
import { useContextRestores } from '../hooks/useContextRestores.js';
import type * as THREE from 'three';
import type { DrawnFrame, ViewSettled, ViewStatusStore } from './viewStatus.js';

/** The revision the views last heard of, so a frame names what its components rendered. */
function useNoticedRevision(scene: Scene | undefined): number {
  const store = useMemo(() => {
    let noticed = scene?.revision() ?? 0;
    return {
      subscribe: (listener: () => void) => {
        if (!scene) return subscribeToNothing();
        // React rechecks the snapshot after subscribing. An edit during mount may be the last notice.
        noticed = scene.revision();
        return scene.subscribe(() => {
          noticed = scene.revision();
          listener();
        });
      },
      read: () => noticed,
    };
  }, [scene]);
  return useSyncExternalStore(store.subscribe, store.read);
}

/** Attaches the view to the status, or logs why a second view on one status reports nothing. */
function useAttachedView(scene: Scene | undefined): { readonly current: boolean } {
  const store = useViewStatusStore();
  const isAttached = useRef(false);
  useEffect(() => {
    if (!store || !scene) return undefined;
    const detach = store.attach(scene);
    if (!detach) {
      logger.error('[View] expected one view per view status, got a second');
      return undefined;
    }
    isAttached.current = true;
    return () => {
      isAttached.current = false;
      detach();
    };
  }, [store, scene]);
  return isAttached;
}

/** Reports each frame the view draws. `isFullSize`: the frame drew at the size a capture reads. */
export function useViewReport(): (isFullSize: boolean, awaitedCamera?: string | null) => void {
  const store = useViewStatusStore();
  const hierarchy = useOptionalHierarchy();
  const scene = hierarchy?.scene;
  const work = useViewWork();
  const { scriptedNodeCount, hasCurrentCamera } = useGameStartFacts();
  const facts = useMemo<ViewSettled>(
    () => ({ scriptedNodeCount, hasCurrentCamera }),
    [scriptedNodeCount, hasCurrentCamera]
  );
  const revision = useNoticedRevision(scene);
  const isAttached = useAttachedView(scene);
  const awaitedYield = useAwaitedYield();
  const gl = useThree((state) => state.gl);
  // One record per view, filled in place each frame: the status reads only the last one.
  const [frame] = useState<DrawnFrame>(() => ({
    revision: 0,
    isFullSize: false,
    awaitedCamera: null,
    isAwaitingYield: false,
    isAwaitingProbes: false,
    isAwaitingSky: false,
    isAwaitingRestore: false,
    framesToConverge: 0,
    work: { resources: 0, textures: 0, fonts: 0, modules: 0 },
    facts,
  }));
  useReportStartedWork(store, isAttached, work, frame);
  const isAwaitingRestore = useReportLostContext(store, isAttached, gl, frame);
  useReportBootSplash(store);
  return (isFullSize, awaitedCamera = null) => {
    if (!store || !isAttached.current) return;
    frame.revision = revision;
    hierarchy?.jobs?.drawn(revision);
    frame.isFullSize = isFullSize;
    frame.awaitedCamera = awaitedCamera;
    frame.isAwaitingYield = awaitedYield?.current ?? false;
    frame.isAwaitingProbes = probesAwaitingCapture.isAwaiting(gl);
    frame.isAwaitingSky = skiesBehindChange.isAwaiting(gl);
    frame.isAwaitingRestore = isAwaitingRestore.current;
    frame.framesToConverge = takeFramesToConverge(gl);
    pendingSceneWork(work, frame.work);
    frame.facts = facts;
    store.frameDrawn(frame);
  };
}

/** The status hears of a loss at once. The restore's commit ends the wait, as its effects redo the work. */
function useReportLostContext(
  store: ViewStatusStore | null,
  isAttached: { readonly current: boolean },
  gl: THREE.WebGLRenderer,
  frame: DrawnFrame
): { readonly current: boolean } {
  const isAwaitingRestore = useRef(false);
  const restores = useContextRestores(gl);
  useEffect(() => {
    const lost = () => {
      isAwaitingRestore.current = true;
      if (!store || !isAttached.current) return;
      frame.isAwaitingRestore = true;
      store.frameDrawn(frame);
    };
    const restored = () => void (isAwaitingRestore.current = true);
    const canvas = gl.domElement;
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restored);
    return () => {
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
    };
  }, [store, isAttached, gl, frame]);
  const invalidate = useThree((state) => state.invalidate);
  useEffect(() => {
    if (restores === 0) return;
    isAwaitingRestore.current = false;
    invalidate();
  }, [restores, invalidate]);
  return isAwaitingRestore;
}

function useReportBootSplash(store: ViewStatusStore | null): void {
  const { settings, isSettled } = useProjectSettings();
  const splash = useMemo(() => (isSettled ? projectBootSplash(settings) : null), [settings, isSettled]);
  useEffect(() => store?.splashChanged(splash), [store, splash]);
}

/** A load can start or end while no frame draws, so the status hears of it at once. A frame settles. */
function useReportStartedWork(
  store: ViewStatusStore | null,
  isAttached: { readonly current: boolean },
  work: ViewWork | null,
  frame: DrawnFrame
): void {
  useEffect(() => {
    if (!store) return undefined;
    const onWorkChange = () => {
      if (!isAttached.current) return;
      const pending = pendingSceneWork(work);
      // The status reads the last frame in place, so the record changes only to report started work.
      if (!hasPendingWork(pending)) return store.workChanged(pending);
      frame.work = pending;
      store.frameDrawn(frame);
    };
    return subscribeSceneWork(work, onWorkChange);
  }, [store, isAttached, work, frame]);
}
